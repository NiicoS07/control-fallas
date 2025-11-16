import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { registrarAuditoria, obtenerInfoRequest } from '@/lib/audit';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';

export const dynamic = "force-dynamic";

// ✅ GET /api/aulas/[id] → obtener aula por ID
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  try {
    const aula = await prisma.aula.findUnique({
      where: { id: Number(params.id) },
      include: { piso: { select: { id: true, nombre: true } } },
    });

    if (!aula) {
      return NextResponse.json(
        { error: "Aula no encontrada" },
        { status: 404 }
      );
    }

    // Si tiene layoutJson, cargar los equipos asociados
    if (aula.layoutJson && Array.isArray(aula.layoutJson)) {
      const equipoIds = (aula.layoutJson as any[][])
        .flat()
        .filter((slot) => slot.equipoId)
        .map((slot) => slot.equipoId);

      if (equipoIds.length > 0) {
        const equipos = await prisma.equipo.findMany({
          where: { id: { in: equipoIds } },
          select: {
            id: true,
            codigoQR: true,
            estadoOperativo: true,
            estadoTecnico: true,
            rol: true,
            tipo: { select: { nombre: true, icono: true } },
            marca: { select: { nombre: true } },
            modelo: { select: { nombre: true } },
          },
        });

        const equiposMap = new Map(equipos.map((e) => [e.id, e]));

        // Agregar equipos completos al layoutJson
        const layoutWithEquipos = (aula.layoutJson as any[][]).map((row) =>
          row.map((slot) => {
            if (!slot.equipoId) return slot;
            const equipo = equiposMap.get(slot.equipoId);
            return {
              ...slot,
              equipo: equipo || null,
            };
          })
        );

        return NextResponse.json(
          { ...aula, layoutJson: layoutWithEquipos },
          { headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    return NextResponse.json(aula, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Error al obtener aula:", error);
    return NextResponse.json(
      { error: "Error al obtener aula" },
      { status: 500 }
    );
  }
}

// ✅ PUT /api/aulas/[id] → actualizar aula
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  try {
    const body = await req.json();
    const { nombre, numero, pisoId, layoutJson } = body as {
      nombre?: string;
      numero?: string | null;
      pisoId?: number | null;
      layoutJson?: any;
    };

    const data: any = {};
    if (nombre !== undefined) data.nombre = nombre;
    if (numero !== undefined) data.numero = numero;
    if (layoutJson !== undefined) data.layoutJson = layoutJson;

    if (pisoId === null) {
      data.pisoId = null;
    } else if (typeof pisoId === "number") {
      const pisoExiste = await prisma.piso.findUnique({ where: { id: pisoId } });
      if (!pisoExiste) {
        return NextResponse.json(
          { error: `El piso ${pisoId} no existe` },
          { status: 400 }
        );
      }
      data.pisoId = pisoId;
    }

    const aulaActualizada = await prisma.aula.update({
      where: { id: Number(params.id) },
      data,
      include: { piso: { select: { id: true, nombre: true } } },
    });

    // Publicar eventos de actualización para sincronización en tiempo real
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');

      // Evento para las listas de gestión
      await publishEvent('aulas', {
        type: 'aula-updated',
        aulaId: Number(params.id),
      });
      console.log('📢 Evento publicado: aula-updated', params.id);

      // Evento para el editor de equipos si hubo cambio de layout
      if (layoutJson !== undefined) {
        await publishEvent('equipos-updated', {
          type: 'aula-updated',
          aulaId: Number(params.id),
          hasLayoutChange: true,
        });
        console.log('📢 Evento publicado: aula-updated (layout)', params.id);
      }
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    // Registrar auditoría
    const session = await getServerSession(authOptions);
    const { ipAddress, userAgent } = obtenerInfoRequest(req);
    await registrarAuditoria({
      accion: 'ACTUALIZAR',
      entidad: 'Aula',
      entidadId: Number(params.id),
      usuarioId: (session?.user as any)?.id || null,
      usuarioNombre: session?.user?.name || 'Sistema',
      usuarioTipo: (session?.user as any)?.rol || 'ADMIN',
      descripcion: `Aula ID ${params.id} actualizada`,
      metadata: { cambios: body },
      ipAddress,
      userAgent,
    });

    return NextResponse.json(aulaActualizada, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Error al actualizar aula:", error);
    return NextResponse.json(
      { error: "Error al actualizar aula" },
      { status: 500 }
    );
  }
}

// ✅ DELETE /api/aulas/[id]
export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  try {
    const aulaId = Number(params.id);

    // Primero verificar si tiene equipos asignados
    const equiposAsignados = await prisma.equipo.count({
      where: { aulaId: aulaId },
    });

    if (equiposAsignados > 0) {
      return NextResponse.json(
        {
          error: `No se puede eliminar el aula porque tiene ${equiposAsignados} ${equiposAsignados === 1 ? 'equipo asignado' : 'equipos asignados'}. Por favor, reasigna o elimina los equipos primero.`
        },
        { status: 400 }
      );
    }

    // Primero obtenemos el aula para saber si está asignada a un piso
    const aula = await prisma.aula.findUnique({
      where: { id: aulaId },
      select: { pisoId: true },
    });

    if (!aula) {
      return NextResponse.json(
        { error: "Aula no encontrada" },
        { status: 404 }
      );
    }

    // Si está asignada a un piso, limpiamos el layoutJson
    if (aula.pisoId) {
      const piso = await prisma.piso.findUnique({
        where: { id: aula.pisoId },
        select: { layoutJson: true },
      });

      if (piso && piso.layoutJson) {
        const layout = piso.layoutJson as any[][];

        // Limpiar todas las celdas que tengan esta aula
        for (const fila of layout) {
          for (const celda of fila) {
            if (celda.salaId === aulaId) {
              celda.salaId = null;
              celda.salaNombre = null;
            }
          }
        }

        // Actualizar el piso con el layout limpio
        await prisma.piso.update({
          where: { id: aula.pisoId },
          data: { layoutJson: layout },
        });
      }
    }

    // Ahora sí eliminamos el aula
    await prisma.aula.delete({
      where: { id: aulaId },
    });

    // Publicar evento de eliminación
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('aulas', {
        type: 'aula-deleted',
        aulaId: aulaId,
      });
      console.log('📢 Evento publicado: aula-deleted', aulaId);
    } catch (e) {
      console.warn('No se pudo publicar evento de eliminación:', e);
    }

    // Registrar auditoría
    const session = await getServerSession(authOptions);
    const { ipAddress, userAgent } = obtenerInfoRequest(_req);
    await registrarAuditoria({
      accion: 'ELIMINAR',
      entidad: 'Aula',
      entidadId: aulaId,
      usuarioId: (session?.user as any)?.id || null,
      usuarioNombre: session?.user?.name || 'Sistema',
      usuarioTipo: (session?.user as any)?.rol || 'ADMIN',
      descripcion: `Aula ID ${aulaId} eliminada`,
      metadata: {},
      ipAddress,
      userAgent,
    });

    return NextResponse.json({ message: "Aula eliminada" }, { status: 200 });
  } catch (error) {
    console.error("Error al eliminar aula:", error);
    return NextResponse.json(
      { error: "Error al eliminar aula" },
      { status: 500 }
    );
  }
}
