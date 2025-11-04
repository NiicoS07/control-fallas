import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { EstadoEquipo, RolEquipo } from "@prisma/client";
import { syncEquipoToFirestore } from "@/lib/firestore-admin";

function toNum(v: any) {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// GET /api/equipos_api/:id
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> | { id: string } }) {
  const resolvedParams = params instanceof Promise ? await params : params;
  const id = toNum(resolvedParams.id);
  if (!id) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  try {
    const equipo = await prisma.equipo.findUnique({
      where: { id },
      select: {
        id: true,
        codigoQR: true,
        qrImpreso: true,
        qrImpresoFecha: true,
        estado: true,
        descripcion: true,
        rol: true,
        laboratorioId: true,
        aulaId: true,
        credencialDocenteId: true,
        tipoId: true,
        marcaId: true,
        modeloId: true,
        tipo: { select: { id: true, nombre: true } },
        marca: { select: { id: true, nombre: true } },
        modelo: { select: { id: true, nombre: true } },
        credencialDocente: {
          select: {
            id: true,
            username: true,
          },
        },
        // Ubicación completa
        laboratorio: {
          select: {
            id: true,
            nombre: true,
            pisoId: true,
            piso: {
              select: {
                id: true,
                nombre: true,
                numero: true,
              },
            },
          },
        },
        aula: {
          select: {
            id: true,
            nombre: true,
            pisoId: true,
            piso: {
              select: {
                id: true,
                nombre: true,
                numero: true,
              },
            },
          },
        },
        // Historial de tickets
        ticketItems: {
          select: {
            ticket: {
              select: {
                id: true,
                titulo: true,
                descripcion: true,
                estado: true,
                fechaReporte: true,
                fechaActualizacion: true,
                fechaCierre: true,
                reportadoPor: true,
                asignadoA: true,
              },
            },
          },
          orderBy: {
            createdAt: 'desc',
          },
          take: 20, // Últimos 20 tickets
        },
      },
    });

    if (!equipo) {
      return NextResponse.json({ error: "no encontrado" }, { status: 404 });
    }

    // Formatear respuesta para la app móvil
    const response = {
      ...equipo,
      ubicacion: {
        aula: equipo.aula || null,
        laboratorio: equipo.laboratorio || null,
        piso: equipo.laboratorio?.piso || equipo.aula?.piso || null,
      },
      historialTickets: equipo.ticketItems.map(item => item.ticket),
    };

    // Limpiar campos redundantes
    delete (response as any).laboratorio;
    delete (response as any).aula;
    delete (response as any).ticketItems;

    return NextResponse.json(response);
  } catch (error) {
    console.error("Error en GET /api/equipos_api/[id]:", error);
    return NextResponse.json({ error: "error al obtener equipo" }, { status: 500 });
  }
}

