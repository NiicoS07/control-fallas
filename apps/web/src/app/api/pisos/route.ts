import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { registrarAuditoria, obtenerInfoRequest } from '@/lib/audit';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';

export const dynamic = "force-dynamic";

// ✅ Obtener todos los pisos
export async function GET() {
  const startTime = Date.now();

  try {
    console.log('⏱️ [api/pisos] Iniciando query...');

    const pisos = await prisma.piso.findMany({
      include: {
        laboratorios: {
          select: {
            id: true,
            nombre: true,
            numero: true,
            layoutJson: true,
            equipos: {
              select: {
                id: true,
                estadoOperativo: true,
                estadoTecnico: true,
              },
            },
          },
        },
        aulas: {
          select: {
            id: true,
            nombre: true,
            numero: true,
            layoutJson: true,
            equipos: {
              select: {
                id: true,
                estadoOperativo: true,
                estadoTecnico: true,
              },
            },
          },
        },
      },
      orderBy: { numero: "asc" },
    });

    console.log(`✅ [api/pisos] Query exitosa: ${Date.now() - startTime}ms, ${pisos.length} pisos`);

    return NextResponse.json(pisos, {
      headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" },
    });
  } catch (error: any) {
    const elapsed = Date.now() - startTime;
    console.error(`❌ [api/pisos] Error después de ${elapsed}ms:`, error);
    console.error(`❌ [api/pisos] Error name: ${error?.name}, message: ${error?.message}`);
    console.error(`❌ [api/pisos] Stack: ${error?.stack}`);

    // Retornar array vacío en caso de error para no romper el frontend
    return NextResponse.json([], {
      status: 200, // ⚠️ Cambio crítico: 200 en lugar de 500 para no romper el frontend
      headers: {
        "Cache-Control": "no-store",
        "X-Error": "true",
        "X-Error-Message": error?.message || "Error desconocido"
      },
    });
  }
}

// ✅ Crear nuevo piso
export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const { nombre, tipo, numero } = await req.json();

    if (!nombre || !tipo || !numero) {
      return NextResponse.json(
        { error: "Los campos 'nombre', 'tipo' y 'numero' son obligatorios." },
        { status: 400 }
      );
    }

    // Validar tipo de piso
    const tipoValido = ["LABORATORIO", "AULA"];
    if (!tipoValido.includes(tipo)) {
      return NextResponse.json(
        { error: "Tipo de piso inválido." },
        { status: 400 }
      );
    }

    const piso = await prisma.piso.create({
      data: {
        nombre,
        numero: Number(numero),
        tipo, // 👈 enum directamente
      },
    });

    // Publicar evento de creación
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('pisos-updated', {
        type: 'piso-created',
        pisoId: piso.id,
        tipo: piso.tipo,
      });
      console.log('📢 Evento publicado: piso-created', piso.id);
    } catch (e) {
      console.warn('No se pudo publicar evento de creación:', e);
    }

    // Registrar auditoría
    const { ipAddress, userAgent } = obtenerInfoRequest(req);
    await registrarAuditoria({
      accion: 'CREAR',
      entidad: 'Piso',
      entidadId: piso.id,
      usuarioId: (session?.user as any)?.id || null,
      usuarioNombre: session?.user?.name || 'Sistema',
      usuarioTipo: (session?.user as any)?.rol || 'ADMIN',
      descripcion: `Piso "${nombre}" (Tipo: ${tipo}) creado`,
      metadata: { nombre, tipo, numero },
      ipAddress,
      userAgent,
    });

    return NextResponse.json(piso, { status: 201 });
  } catch (error) {
    console.error("Error al crear piso:", error);
    return NextResponse.json(
      { error: "Error al crear piso" },
      { status: 500 }
    );
  }
}
