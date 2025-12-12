import { NextResponse } from 'next/server';

/**
 * API para limpiar eventos antiguos de Firestore
 * Se ejecuta manualmente o vía cron job
 *
 * Limpia eventos de más de 5 minutos de antigüedad
 * Procesa en lotes de 50 para no agotar quota
 */
export async function POST(req: Request) {
  try {
    // Verificar autorización
    const authHeader = req.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET || 'default-secret-change-me';

    // Vercel Cron envía este header automáticamente
    const isVercelCron = req.headers.get('x-vercel-cron') === 'true';

    // Permitir si viene de Vercel Cron O tiene el token correcto
    if (!isVercelCron && authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 401 }
      );
    }

    const provider = process.env.NEXT_PUBLIC_REALTIME_PROVIDER || 'broadcast';

    if (provider !== 'firebase') {
      return NextResponse.json({
        message: 'Limpieza no necesaria (no usando Firebase)'
      });
    }

    // Importación dinámica de Firebase Admin
    const { getDB } = await import('@/lib/firebase/admin');
    const db = getDB();

    if (!db) {
      return NextResponse.json(
        { error: 'Firebase no está disponible' },
        { status: 503 }
      );
    }

    // Eventos de más de 5 minutos
    const fiveMinutesAgo = Date.now() - (5 * 60 * 1000);

    console.log('🧹 Iniciando limpieza de eventos antiguos...');
    console.log(`📅 Eliminando eventos anteriores a: ${new Date(fiveMinutesAgo).toISOString()}`);

    // Obtener eventos antiguos (máximo 500 por ejecución para no agotar quota)
    const oldEventsSnapshot = await db.collection('events')
      .where('timestampMs', '<', fiveMinutesAgo)
      .limit(500)
      .get();

    if (oldEventsSnapshot.empty) {
      console.log('✅ No hay eventos antiguos para eliminar');
      return NextResponse.json({
        message: 'No hay eventos para limpiar',
        deleted: 0
      });
    }

    // Eliminar en lotes de 50 (límite de Firestore batch)
    const batch = db.batch();
    let deleteCount = 0;

    oldEventsSnapshot.docs.forEach((doc) => {
      batch.delete(doc.ref);
      deleteCount++;
    });

    await batch.commit();

    console.log(`✅ Limpieza completada: ${deleteCount} eventos eliminados`);

    return NextResponse.json({
      success: true,
      deleted: deleteCount,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Error en limpieza de eventos:', error);
    return NextResponse.json(
      {
        error: 'Error al limpiar eventos',
        details: error instanceof Error ? error.message : String(error)
      },
      { status: 500 }
    );
  }
}

// GET para verificar el estado
export async function GET() {
  try {
    const provider = process.env.NEXT_PUBLIC_REALTIME_PROVIDER || 'broadcast';

    if (provider !== 'firebase') {
      return NextResponse.json({
        provider,
        message: 'No usando Firebase'
      });
    }

    const { getDB } = await import('@/lib/firebase/admin');
    const db = getDB();

    if (!db) {
      return NextResponse.json(
        { error: 'Firebase no disponible' },
        { status: 503 }
      );
    }

    // Contar eventos totales
    const totalSnapshot = await db.collection('events').count().get();
    const totalEvents = totalSnapshot.data().count;

    // Contar eventos recientes (últimos 5 minutos)
    const fiveMinutesAgo = Date.now() - (5 * 60 * 1000);
    const recentSnapshot = await db.collection('events')
      .where('timestampMs', '>', fiveMinutesAgo)
      .count()
      .get();
    const recentEvents = recentSnapshot.data().count;

    return NextResponse.json({
      totalEvents,
      recentEvents,
      oldEvents: totalEvents - recentEvents,
      threshold: '5 minutos',
      provider
    });

  } catch (error) {
    console.error('Error al obtener estadísticas:', error);
    return NextResponse.json(
      { error: 'Error al obtener estadísticas' },
      { status: 500 }
    );
  }
}
