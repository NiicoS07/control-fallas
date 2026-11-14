import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import {
  autorNombre,
  parseClase,
  parseDescripcion,
  parseFechaRealizacion,
  parseOptionalPositiveInt,
  parsePositiveInt,
  registroSelect,
  resolveReferencias,
} from '@/lib/api/maintenance-command';
import {
  AggregateType,
  DomainEventType,
  actorFromPrincipal,
  emitDomainEvents,
  maintenanceQueryKeys,
  maintenanceScopes,
} from '@/lib/api/realtime-events';
import { ApiError, emptyOutcome, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { numericId } from '@/lib/api/ticket-command';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';
import { resolverNombresUsuarios } from '@/lib/usuarios/nombres';
import { idsEquiposResaltados, seleccionarMantencionesRelacionadas } from '@/lib/mantenciones/detalle';

/**
 * Autoriza antes de reclamar la Idempotency-Key, igual que los comandos de
 * laboratorio: un principal rechazado no deja outcome almacenado.
 * El `tenantId` del snapshot entra a `authorize()`, que convierte un registro
 * de otro tenant en 404 antes de mirar el rol o el autor.
 */
async function loadForCommand(tenantId: string, id: number) {
  const current = await prisma.registroMantencion.findFirst({
    where: { tenantId, id },
    select: { id: true, tenantId: true, autorId: true, equipoId: true, version: true },
  });
  if (!current) throw new ApiError(404, 'NOT_FOUND', 'Registro de mantencion no encontrado');
  return current;
}

// GET /api/mantenciones/[id] - Detalle del registro; solo soporte/admin.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'SUPPORT_OR_ADMIN', { tenantId });
    const id = numericId(params.id, 'Registro ID');
    const registro = await prisma.registroMantencion.findFirst({
      where: { tenantId, id },
      select: {
        ...registroSelect,
        equipoId: true,
        laboratorioId: true,
        laboratorio: {
          select: {
            id: true,
            nombre: true,
            numero: true,
            layoutJson: true,
            equipos: {
              select: {
                id: true,
                codigoQR: true,
                estadoOperativo: true,
                estadoTecnico: true,
                tipo: { select: { id: true, nombre: true, icono: true } },
                marca: { select: { nombre: true } },
                modelo: { select: { nombre: true } },
              },
            },
          },
        },
        ticket: { select: { id: true, titulo: true, tipo: true, mantencionProgramada: true } },
      },
    });
    if (!registro) throw new ApiError(404, 'NOT_FOUND', 'Registro de mantencion no encontrado');
    if (!registro.laboratorio) throw new ApiError(404, 'NOT_FOUND', 'El laboratorio del registro no esta disponible');

    const [autor, candidatas] = await Promise.all([
      prisma.usuario.findFirst({ where: { tenantId, id: registro.autorId }, select: { rol: true } }),
      prisma.registroMantencion.findMany({
        where: {
          tenantId,
          id: { not: registro.id },
          ...(registro.equipoId != null
            ? { equipoId: registro.equipoId }
            : { laboratorioId: registro.laboratorioId }),
        },
        select: {
          id: true,
          equipoId: true,
          laboratorioId: true,
          clase: true,
          fechaRealizacion: true,
          categoria: { select: { nombre: true } },
        },
        orderBy: [{ fechaRealizacion: 'desc' }, { id: 'desc' }],
        take: 5,
      }),
    ]);

    const puedeEditar = principal.kind === 'USER' && (
      principal.role === 'ADMIN' ||
      (principal.role === 'SOPORTE_TECNICO' && registro.autorId === principal.id)
    );
    const nombres = await resolverNombresUsuarios(tenantId, [registro.autorId]);
    return jsonSuccess({
      ...registro,
      autorNombre: (registro.autorId && nombres.get(registro.autorId)) || registro.autorNombre,
      autorRol: autor?.rol ?? null,
      puedeEditar,
      equiposResaltados: idsEquiposResaltados(registro.equipoId, registro.laboratorio.equipos),
      relacionadas: seleccionarMantencionesRelacionadas(registro, candidatas),
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

// PUT /api/mantenciones/[id] - Editar; solo el autor o un admin
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    const id = numericId(params.id, 'Registro ID');
    const snapshot = await loadForCommand(tenantId, id);
    authorize(principal, 'MAINTENANCE_EDIT', snapshot);
    const body = await req.json().catch(() => ({}));

    return withIdempotency({
      request: req,
      routeId: 'maintenance.update',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        const current = await tx.registroMantencion.findFirst({
          where: { tenantId, id },
          select: { id: true, tenantId: true, autorId: true, equipoId: true, version: true, descripcion: true },
        });
        if (!current) throw new ApiError(404, 'NOT_FOUND', 'Registro de mantencion no encontrado');
        authorize(principal, 'MAINTENANCE_EDIT', current);

        const categoriaId = parsePositiveInt(body.categoriaId, 'categoriaId');
        const laboratorioId = parsePositiveInt(body.laboratorioId, 'laboratorioId');
        const equipoId = parseOptionalPositiveInt(body.equipoId, 'equipoId');
        const ticketId = parseOptionalPositiveInt(body.ticketId, 'ticketId');
        const clase = parseClase(body.clase);
        const descripcion = parseDescripcion(body.descripcion);
        const fechaRealizacion = parseFechaRealizacion(body.fechaRealizacion);

        // Al editar se acepta una categoría desactivada si ya era la del
        // registro: desactivar el catálogo no debe bloquear corregir una falta
        // de ortografía en un registro viejo.
        await resolveReferencias(
          tx,
          tenantId,
          { categoriaId, laboratorioId, equipoId, ticketId },
          { requireCategoriaActiva: false },
        );

        const updated = await tx.registroMantencion.update({
          where: { tenantId_id: { tenantId, id }, version: current.version },
          data: {
            categoriaId,
            laboratorioId,
            equipoId,
            ticketId,
            clase,
            descripcion,
            ...(fechaRealizacion ? { fechaRealizacion } : {}),
            version: { increment: 1 },
          },
          select: registroSelect,
        });

        // `withIdempotency` ya audita el comando, pero sin la entidad ni su
        // id: sin esta fila la auditoría no responde quién editó el registro 42.
        // El nombre es el de quien edita, que puede ser un admin y no el autor.
        await tx.auditLog.create({
          data: {
            tenantId,
            accion: 'ACTUALIZAR',
            entidad: 'RegistroMantencion',
            entidadId: String(id),
            usuarioId: principal.id,
            usuarioNombre: await autorNombre(tx, principal),
            usuarioTipo: principal.kind === 'USER' ? principal.role : 'DESKTOP_CREDENTIAL',
            descripcion: `Registro de mantencion #${id} editado`,
            metadata: {
              commandId: context.commandId,
              autorId: current.autorId,
              descripcionAnterior: current.descripcion,
            },
          },
        });

        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.MAINTENANCE,
          aggregateId: String(id),
          aggregateVersion: updated.version,
          type: DomainEventType.MaintenanceChanged,
          changeKinds: ['updated'],
          beforeScopes: maintenanceScopes(),
          afterScopes: maintenanceScopes(),
          // El equipo pudo cambiar: ambos historiales se invalidan.
          queryKeys: maintenanceQueryKeys(tenantId, [current.equipoId, updated.equipo?.id]),
          payload: { registro: updated },
        }]);

        return successOutcome(updated, context.meta);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

// DELETE /api/mantenciones/[id] - Eliminar; solo el autor o un admin
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    const id = numericId(params.id, 'Registro ID');
    const snapshot = await loadForCommand(tenantId, id);
    authorize(principal, 'MAINTENANCE_EDIT', snapshot);

    return withIdempotency({
      request: req,
      routeId: 'maintenance.delete',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body: {},
      execute: async (tx, context) => {
        const current = await tx.registroMantencion.findFirst({
          where: { tenantId, id },
          select: {
            id: true, tenantId: true, autorId: true, autorNombre: true, equipoId: true,
            version: true, clase: true, descripcion: true, laboratorioId: true, categoriaId: true,
          },
        });
        if (!current) throw new ApiError(404, 'NOT_FOUND', 'Registro de mantencion no encontrado');
        authorize(principal, 'MAINTENANCE_EDIT', current);

        await tx.registroMantencion.delete({ where: { tenantId_id: { tenantId, id } } });

        await tx.auditLog.create({
          data: {
            tenantId,
            accion: 'ELIMINAR',
            entidad: 'RegistroMantencion',
            entidadId: String(id),
            usuarioId: principal.id,
            usuarioNombre: await autorNombre(tx, principal),
            usuarioTipo: principal.kind === 'USER' ? principal.role : 'DESKTOP_CREDENTIAL',
            descripcion: `Registro de mantencion #${id} eliminado`,
            // El registro ya no existe: la metadata es lo único que queda de él.
            metadata: {
              commandId: context.commandId,
              clase: current.clase,
              categoriaId: current.categoriaId,
              laboratorioId: current.laboratorioId,
              equipoId: current.equipoId,
              descripcion: current.descripcion,
              autorId: current.autorId,
              autorNombre: current.autorNombre,
            },
          },
        });

        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.MAINTENANCE,
          aggregateId: String(id),
          aggregateVersion: current.version + 1,
          type: DomainEventType.MaintenanceChanged,
          changeKinds: ['deleted'],
          // El borrado mantiene los scopes previos para que quien ya estaba
          // suscrito se entere de la lápida, y deja los nuevos vacíos.
          beforeScopes: maintenanceScopes(),
          afterScopes: [],
          queryKeys: maintenanceQueryKeys(tenantId, [current.equipoId]),
          payload: { registroId: id },
        }]);

        return emptyOutcome();
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