// PUT /api/equipos_api/:id
// Body acepta: { descripcion?, estado?, rol?(null o enum), tipoId?, marcaId?, modeloId?, laboratorioId?, aulaId? }
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> | { id: string } }) {
  const resolvedParams = params instanceof Promise ? await params : params;
  const id = toNum(resolvedParams.id);
  if (!id) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  const b = await req.json().catch(() => ({}));
  const data: any = {};

  if ("descripcion" in b) data.descripcion = b.descripcion ?? null;

  if (b?.estado && Object.values(EstadoEquipo).includes(b.estado as EstadoEquipo)) {
    // RESTRICCIÓN: No permitir cambiar a ACTIVO directamente desde API
    // El estado ACTIVO solo se asigna desde el layout (drag & drop)
    if (b.estado === "ACTIVO" && !b._allowSetActive) {
      return NextResponse.json(
        { error: "No se puede cambiar a ACTIVO desde aquí. Asigna el equipo en el layout del laboratorio/aula." },
        { status: 400 }
      );
    }
    data.estado = b.estado as EstadoEquipo;
  }

  if ("rol" in b) {
    if (b.rol === null) data.rol = null;
    else if (Object.values(RolEquipo).includes(b.rol as RolEquipo)) {
      data.rol = b.rol as RolEquipo;
    }
  }

  if (b?.tipoId) data.tipoId = toNum(b.tipoId);
  if ("marcaId" in b) data.marcaId = b.marcaId ? toNum(b.marcaId) : null;
  if ("modeloId" in b) data.modeloId = b.modeloId ? toNum(b.modeloId) : null;

  if ("laboratorioId" in b || "aulaId" in b) {
    const lab = "laboratorioId" in b ? toNum(b.laboratorioId) : undefined;
    const aula = "aulaId" in b ? toNum(b.aulaId) : undefined;

    if (lab && aula) {
      return NextResponse.json(
        { error: "laboratorioId y aulaId no pueden estar presentes a la vez" },
        { status: 400 }
      );
    }
    if ("laboratorioId" in b) data.laboratorioId = lab ?? null;
    if ("aulaId" in b) data.aulaId = aula ?? null;
  }

  // Manejo de credencialDocenteId
  if ("credencialDocenteId" in b) {
    data.credencialDocenteId = b.credencialDocenteId ?? null;
  }

  try {
    // Primero obtener el equipo actual para saber si está asignado a un laboratorio/aula
    const equipoActual = await prisma.equipo.findUnique({
      where: { id },
      select: { laboratorioId: true, aulaId: true, estado: true },
    });

    if (!equipoActual) {
      return NextResponse.json({ error: "no encontrado" }, { status: 404 });
    }

    // Si se está dando de baja, desactivando, o se está quitando de un laboratorio/aula, limpiar el layout
    const seDaBaja = data.estado === EstadoEquipo.DADO_BAJA;
    const seDesactiva = data.estado === EstadoEquipo.INACTIVO;
    const seQuitaLab = "laboratorioId" in b && b.laboratorioId === null && equipoActual.laboratorioId;
    const seQuitaAula = "aulaId" in b && b.aulaId === null && equipoActual.aulaId;

    console.log(`🔍 Equipo ${id}: seDaBaja=${seDaBaja}, seDesactiva=${seDesactiva}, seQuitaLab=${seQuitaLab}, seQuitaAula=${seQuitaAula}`);
    console.log(`🔍 Equipo ${id}: equipoActual.laboratorioId=${equipoActual.laboratorioId}, equipoActual.aulaId=${equipoActual.aulaId}`);

    if (seDaBaja || seDesactiva || seQuitaLab || seQuitaAula) {
      const labId = equipoActual.laboratorioId;
      const aulaId = equipoActual.aulaId;
      console.log(`🧹 Limpiando layout: labId=${labId}, aulaId=${aulaId}`);

      // Limpiar del laboratorio si corresponde
      if (labId) {
        try {
          const lab = await prisma.laboratorio.findUnique({
            where: { id: labId },
            select: { layoutJson: true },
          });

          if (lab && lab.layoutJson && Array.isArray(lab.layoutJson)) {
            const layout = lab.layoutJson as any[][];
            let cambios = false;

            for (const fila of layout) {
              if (Array.isArray(fila)) {
                for (const celda of fila) {
                  if (celda && celda.equipoId === id) {
                    celda.equipoId = undefined;
                    celda.equipo = undefined;
                    cambios = true;
                  }
                }
              }
            }

            if (cambios) {
              await prisma.laboratorio.update({
                where: { id: labId },
                data: { layoutJson: layout },
              });
              console.log(`✅ Layout del laboratorio ${labId} limpiado (equipo ${id} removido)`);
            } else {
              console.log(`⚠️ No se encontró el equipo ${id} en el layout del laboratorio ${labId}`);
            }
          }
        } catch (layoutError) {
          console.error(`Error al limpiar layout del laboratorio ${labId}:`, layoutError);
          // Continuar con la actualización del equipo aunque falle la limpieza del layout
        }

        // Si se da de baja o se desactiva, asegurarse de quitar la asignación
        if (seDaBaja || seDesactiva) {
          data.laboratorioId = null;
        }
      }

      // Limpiar del aula si corresponde
      if (aulaId) {
        try {
          const aula = await prisma.aula.findUnique({
            where: { id: aulaId },
            select: { layoutJson: true },
          });

          if (aula && aula.layoutJson && Array.isArray(aula.layoutJson)) {
            const layout = aula.layoutJson as any[][];
            let cambios = false;

            for (const fila of layout) {
              if (Array.isArray(fila)) {
                for (const celda of fila) {
                  if (celda && celda.equipoId === id) {
                    celda.equipoId = undefined;
                    celda.equipo = undefined;
                    cambios = true;
                  }
                }
              }
            }

            if (cambios) {
              await prisma.aula.update({
                where: { id: aulaId },
                data: { layoutJson: layout },
              });
            }
          }
        } catch (layoutError) {
          console.error(`Error al limpiar layout del aula ${aulaId}:`, layoutError);
          // Continuar con la actualización del equipo aunque falle la limpieza del layout
        }

        // Si se da de baja o se desactiva, asegurarse de quitar la asignación
        if (seDaBaja || seDesactiva) {
          data.aulaId = null;
        }
      }
    }

    const out = await prisma.equipo.update({ where: { id }, data });

    // Sincronizar a Firestore (solo si está habilitado)
    try {
      await syncEquipoToFirestore({
        id: out.id,
        estado: out.estado,
        laboratorioId: out.laboratorioId,
        aulaId: out.aulaId,
      });
    } catch (firestoreError) {
      console.error("Error al sincronizar a Firestore:", firestoreError);
      // No fallar la operación si Firestore falla
    }

    // Registrar en historial los cambios importantes
    try {
      // Cambio de estado
      if (data.estado && data.estado !== equipoActual.estado) {
        await prisma.historialEquipo.create({
          data: {
            equipoId: id,
            accion: data.estado === EstadoEquipo.DADO_BAJA ? "DADO_BAJA" : "CAMBIO_ESTADO",
            detalle: `Estado cambiado de ${equipoActual.estado} a ${data.estado}`,
            estadoAnterior: equipoActual.estado,
            estadoNuevo: data.estado,
          },
        });
      }

      // Cambio de ubicación (laboratorio)
      if ("laboratorioId" in data && data.laboratorioId !== equipoActual.laboratorioId) {
        await prisma.historialEquipo.create({
          data: {
            equipoId: id,
            accion: data.laboratorioId === null ? "DESASIGNADO" : "ASIGNADO",
            detalle: data.laboratorioId === null
              ? "Equipo removido del laboratorio"
              : `Equipo asignado a laboratorio ID ${data.laboratorioId}`,
            laboratorioAnteriorId: equipoActual.laboratorioId,
            laboratorioNuevoId: data.laboratorioId,
          },
        });
      }

      // Cambio de ubicación (aula)
      if ("aulaId" in data && data.aulaId !== equipoActual.aulaId) {
        await prisma.historialEquipo.create({
          data: {
            equipoId: id,
            accion: data.aulaId === null ? "DESASIGNADO" : "ASIGNADO",
            detalle: data.aulaId === null
              ? "Equipo removido del aula"
              : `Equipo asignado a aula ID ${data.aulaId}`,
            aulaAnteriorId: equipoActual.aulaId,
            aulaNuevoId: data.aulaId,
          },
        });
      }
    } catch (historialError) {
      console.error("Error al registrar en historial:", historialError);
      // No fallar la operación si falla el historial
    }

    // Emitir evento de actualización para sincronización en tiempo real
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('equipos-updated', {
        type: 'equipo-updated',
        equipoId: id,
        laboratorioId: out.laboratorioId,
        aulaId: out.aulaId,
        estado: out.estado
      });
      console.log('📢 Evento publicado: equipo-updated', id);
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    return NextResponse.json(out);
  } catch (e) {
    console.error("Error en PUT /api/equipos_api/[id]:", e);
    console.error("Data que se intentó actualizar:", data);
    console.error("Body recibido:", b);
    return NextResponse.json({
      error: "error al actualizar",
      details: e instanceof Error ? e.message : String(e)
    }, { status: 500 });
  }
}

// DELETE /api/equipos_api/:id
export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> | { id: string } }) {
  const resolvedParams = params instanceof Promise ? await params : params;
  const id = toNum(resolvedParams.id);
  if (!id) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  try {
    // Obtener info del equipo antes de eliminarlo para el evento
    const equipo = await prisma.equipo.findUnique({
      where: { id },
      select: { laboratorioId: true, aulaId: true },
    });

    await prisma.equipo.delete({ where: { id } });

    // Emitir evento de actualización
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('equipos-updated', {
        type: 'equipo-deleted',
        equipoId: id,
        laboratorioId: equipo?.laboratorioId,
        aulaId: equipo?.aulaId,
      });
      console.log('📢 Evento publicado: equipo-deleted', id);
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "no encontrado" }, { status: 404 });
  }
}
