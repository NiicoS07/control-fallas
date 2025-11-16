import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { registrarAuditoria, obtenerInfoRequest } from '@/lib/audit';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';

export const dynamic = "force-dynamic";

// ✅ GET: obtener todas las aulas
export async function GET() {
  try {
    const aulas = await prisma.aula.findMany({
      include: { piso: { select: { id: true, nombre: true } } },
      orderBy: { id: "asc" },
    });

    // Hidratar layoutJson con información de equipos actualizados
    const aulasHidratadas = await Promise.all(
      aulas.map(async (aula) => {
        if (!aula.layoutJson || !Array.isArray(aula.layoutJson)) {
          return aula;
        }

        // Obtener todos los equipoIds del layout
        const equipoIds = (aula.layoutJson as any[][])
          .flat()
          .filter((slot) => slot.equipoId)
          .map((slot) => slot.equipoId);

        if (equipoIds.length === 0) {
          return aula;
        }

        // Consultar todos los equipos de esta aula
        const equipos = await prisma.equipo.findMany({
          where: { id: { in: equipoIds } },
          include: {
            tipo: { select: { nombre: true, icono: true } },
            marca: { select: { nombre: true } },
            modelo: { select: { nombre: true } },
          },
        });

        // Crear un mapa para acceso rápido
        const equiposMap = new Map(equipos.map((e) => [e.id, e]));

        // Hidratar el layoutJson
        const layoutHidratado = (aula.layoutJson as any[][]).map((row) =>
          row.map((slot) => {
            if (!slot.equipoId) return slot;
            const equipo = equiposMap.get(slot.equipoId);
            return {
              ...slot,
              equipo: equipo || null,
            };
          })
        );

        return {
          ...aula,
          layoutJson: layoutHidratado,
        };
      })
    );

    return NextResponse.json(aulasHidratadas, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Error al obtener aulas:", error);
    return NextResponse.json(
      { error: "Error al obtener aulas" },
      { status: 500 }
    );
  }
}

// ✅ POST: crear aula sin piso asignado
export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const { nombre, numero } = await req.json();

    if (!nombre) {
      return NextResponse.json(
        { error: "El campo 'nombre' es obligatorio." },
        { status: 400 }
      );
    }

    const nuevaAula = await prisma.aula.create({
      data: {
        nombre,
        numero: numero || null,
        pisoId: null,
      },
    });

    // Publicar evento de creación
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('aulas', {
        type: 'aula-created',
        aulaId: nuevaAula.id,
      });
      console.log('📢 Evento publicado: aula-created', nuevaAula.id);
    } catch (e) {
      console.warn('No se pudo publicar evento de creación:', e);
    }

    // Registrar auditoría
    const { ipAddress, userAgent } = obtenerInfoRequest(req);
    await registrarAuditoria({
      accion: 'CREAR',
      entidad: 'Aula',
      entidadId: nuevaAula.id,
      usuarioId: (session?.user as any)?.id || null,
      usuarioNombre: session?.user?.name || 'Sistema',
      usuarioTipo: (session?.user as any)?.rol || 'ADMIN',
      descripcion: `Aula "${nombre}" creada`,
      metadata: { nombre, numero },
      ipAddress,
      userAgent,
    });

    return NextResponse.json(nuevaAula, { status: 201 });
  } catch (error: any) {
    console.error("Error al crear aula:", error);
    return NextResponse.json(
      { error: error.message || "Error al crear aula" },
      { status: 500 }
    );
  }
}
