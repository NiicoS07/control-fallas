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

// ✅ GET /api/laboratorios/[id]  → obtener un laboratorio por id (SIN caché)
export async function GET(
  _req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const labId = Number(params.id);
    const laboratorio = await prisma.laboratorio.findUnique({
      where: { id: labId },
      include: {
        piso: {
          select: { id: true, nombre: true, numero: true },
        },
      },
    });

    if (!laboratorio) {
      return NextResponse.json({ error: "Laboratorio no encontrado" }, { status: 404, headers: corsHeaders });
    }

    // Hidratar layoutJson con información de equipos actualizados
    if (laboratorio.layoutJson && Array.isArray(laboratorio.layoutJson)) {
      // Obtener todos los equipoIds del layout
      const equipoIds = (laboratorio.layoutJson as any[][])
        .flat()
        .filter((slot) => slot.equipoId)
        .map((slot) => slot.equipoId);

      if (equipoIds.length > 0) {
        // Consultar todos los equipos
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
        const layoutHidratado = (laboratorio.layoutJson as any[][]).map((row) =>
          row.map((slot) => {
            if (!slot.equipoId) return slot;
            const equipo = equiposMap.get(slot.equipoId);
            return {
              ...slot,
              equipo: equipo || null,
            };
          })
        );

        laboratorio.layoutJson = layoutHidratado as any;
      }
    }

    return NextResponse.json(laboratorio, {
      headers: { "Cache-Control": "no-store", ...corsHeaders },
    });
  } catch (error) {
    console.error("Error al obtener laboratorio:", error);
    return NextResponse.json({ error: "Error al obtener laboratorio" }, { status: 500, headers: corsHeaders });
  }
}


// ✅ PUT /api/laboratorios/[id]  → actualizar laboratorio (nombre, numero, pisoId)
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  try {
    const body = await req.json();
    const { nombre, numero, pisoId, layoutJson } = body as {
      nombre?: string;
      numero?: string | null;
      pisoId?: number | null; // puede venir null, number o undefined
      layoutJson?: any; // JSON del layout
    };

    const data: any = {};
    if (nombre !== undefined) data.nombre = nombre;
    if (numero !== undefined) data.numero = numero;
    if (layoutJson !== undefined) data.layoutJson = layoutJson;

    if (pisoId === null) {
      // desasignar piso
      data.pisoId = null;
    } else if (typeof pisoId === "number") {
      // (opcional) valida que exista el piso antes de asignar
      const pisoExiste = await prisma.piso.findUnique({ where: { id: pisoId } });
      if (!pisoExiste) {
        return NextResponse.json(
          { error: `El piso ${pisoId} no existe` },
          { status: 400, headers: corsHeaders }
        );
      }
      // asignar piso
      data.pisoId = pisoId; // o data.piso = { connect: { id: pisoId } }
    }
    // si pisoId viene undefined, no tocamos la relación

    const labActualizado = await prisma.laboratorio.update({
      where: { id: Number(params.id) },
      data,
      include: { piso: { select: { id: true, nombre: true } } },
    });

    // Emitir eventos de actualización para sincronización en tiempo real
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');

      // Evento para las listas de gestión
      await publishEvent('labs', {
        type: 'lab-updated',
        laboratorioId: Number(params.id),
      });
      console.log('📢 Evento publicado: lab-updated', params.id);

      // Evento para el editor de equipos si hubo cambio de layout
      if (layoutJson !== undefined) {
        await publishEvent('equipos-updated', {
          type: 'laboratorio-updated',
          laboratorioId: Number(params.id),
          hasLayoutChange: true,
        });
        console.log('📢 Evento publicado: laboratorio-updated (layout)', params.id);
      }
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    // Registrar auditoría
    const session = await getServerSession(authOptions);
    const { ipAddress, userAgent } = obtenerInfoRequest(req);
    await registrarAuditoria({
      accion: 'ACTUALIZAR',
      entidad: 'Laboratorio',
      entidadId: Number(params.id),
      usuarioId: (session?.user as any)?.id || null,
      usuarioNombre: session?.user?.name || 'Sistema',
      usuarioTipo: (session?.user as any)?.rol || 'ADMIN',
      descripcion: `Laboratorio ID ${params.id} actualizado`,
      metadata: { cambios: body },
      ipAddress,
      userAgent,
    });

    return NextResponse.json(labActualizado, {
      headers: { "Cache-Control": "no-store", ...corsHeaders },
    });
  } catch (error) {
    console.error("Error al actualizar laboratorio:", error);
    return NextResponse.json(
      { error: "Error al actualizar laboratorio" },
      { status: 500, headers: corsHeaders }
    );
  }
}

// ✅ DELETE /api/laboratorios/[id]
export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  try {
    const labId = Number(params.id);

    // Primero verificar si tiene equipos asignados
    const equiposAsignados = await prisma.equipo.count({
      where: { laboratorioId: labId },
    });

    if (equiposAsignados > 0) {
      return NextResponse.json(
        {
          error: `No se puede eliminar el laboratorio porque tiene ${equiposAsignados} ${equiposAsignados === 1 ? 'equipo asignado' : 'equipos asignados'}. Por favor, reasigna o elimina los equipos primero.`
        },
        { status: 400, headers: corsHeaders }
      );
    }

    // Primero obtenemos el laboratorio para saber si está asignado a un piso
    const lab = await prisma.laboratorio.findUnique({
      where: { id: labId },
      select: { pisoId: true },
    });

    if (!lab) {
      return NextResponse.json(
        { error: "Laboratorio no encontrado" },
        { status: 404, headers: corsHeaders }
      );
    }

    // Si está asignado a un piso, limpiamos el layoutJson
    if (lab.pisoId) {
      const piso = await prisma.piso.findUnique({
        where: { id: lab.pisoId },
        select: { layoutJson: true },
      });

      if (piso && piso.layoutJson) {
        const layout = piso.layoutJson as any[][];

        // Limpiar todas las celdas que tengan este laboratorio
        for (const fila of layout) {
          for (const celda of fila) {
            if (celda.labId === labId) {
              celda.labId = null;
              celda.labNombre = null;
            }
          }
        }

        // Actualizar el piso con el layout limpio
        await prisma.piso.update({
          where: { id: lab.pisoId },
          data: { layoutJson: layout },
        });
      }
    }

    // Ahora sí eliminamos el laboratorio
    await prisma.laboratorio.delete({
      where: { id: labId },
    });

    // Publicar evento de eliminación
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('labs', {
        type: 'lab-deleted',
        laboratorioId: labId,
      });
      console.log('📢 Evento publicado: lab-deleted', labId);
    } catch (e) {
      console.warn('No se pudo publicar evento de eliminación:', e);
    }

    // Registrar auditoría
    const session = await getServerSession(authOptions);
    const { ipAddress, userAgent } = obtenerInfoRequest(_req);
    await registrarAuditoria({
      accion: 'ELIMINAR',
      entidad: 'Laboratorio',
      entidadId: labId,
      usuarioId: (session?.user as any)?.id || null,
      usuarioNombre: session?.user?.name || 'Sistema',
      usuarioTipo: (session?.user as any)?.rol || 'ADMIN',
      descripcion: `Laboratorio ID ${labId} eliminado`,
      metadata: {},
      ipAddress,
      userAgent,
    });

    return NextResponse.json({ message: "Laboratorio eliminado" }, { status: 200, headers: corsHeaders });
  } catch (error) {
    console.error("Error al eliminar laboratorio:", error);
    return NextResponse.json(
      { error: "Error al eliminar laboratorio" },
      { status: 500, headers: corsHeaders }
    );
  }
}
