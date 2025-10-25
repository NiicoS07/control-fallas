import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { RolUsuario } from '@prisma/client';

// Rutas públicas que no requieren autenticación
const publicRoutes = ['/auth/login', '/auth/activate', '/auth/forgot-password', '/auth/reset-password'];

// Rutas que solo pueden acceder ADMIN
const adminOnlyRoutes = ['/admin'];

// Rutas que pueden acceder ADMIN y SOPORTE_TECNICO
const protectedRoutes = ['/inicio', '/laboratorios', '/aulas', '/equipos'];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Permitir acceso a rutas públicas
  if (publicRoutes.some((route) => pathname.startsWith(route))) {
    return NextResponse.next();
  }

  // Permitir acceso a archivos estáticos y API de auth
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api/auth') ||
    pathname.startsWith('/favicon.ico')
  ) {
    return NextResponse.next();
  }

  // Obtener el token de sesión
  const token = await getToken({
    req,
    secret: process.env.NEXTAUTH_SECRET,
  });

  // Si no hay token, redirigir al login
  if (!token) {
    const url = new URL('/auth/login', req.url);
    url.searchParams.set('callbackUrl', pathname);
    return NextResponse.redirect(url);
  }

  const userRole = token.rol as RolUsuario;

  // Verificar que no sea DOCENTE_CREDENTIAL (no pueden acceder a la web)
  if (userRole === RolUsuario.DOCENTE_CREDENTIAL) {
    return NextResponse.json(
      { error: 'Acceso denegado. Las credenciales de docente no pueden acceder a la aplicación web.' },
      { status: 403 }
    );
  }

  // Verificar acceso a rutas de admin
  if (adminOnlyRoutes.some((route) => pathname.startsWith(route))) {
    if (userRole !== RolUsuario.ADMIN) {
      return NextResponse.redirect(new URL('/inicio', req.url));
    }
  }

  // Redirigir root a /inicio si está autenticado
  if (pathname === '/') {
    return NextResponse.redirect(new URL('/inicio', req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|api/auth).*)',
  ],
};
