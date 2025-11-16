import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { EstadoOperativo, EstadoTecnico, RolEquipo } from "@prisma/client";
import { syncEquipoToFirestore } from "@/lib/firestore-admin";
import { registrarAuditoria, obtenerInfoRequest } from "@/lib/audit";
import {
  validarPuedeAsignarUbicacion,
  validarPuedeDarDeBaja,
  validarUbicacionUnica,
  validarCambioEstadoOperativo,
  ErrorValidacionEquipo
} from '@/lib/validaciones-equipo';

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
        estadoOperativo: true,
        estadoTecnico: true,
        motivoBaja: true,
        fechaBaja: true,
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

  // Manejar cambios de estadoOperativo
  if (b?.estadoOperativo && Object.values(EstadoOperativo).includes(b.estadoOperativo as EstadoOperativo)) {
    data.estadoOperativo = b.estadoOperativo as EstadoOperativo;

    // Si se está dando de baja, requerir motivo
    if (b.estadoOperativo === EstadoOperativo.DADO_BAJA) {
      data.motivoBaja = b.motivoBaja || "No especificado";
      data.fechaBaja = new Date();
      data.dadoDeBajaPor = b.dadoDeBajaPor || null;
    }
  }

  // Manejar cambios de estadoTecnico
  if (b?.estadoTecnico && Object.values(EstadoTecnico).includes(b.estadoTecnico as EstadoTecnico)) {
    data.estadoTecnico = b.estadoTecnico as EstadoTecnico;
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

    // Validar ubicación única
    try {
      validarUbicacionUnica(lab, aula);
    } catch (error) {
      if (error instanceof ErrorValidacionEquipo) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      throw error;
    }

    if ("laboratorioId" in b) data.laboratorioId = lab ?? null;
    if ("aulaId" in b) data.aulaId = aula ?? null;
  }

  // Manejo de credencialDocenteId
  if ("credencialDocenteId" in b) {
    data.credencialDocenteId = b.credencialDocenteId ?? null;
  }

  try {
    // Primero obtener el equipo actual para validaciones
    const equipoActual = await prisma.equipo.findUnique({
      where: { id },
      select: {
        laboratorioId: true,
        aulaId: true,
        estadoOperativo: true,
        estadoTecnico: true,
        ticketItems: {
          where: {
            estado: { in: ['PENDIENTE', 'EN_REVISION'] }
          }
        }
      },
    });

    if (!equipoActual) {
      return NextResponse.json({ error: "no encontrado" }, { status: 404 });
    }

    // Validar cambio de estado operativo si se proporciona
    // Saltar validación si viene con _allowSetActive (desde asignación de layout)
    if (data.estadoOperativo && data.estadoOperativo !== equipoActual.estadoOperativo && !b._allowSetActive) {
      // Validar si puede cambiar de estado
      try {
        validarCambioEstadoOperativo(
          equipoActual.estadoOperativo,
          data.estadoOperativo,
          data.estadoTecnico || equipoActual.estadoTecnico
        );

        // Si se está dando de baja, validar que no tenga tickets activos
        if (data.estadoOperativo === EstadoOperativo.DADO_BAJA) {
          validarPuedeDarDeBaja({
            estadoOperativo: equipoActual.estadoOperativo,
            ticketItems: equipoActual.ticketItems,
          });
        }
      } catch (error) {
        if (error instanceof ErrorValidacionEquipo) {
          return NextResponse.json({ error: error.message }, { status: 400 });
        }
        throw error;
      }
    }

    // Validar asignación a ubicación si se proporciona
    if ((data.laboratorioId || data.aulaId) && !b._allowSetActive) {
      const estadoOp = data.estadoOperativo || equipoActual.estadoOperativo;
      const estadoTec = data.estadoTecnico || equipoActual.estadoTecnico;

      try {
        validarPuedeAsignarUbicacion(
          { estadoOperativo: estadoOp, estadoTecnico: estadoTec },
          data.laboratorioId ? 'laboratorio' : 'aula'
        );
      } catch (error) {
        if (error instanceof ErrorValidacionEquipo) {
          return NextResponse.json({ error: error.message }, { status: 400 });
        }
        throw error;
      }
    }

    // Si se está dando de baja, desactivando, o se está quitando de un laboratorio/aula, limpiar el layout
    const seDaBaja = data.estadoOperativo === EstadoOperativo.DADO_BAJA;
    const seDesactiva = data.estadoOperativo === EstadoOperativo.INACTIVO;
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
        estadoOperativo: out.estadoOperativo,
        estadoTecnico: out.estadoTecnico,
        laboratorioId: out.laboratorioId,
        aulaId: out.aulaId,
      });
    } catch (firestoreError) {
      console.error("Error al sincronizar a Firestore:", firestoreError);
      // No fallar la operación si Firestore falla
    }

    // Registrar en historial los cambios importantes
    try {
      // Cambio de estado operativo
      if (data.estadoOperativo && data.estadoOperativo !== equipoActual.estadoOperativo) {
        await prisma.historialEquipo.create({
          data: {
            equipoId: id,
            accion: data.estadoOperativo === EstadoOperativo.DADO_BAJA ? "DADO_BAJA" : "CAMBIO_ESTADO_OPERATIVO",
            detalle: `Estado operativo cambiado de ${equipoActual.estadoOperativo} a ${data.estadoOperativo}${data.motivoBaja ? ` - Motivo: ${data.motivoBaja}` : ''}`,
            estadoOperativoAnterior: equipoActual.estadoOperativo,
            estadoOperativoNuevo: data.estadoOperativo,
          },
        });
      }

      // Cambio de estado técnico
      if (data.estadoTecnico && data.estadoTecnico !== equipoActual.estadoTecnico) {
        await prisma.historialEquipo.create({
          data: {
            equipoId: id,
            accion: "CAMBIO_ESTADO_TECNICO",
            detalle: `Estado técnico cambiado de ${equipoActual.estadoTecnico} a ${data.estadoTecnico}`,
            estadoTecnicoAnterior: equipoActual.estadoTecnico,
            estadoTecnicoNuevo: data.estadoTecnico,
          },
        });
      }

      // Cambio de ubicación (laboratorio)
      if ("laboratorioId" in data && data.laboratorioId !== equipoActual.laboratorioId) {
        let detalleUbicacion = "Removido de ubicación";

        if (data.laboratorioId !== null) {
          const laboratorio = await prisma.laboratorio.findUnique({
            where: { id: data.laboratorioId },
            select: { nombre: true, numero: true },
          });
          if (laboratorio) {
            // Guardar nombre completo: "Laboratorio 505" o solo nombre si no hay número
            detalleUbicacion = laboratorio.numero
              ? `${laboratorio.nombre} ${laboratorio.numero}`
              : laboratorio.nombre;
          } else {
            detalleUbicacion = `Laboratorio ID ${data.laboratorioId}`;
          }
        }

        await prisma.historialEquipo.create({
          data: {
            equipoId: id,
            accion: data.laboratorioId === null ? "DESASIGNADO" : "ASIGNADO",
            detalle: detalleUbicacion,
            laboratorioAnteriorId: equipoActual.laboratorioId,
            laboratorioNuevoId: data.laboratorioId,
          },
        });
      }

      // Cambio de ubicación (aula)
      if ("aulaId" in data && data.aulaId !== equipoActual.aulaId) {
        let detalleUbicacion = "Removido de ubicación";

        if (data.aulaId !== null) {
          const aula = await prisma.aula.findUnique({
            where: { id: data.aulaId },
            select: { nombre: true, numero: true },
          });
          if (aula) {
            // Guardar nombre completo: "Aula 301" o solo nombre si no hay número
            detalleUbicacion = aula.numero
              ? `${aula.nombre} ${aula.numero}`
              : aula.nombre;
          } else {
            detalleUbicacion = `Aula ID ${data.aulaId}`;
          }
        }

        await prisma.historialEquipo.create({
          data: {
            equipoId: id,
            accion: data.aulaId === null ? "DESASIGNADO" : "ASIGNADO",
            detalle: detalleUbicacion,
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
        estadoOperativo: out.estadoOperativo,
        estadoTecnico: out.estadoTecnico
      });
      console.log('📢 Evento publicado: equipo-updated', id);
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    // Registrar auditoría
    const { ipAddress, userAgent } = obtenerInfoRequest(req);
    const cambios = Object.keys(data).filter(k => k !== 'updatedAt');
    await registrarAuditoria({
      accion: 'ACTUALIZAR',
      entidad: 'Equipo',
      entidadId: id,
      usuarioId: null,
      usuarioNombre: 'Sistema',
      usuarioTipo: 'ADMIN',
      descripcion: `Equipo ID ${id} actualizado - Campos modificados: ${cambios.join(', ')}`,
      metadata: {
        cambios: data,
        equipoAnterior: equipoActual,
        equipoNuevo: out,
      },
      ipAddress,
      userAgent,
    });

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
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> | { id: string } }) {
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

    // Registrar auditoría
    const { ipAddress, userAgent } = obtenerInfoRequest(req);
    await registrarAuditoria({
      accion: 'ELIMINAR',
      entidad: 'Equipo',
      entidadId: id,
      usuarioId: null,
      usuarioNombre: 'Sistema',
      usuarioTipo: 'ADMIN',
      descripcion: `Equipo ID ${id} eliminado`,
      metadata: {
        equipoEliminado: equipo,
      },
      ipAddress,
      userAgent,
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "no encontrado" }, { status: 404 });
  }
}
