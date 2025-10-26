import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

/**
 * Health check endpoint para diagnosticar problemas
 */
export async function GET() {
  const health: any = {
    status: 'ok',
    timestamp: new Date().toISOString(),
    checks: {},
  };

  try {
    // 1. Verificar Prisma / Database
    try {
      await prisma.$queryRaw`SELECT 1`;
      health.checks.database = 'ok';
    } catch (dbError: any) {
      health.checks.database = 'error';
      health.checks.databaseError = dbError.message;
      health.status = 'degraded';
    }

    // 2. Verificar Firebase Admin
    try {
      const { getDB } = await import('@/lib/firebase/admin');
      const db = getDB();
      health.checks.firebaseAdmin = db ? 'ok' : 'not configured';
    } catch (firebaseError: any) {
      health.checks.firebaseAdmin = 'error';
      health.checks.firebaseError = firebaseError.message;
    }

    // 3. Variables de entorno críticas
    health.checks.env = {
      databaseUrl: !!process.env.DATABASE_URL,
      nextauthSecret: !!process.env.NEXTAUTH_SECRET,
      nextauthUrl: !!process.env.NEXTAUTH_URL,
      realtimeProvider: process.env.NEXT_PUBLIC_REALTIME_PROVIDER || 'broadcast',
      firebaseConfigured: !!process.env.FIREBASE_SERVICE_ACCOUNT_KEY,
    };

    return NextResponse.json(health, { status: 200 });
  } catch (error: any) {
    health.status = 'error';
    health.error = error.message;
    health.stack = error.stack;
    return NextResponse.json(health, { status: 500 });
  }
}
