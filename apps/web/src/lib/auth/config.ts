import { randomUUID } from 'crypto';
import type { NextAuthOptions } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import { PrincipalKind, RevocationReason } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { verifyPassword } from './password';
import { markUserSessionRevokedBestEffort, registerUserSessionBestEffort } from './user-sessions';

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  session: {
    strategy: 'jwt',
    maxAge: 30 * 24 * 60 * 60,
  },
  pages: {
    signIn: '/auth/login',
    error: '/auth/error',
  },
  providers: [
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials, request) {
        if (!credentials?.email || !credentials.password) return null;

        // Global unique email resolves identity first; tenant is derived only
        // after password verification succeeds.
        const user = await prisma.usuario.findUnique({
          where: { email: credentials.email.trim().toLowerCase() },
          include: { authCredential: true },
        });
        const passwordHash = user?.authCredential?.passwordHash;
        if (!user || !passwordHash || !(await verifyPassword(credentials.password, passwordHash))) {
          return null;
        }
        const tenant = user.tenantId
          ? await prisma.tenant.findUnique({
              where: { id: user.tenantId },
              select: { slug: true, status: true, accessEpoch: true },
            })
          : null;
        // Password already verified above: distinguishing account status here
        // does not enable email/password enumeration.
        if (user.accountState !== 'ACTIVE') throw new Error('ACCOUNT_DEACTIVATED');
        if (!user.emailVerificado) throw new Error('ACCOUNT_UNVERIFIED');
        if (user.tenantId && tenant?.status !== 'ACTIVE') throw new Error('TENANT_INACTIVE');

        await prisma.usuario.update({ where: { id: user.id }, data: { ultimoAcceso: new Date() } });
        return {
          id: user.id,
          email: user.email,
          name: `${user.nombre} ${user.apellido || ''}`.trim(),
          rol: user.rol,
          tenantId: user.tenantId,
          tenantSlug: tenant?.slug ?? null,
          tenantAccessEpoch: tenant?.accessEpoch ?? null,
          authEpoch: user.authEpoch,
          sessionId: randomUUID(),
          userAgent: request.headers?.['user-agent'],
        } as never;
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      const source = user ? user as unknown as Record<string, unknown> : {};
      if (user) {
        token.id = user.id;
        token.rol = source.rol;
        token.email = user.email;
        token.name = user.name;
        token.tenantId = source.tenantId;
        token.tenantSlug = source.tenantSlug;
        token.tenantAccessEpoch = source.tenantAccessEpoch;
        token.authEpoch = source.authEpoch;
        token.sessionId = source.sessionId;
        token.jti = source.sessionId as string;
        token.principalKind = 'USER';
      }

      const userId = typeof token.id === 'string' ? token.id : token.sub;
      const sessionId =
        typeof token.sessionId === 'string'
          ? token.sessionId
          : typeof token.jti === 'string'
            ? token.jti
            : undefined;
      if (!userId || !sessionId || typeof token.authEpoch !== 'number') return null as never;

      if (user) {
        await registerUserSessionBestEffort({
          sessionId,
          principalId: userId,
          tenantId: typeof token.tenantId === 'string' ? token.tenantId : null,
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          userAgent: typeof source.userAgent === 'string' ? source.userAgent : null,
        });
      }

      const [current, revoked] = await Promise.all([
        prisma.usuario.findUnique({
          where: { id: userId },
          include: { tenant: { select: { slug: true, status: true, accessEpoch: true } } },
        }),
        prisma.sessionRevocation.findUnique({ where: { sessionId }, select: { controlId: true } }),
      ]);

      const tokenTenantAccessEpoch =
        typeof token.tenantAccessEpoch === 'number' ? token.tenantAccessEpoch : null;

      if (
        !current ||
        current.accountState !== 'ACTIVE' ||
        !current.emailVerificado ||
        // SUPERADMIN (current.tenantId === null) is exempt from tenant
        // status/epoch checks; every tenant-scoped role must pass them.
        (current.tenant && (current.tenant.status !== 'ACTIVE' || current.tenant.accessEpoch !== tokenTenantAccessEpoch)) ||
        revoked ||
        current.authEpoch !== token.authEpoch ||
        current.tenantId !== token.tenantId
      ) {
        return null as never;
      }

      token.rol = current.rol;
      token.name = [current.nombre, current.apellido].filter(Boolean).join(" ").trim() || current.email;
      token.tenantSlug = current.tenant?.slug ?? null;
      token.tenantAccessEpoch = current.tenant?.accessEpoch ?? null;
      return token;
    },
    async session({ session, token }) {
      if (!session.user) return session;
      const target = session.user as unknown as Record<string, unknown>;
      target.id = token.id;
      target.rol = token.rol;
      target.tenantId = token.tenantId;
      target.tenantSlug = token.tenantSlug;
      target.tenantAccessEpoch = token.tenantAccessEpoch;
      target.authEpoch = token.authEpoch;
      target.sessionId = token.sessionId;
      return session;
    },
    async redirect({ url, baseUrl }) {
      if (url.startsWith(baseUrl)) return url;
      if (url.startsWith('/')) return `${baseUrl}${url}`;
      return `${baseUrl}/inicio`;
    },
  },
  events: {
    async signOut({ token }) {
      const userId = typeof token.id === 'string' ? token.id : token.sub;
      const sessionId =
        typeof token.sessionId === 'string'
          ? token.sessionId
          : typeof token.jti === 'string'
            ? token.jti
            : undefined;
      if (!userId || !sessionId || typeof token.authEpoch !== 'number') return;
      await prisma.sessionRevocation.create({
        data: {
          sessionId,
          principalKind: PrincipalKind.USER,
          principalId: userId,
          tenantId: typeof token.tenantId === 'string' ? token.tenantId : null,
          authEpoch: token.authEpoch,
          reason: RevocationReason.LOGOUT,
        },
      }).catch(() => undefined);
      await markUserSessionRevokedBestEffort({ sessionId, principalId: userId });
    },
  },
};
