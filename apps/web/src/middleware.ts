import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { RolUsuario } from '@prisma/client';

const publicRoutes = ['/auth/login', '/auth/activate', '/auth/forgot-password', '/auth/reset-password', '/institucion-suspendida'];
const allowedOrigins = new Set([
  'https://control-fallas.dev',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  ...(process.env.CORS_ALLOWED_ORIGINS ?? '').split(',').map((value) => value.trim()).filter(Boolean),
]);

function corsHeaders(origin: string): Headers {
  const headers = new Headers();
  headers.set('access-control-allow-origin', origin);
  headers.set('access-control-allow-credentials', 'true');
  headers.set('access-control-allow-methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  headers.set(
    'access-control-allow-headers',
    'Accept,Content-Type,Authorization,Idempotency-Key,X-Request-Id,X-CSRF-Token',
  );
  headers.set('vary', 'Origin');
  return headers;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith('/api/')) {
    const origin = request.headers.get('origin');
    if (request.method === 'OPTIONS') {
      if (!origin || !allowedOrigins.has(origin)) return new NextResponse(null, { status: 403 });
      return new NextResponse(null, { status: 204, headers: corsHeaders(origin) });
    }
    const response = NextResponse.next();
    if (origin && allowedOrigins.has(origin)) {
      corsHeaders(origin).forEach((value, key) => response.headers.set(key, value));
    }
    return response;
  }

  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon.ico') ||
    pathname.startsWith('/logos') ||
    pathname.startsWith('/imagenes') ||
    pathname.match(/\.(png|jpg|jpeg|gif|svg|webp|ico)$/)
  ) {
    return NextResponse.next();
  }

  const token = await getToken({ req: request, secret: process.env.NEXTAUTH_SECRET });
  // Role-aware post-login landing: SUPERADMIN is a platform identity with no
  // tenant, so it must never resolve to /inicio or a tenant-scoped layout.
  const postLoginPath = () =>
    token?.rol === RolUsuario.SUPERADMIN
      ? '/platform'
      : typeof token?.tenantSlug === 'string' && token.tenantSlug
        ? `/${token.tenantSlug}`
        : '/inicio';

  if (token && pathname.startsWith('/auth/login')) {
    return NextResponse.redirect(new URL(postLoginPath(), request.url));
  }
  if (publicRoutes.some((route) => pathname.startsWith(route))) return NextResponse.next();
  if (!token) {
    const url = new URL('/auth/login', request.url);
    url.searchParams.set('callbackUrl', pathname);
    return NextResponse.redirect(url);
  }

  // UX-only gate: the real authority is each /api/platform/** handler's own
  // requireSuperadmin() guard (ticket 3+), not this middleware.
  if (pathname.startsWith('/platform') && token.rol !== RolUsuario.SUPERADMIN) {
    return NextResponse.redirect(new URL(postLoginPath(), request.url));
  }
  if (!pathname.startsWith('/platform') && token.rol === RolUsuario.SUPERADMIN) {
    return NextResponse.redirect(new URL('/platform', request.url));
  }
  if (pathname.startsWith('/admin') && token.rol !== RolUsuario.ADMIN) {
    return NextResponse.redirect(new URL('/inicio', request.url));
  }
  if (typeof token.tenantSlug === 'string' && pathname === `/${token.tenantSlug}`) {
    return NextResponse.rewrite(new URL('/inicio', request.url));
  }
  if (pathname === '/') return NextResponse.redirect(new URL(postLoginPath(), request.url));
  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
