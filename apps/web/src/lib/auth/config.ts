import { NextAuthOptions } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import { PrismaAdapter } from '@auth/prisma-adapter';
import { prisma } from '@/lib/prisma';
import { verifyPassword } from './password';
import { RolUsuario } from '@prisma/client';

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma) as any,
  session: {
    strategy: 'jwt',
    maxAge: 30 * 24 * 60 * 60, // 30 días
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
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          throw new Error('Credenciales inválidas');
        }

        // Buscar usuario
        const usuario = await prisma.usuario.findUnique({
          where: { email: credentials.email },
        });

        if (!usuario) {
          throw new Error('Usuario no encontrado');
        }

        // Solo ADMIN y SOPORTE_TECNICO pueden iniciar sesión en web

        // Verificar que la cuenta esté activa
        if (!usuario.activo) {
          throw new Error('Esta cuenta ha sido desactivada');
        }

        // Verificar que el email esté verificado
        if (!usuario.emailVerificado) {
          throw new Error('Debes activar tu cuenta antes de iniciar sesión. Revisa tu email.');
        }

        // Verificar contraseña
        const isValid = await verifyPassword(credentials.password, usuario.passwordHash);

        if (!isValid) {
          throw new Error('Contraseña incorrecta');
        }

        // Actualizar último acceso
        await prisma.usuario.update({
          where: { id: usuario.id },
          data: { ultimoAcceso: new Date() },
        });

        return {
          id: usuario.id,
          email: usuario.email,
          name: `${usuario.nombre} ${usuario.apellido || ''}`.trim(),
          rol: usuario.rol,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.rol = (user as any).rol;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as any).id = token.id;
        (session.user as any).rol = token.rol;
      }
      return session;
    },
  },
  events: {
    async signIn({ user }) {
      console.log(`Usuario ${user.email} inició sesión`);
    },
    async signOut({ token }) {
      console.log(`Usuario ${token.email} cerró sesión`);
    },
  },
};
