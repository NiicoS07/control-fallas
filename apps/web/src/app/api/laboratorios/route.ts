import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { registrarAuditoria, obtenerInfoRequest } from '@/lib/audit';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';

export const dynamic = "force-dynamic";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

export async function GET() {
  try {
    const labs = await prisma.laboratorio.findMany({
      include: { piso: { select: { id: true, nombre: true } } },
      orderBy: { id: "asc" },
    });

    // Hidratar layoutJson con información de equipos actualizados
    const labsHidratados = await Promise.all(
      labs.map(async (lab) => {
        if (!lab.layoutJson || !Array.isArray(lab.layoutJson)) {
          return lab;
        }

        // Obtener todos los equipoIds del layout
        const equipoIds = (lab.layoutJson as any[][])
          .flat()
          .filter((slot) => slot.equipoId)
          .map((slot) => slot.equipoId);

        if (equipoIds.length === 0) {
          return lab;
        }

        // Consultar todos los equipos de este laboratorio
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
        const layoutHidratado = (lab.layoutJson as any[][]).map((row) =>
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
          ...lab,
          layoutJson: layoutHidratado,
        };
      })
    );

    return NextResponse.json(labsHidratados, {
      headers: {
        "Cache-Control": "no-store",
        ...corsHeaders,
      },
    });
  } catch (error) {
    console.error("Error al obtener laboratorios:", error);
    return NextResponse.json(
      { error: "Error al obtener laboratorios" },
      { status: 500, headers: corsHeaders }
    );
  }
}

// ✅ POST: crear laboratorio sin piso
export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const { nombre, numero } = await req.json();

    console.log("Body recibido:", { nombre, numero }); // 👈 agrega esto para verificar

    if (!nombre) {
      return NextResponse.json(
        { error: "El campo 'nombre' es obligatorio." },
        { status: 400 }
      );
    }

    const nuevoLab = await prisma.laboratorio.create({
      data: {
        nombre,
        numero: numero || null,
        pisoId: null, // ✅ sin asignar
      },
    });

    // Publicar evento de creación
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('labs', {
        type: 'lab-created',
        laboratorioId: nuevoLab.id,
      });
      console.log('📢 Evento publicado: lab-created', nuevoLab.id);
    } catch (e) {
      console.warn('No se pudo publicar evento de creación:', e);
    }

    // Registrar auditoría
    const { ipAddress, userAgent } = obtenerInfoRequest(req);
    await registrarAuditoria({
      accion: 'CREAR',
      entidad: 'Laboratorio',
      entidadId: nuevoLab.id,
      usuarioId: (session?.user as any)?.id || null,
      usuarioNombre: session?.user?.name || 'Sistema',
      usuarioTipo: (session?.user as any)?.rol || 'ADMIN',
      descripcion: `Laboratorio "${nombre}" creado`,
      metadata: { nombre, numero },
      ipAddress,
      userAgent,
    });

    return NextResponse.json(nuevoLab, { status: 201, headers: corsHeaders });
  } catch (error: any) {
    console.error("Error al crear laboratorio:", error);
    return NextResponse.json(
      { error: error.message || "Error al crear laboratorio" },
      { status: 500, headers: corsHeaders }
    );
  }
}
