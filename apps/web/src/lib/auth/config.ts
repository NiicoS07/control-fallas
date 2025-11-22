import { NextAuthOptions } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import { prisma } from '@/lib/prisma';
import { verifyPassword } from './password';
import { RolUsuario } from '@prisma/client';
import './session-cache'; // Inicializar caché global

// Cache simple para validación de usuarios (evitar consultas DB en cada request)
// Se limpia cada 30 segundos
const CACHE_DURATION = 30 * 1000; // 30 segundos

// Obtener cache global
const getUserValidationCache = () => {
  return (global as any).userValidationCache as Map<string, { isValid: boolean; timestamp: number }>;
};

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  session: {
    strategy: 'jwt',
    maxAge: 30 * 24 * 60 * 60, // 30 días
  },
  pages: {
    signIn: '/auth/login',
    error: '/auth/error',
  },
  // Eliminar configuración personalizada de cookies para usar los defaults de NextAuth
  providers: [
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        console.log('🔐 Authorize - inicio');

        if (!credentials?.email || !credentials?.password) {
          console.error('❌ Credenciales faltantes');
          throw new Error('Credenciales inválidas');
        }

        console.log('📧 Email recibido:', credentials.email);

        // Buscar usuario
        const usuario = await prisma.usuario.findUnique({
          where: { email: credentials.email },
        });

        if (!usuario) {
          console.error('❌ Usuario no encontrado:', credentials.email);
          throw new Error('Usuario no encontrado');
        }

        console.log('✅ Usuario encontrado:', usuario.email);

        // Verificar que la cuenta esté activa
        if (!usuario.activo) {
          console.error('❌ Cuenta desactivada');
          throw new Error('Esta cuenta ha sido desactivada');
        }

        // Verificar que el email esté verificado
        if (!usuario.emailVerificado) {
          console.error('❌ Email no verificado');
          throw new Error('Debes activar tu cuenta antes de iniciar sesión. Revisa tu email.');
        }

        // Verificar contraseña
        const isValid = await verifyPassword(credentials.password, usuario.passwordHash);

        if (!isValid) {
          console.error('❌ Contraseña incorrecta');
          throw new Error('Contraseña incorrecta');
        }

        console.log('✅ Contraseña válida, autorizando...');

        // Actualizar último acceso
        await prisma.usuario.update({
          where: { id: usuario.id },
          data: { ultimoAcceso: new Date() },
        });

        const userReturn = {
          id: usuario.id,
          email: usuario.email,
          name: `${usuario.nombre} ${usuario.apellido || ''}`.trim(),
          rol: usuario.rol,
        };

        console.log('✅ Authorize exitoso, retornando usuario');
        return userReturn;
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger }) {
      console.log('🎫 JWT Callback - trigger:', trigger, 'user:', !!user, 'token.sub:', token.sub);

      if (user) {
        console.log('👤 Agregando datos de usuario al token:', user.id, user.email);
        token.id = user.id;
        token.rol = (user as any).rol;
        token.email = user.email;
        token.name = user.name;
      }

      // Validar que el usuario siga existiendo y esté activo (con cache)
      if (token.id) {
        const userId = token.id as string;
        const now = Date.now();
        const cache = getUserValidationCache();
        const cached = cache.get(userId);

        // Si hay cache válido, usarlo
        if (cached && (now - cached.timestamp) < CACHE_DURATION) {
          if (!cached.isValid) {
            console.error('❌ Usuario inactivo (cache), invalidando sesión');
            return null as any;
          }
        } else {
          // Si no hay cache o expiró, consultar DB
          try {
            const usuario = await prisma.usuario.findUnique({
              where: { id: userId },
              select: { id: true, activo: true, emailVerificado: true },
            });

            const isValid = usuario && usuario.activo;

            // Actualizar cache
            cache.set(userId, { isValid: !!isValid, timestamp: now });

            // Si el usuario no existe o está inactivo, invalidar el token
            if (!isValid) {
              console.error('❌ Usuario inactivo o eliminado, invalidando sesión');
              return null as any; // Esto forzará el cierre de sesión
            }
          } catch (error) {
            console.error('Error validando usuario en JWT callback:', error);
          }
        }
      }

      console.log('🎫 Token final:', { id: token.id, email: token.email, rol: token.rol, sub: token.sub });
      return token;
    },
    async session({ session, token }) {
      console.log('📦 Session Callback - token:', { id: token.id, email: token.email });

      if (session.user) {
        (session.user as any).id = token.id;
        (session.user as any).rol = token.rol;
      }

      console.log('📦 Session final:', session.user);
      return session;
    },
    async redirect({ url, baseUrl }) {
      console.log('🔄 Redirect callback:', { url, baseUrl });

      // Si la URL ya es del mismo dominio, usarla
      if (url.startsWith(baseUrl)) {
        console.log('✅ Retornando URL completa:', url);
        return url;
      }
      // Si es una ruta relativa, agregarle la base
      if (url.startsWith('/')) {
        const fullUrl = `${baseUrl}${url}`;
        console.log('✅ Retornando URL construida:', fullUrl);
        return fullUrl;
      }
      // Por defecto, ir a inicio
      const defaultUrl = `${baseUrl}/inicio`;
      console.log('✅ Retornando URL por defecto:', defaultUrl);
      return defaultUrl;
    },
  },
  events: {
    async signIn({ user }) {
      console.log(`Usuario ${user.email} inició sesión`);

      // Actualizar último acceso
      try {
        await prisma.usuario.update({
          where: { id: user.id },
          data: { ultimoAcceso: new Date() },
        });
      } catch (error) {
        console.error('Error actualizando último acceso:', error);
      }
    },
    async signOut({ token }) {
      console.log(`Usuario ${token.email} cerró sesión`);
    },
  },
};
