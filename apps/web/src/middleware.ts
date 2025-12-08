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

  // Permitir acceso a archivos estáticos y API de auth
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api/auth') ||
    pathname.startsWith('/api/health') || // API de salud para verificar disponibilidad del servidor
    pathname.startsWith('/api/laboratorios') || // API para Desktop/Mobile app (usa JWT propio o sin auth)
    pathname.startsWith('/api/tipos-falla') || // API pública para Desktop app
    pathname.startsWith('/api/tickets') || // API para Desktop app (usa JWT propio)
    pathname.startsWith('/api/equipos') || // API para Desktop/Mobile app (usa JWT propio)
    pathname.startsWith('/api/equipos_api') || // API para Mobile app (usa JWT propio)
    pathname.startsWith('/favicon.ico') ||
    pathname.startsWith('/logos') ||
    pathname.startsWith('/imagenes') ||
    pathname.match(/\.(png|jpg|jpeg|gif|svg|webp|ico)$/)
  ) {
    return NextResponse.next();
  }

  // Debug del secret
  const secret = process.env.NEXTAUTH_SECRET;
  console.log(`🔒 Middleware - Ruta: ${pathname}`);
  console.log(`🔑 NEXTAUTH_SECRET existe: ${!!secret}, length: ${secret?.length}`);

  // Obtener el token de sesión
  const token = await getToken({
    req,
    secret: secret,
  });

  // Debug: ver todas las cookies
  const cookies = req.cookies.getAll();
  const sessionCookie = req.cookies.get('next-auth.session-token');

  console.log(`🍪 Cookies disponibles:`, cookies.map(c => c.name));
  console.log(`🍪 Session token cookie existe: ${!!sessionCookie}, length: ${sessionCookie?.value.length}`);
  console.log(`🎫 Token decodificado existe: ${!!token}`);

  if (token) {
    console.log(`👤 Usuario en token: ${token.email}, Rol: ${token.rol}`);
  } else {
    console.log(`❌ getToken() no pudo descifrar el token`);

    // Intentar con un decode manual para debug
    if (sessionCookie) {
      try {
        const decoded = await getToken({
          req,
          secret: secret,
          raw: true,
        });
        console.log(`🔍 Token raw existe: ${!!decoded}`);
      } catch (e) {
        console.error(`💥 Error al decodificar token:`, e);
      }
    }
  }

  // Si el usuario está autenticado y trata de acceder a login, redirigir a inicio
  if (token && pathname.startsWith('/auth/login')) {
    console.log('✅ Usuario autenticado en /auth/login, redirigiendo a /inicio');
    return NextResponse.redirect(new URL('/inicio', req.url));
  }

  // Permitir acceso a rutas públicas sin verificar token
  if (publicRoutes.some((route) => pathname.startsWith(route))) {
    console.log('✅ Ruta pública, permitiendo acceso');
    return NextResponse.next();
  }

  // Si no hay token en rutas protegidas, redirigir al login
  if (!token) {
    console.log('❌ No hay token, redirigiendo al login');
    const url = new URL('/auth/login', req.url);
    url.searchParams.set('callbackUrl', pathname);
    return NextResponse.redirect(url);
  }

  const userRole = token.rol as RolUsuario;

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
