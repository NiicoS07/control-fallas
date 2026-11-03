import { NextRequest } from 'next/server';
import { EstadoRespuestaRequerimientos, PrincipalKind, Prisma } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import {
  AggregateType,
  DomainEventType,
  actorFromPrincipal,
  emitDomainEvents,
  requirementQueryKeys,
  requirementScopes,
} from '@/lib/api/realtime-events';
import {
  actorNombre,
  assertCampanaAbierta,
  auditarRequerimiento,
  cargarRespuestasDeCampana,
  espacioDeRespuesta,
  ESTADOS_SIN_FILA,
  type EstadoRespuestaConsolidada,
  loadCampana,
  parseEspacio,
  parseEstadoRespuesta,
  parseLineas,
  parseObservaciones,
  parseVersionEsperada,
  respuestaSelect,
} from '@/lib/api/requirements-command';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { numericId } from '@/lib/api/ticket-command';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

/**
 * GET /api/requerimientos/campanas/[id]/respuestas - Las respuestas de la
 * campaña con sus líneas. Admin y soporte.
 *
 * `?estado=PENDIENTE` recorta a lo que falta por cargar, que es la pregunta que
 * se hace a mitad de semestre. El filtro se aplica sobre la lista ya combinada
 * con los espacios actuales, así que alcanza también a los que todavía no
 * tienen fila; `SIN_ABRIR` y `NO_INCLUIDO` se aceptan para listar los espacios
 * de una campaña que todavía no se abrió y los que quedaron fuera de una ya
 * cerrada.
 */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'REQUIREMENT_READ', { tenantId });
    const id = numericId(params.id, 'Campana ID');

    const campana = await prisma.campanaRequerimientos.findFirst({
      where: { tenantId, id },
      select: { id: true, estado: true },
    });
    if (!campana) throw new ApiError(404, 'NOT_FOUND', 'Campana de requerimientos no encontrada');

    const estadoCrudo = new URL(req.url).searchParams.get('estado');
    const estadosValidos: EstadoRespuestaConsolidada[] = [
      EstadoRespuestaRequerimientos.PENDIENTE,
      EstadoRespuestaRequerimientos.CARGADA,
      ...ESTADOS_SIN_FILA,
    ];
    if (estadoCrudo && !estadosValidos.includes(estadoCrudo as EstadoRespuestaConsolidada)) {
      throw new ApiError(
        400,
        'BAD_REQUEST',
        `estado debe ser ${estadosValidos.join(', ')}`,
      );
    }

    const respuestas = await cargarRespuestasDeCampana(prisma, tenantId, campana);

    return jsonSuccess(estadoCrudo ? respuestas.filter((r) => r.estado === estadoCrudo) : respuestas);
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

/**
 * PUT /api/requerimientos/campanas/[id]/respuestas - Guardar la respuesta de un
 * espacio **con su lista completa de líneas**. Admin y soporte, solo mientras
 * la campaña está ABIERTA.
 *
 * El cuerpo lleva `laboratorioId` o `aulaId` (exactamente uno), la lista
 * `lineas` entera y la `version` que el cliente leyó. Las líneas se reemplazan
 * en bloque en vez de editarse de a una: es como funciona el formulario (una
 * tabla que se guarda), hace al PUT realmente idempotente y evita tres rutas
 * más (`POST/PUT/DELETE` de línea) con su propia concurrencia.
 *
 * `version` compara contra `respuesta.version ?? null`, igual que las
 * plantillas de reporte: `null` significa "cuando abrí el formulario esta
 * respuesta no existía". Si existe y el cliente manda otra versión (o ninguna),
 * es 409 — dos personas cargando la misma sala a la vez no se pisan.
 */
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'REQUIREMENT_RESPONSE_EDIT', { tenantId });
    const campanaId = numericId(params.id, 'Campana ID');
    const body = await req.json().catch(() => ({}));

    return withIdempotency({
      request: req,
      routeId: 'requirementResponse.save',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        const campana = await loadCampana(tx, tenantId, campanaId);
        assertCampanaAbierta(campana);

        const espacio = parseEspacio(body as Record<string, unknown>);
        const estado = body.estado === undefined ? EstadoRespuestaRequerimientos.CARGADA : parseEstadoRespuesta(body.estado);
        const observaciones = parseObservaciones(body.observaciones);
        const lineas = parseLineas(body.lineas);
        const esperada = parseVersionEsperada(body.version);

        await assertEspacioDelTenant(tx, tenantId, espacio);

        const existente = await tx.respuestaRequerimientos.findFirst({
          where: { tenantId, campanaId, ...espacio },
          select: { id: true, version: true, estado: true },
        });
        if (esperada !== (existente?.version ?? null)) {
          throw new ApiError(
            409,
            'REQUIREMENT_RESPONSE_VERSION_CONFLICT',
            'La respuesta cambio desde la lectura',
            { currentVersion: existente?.version ?? null },
          );
        }

        // Quién la cargó se reescribe en cada guardado que la deja CARGADA: el
        // dato que interesa es quién responde por lo que dice ahora, y la
        // historia completa queda en AuditLog. Volver a PENDIENTE borra el
        // sello, porque ya no hay nadie respondiendo por ella.
        const sello = estado === EstadoRespuestaRequerimientos.CARGADA
          ? { cargadaPor: principal.id, cargadaPorNombre: await actorNombre(tx, principal), cargadaEn: new Date() }
          : { cargadaPor: null, cargadaPorNombre: null, cargadaEn: null };

        const respuestaId = existente
          ? (await tx.respuestaRequerimientos.update({
              where: { tenantId_id: { tenantId, id: existente.id }, version: existente.version },
              data: { estado, observaciones, ...sello, version: { increment: 1 } },
              select: { id: true },
            })).id
          : (await tx.respuestaRequerimientos.create({
              // Un espacio creado después de abrir la campaña no tiene fila:
              // se materializa acá, la primera vez que alguien la guarda.
              data: { tenantId, campanaId, ...espacio, estado, observaciones, ...sello },
              select: { id: true },
            })).id;

        // Reemplazo en bloque: borrar y volver a insertar deja la lista
        // exactamente como la mandó el formulario, sin tener que resolver qué
        // línea es "la misma" que una anterior (no tienen identidad propia).
        await tx.lineaRequerimiento.deleteMany({ where: { tenantId, respuestaId } });
        if (lineas.length) {
          await tx.lineaRequerimiento.createMany({
            data: lineas.map((linea) => ({ tenantId, respuestaId, ...linea })),
          });
        }

        const guardada = await tx.respuestaRequerimientos.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: respuestaId } },
          select: respuestaSelect,
        });
        const ref = espacioDeRespuesta(guardada);

        await auditarRequerimiento(tx, {
          tenantId,
          principal,
          accion: existente ? 'ACTUALIZAR' : 'CREAR',
          entidad: 'RespuestaRequerimientos',
          entidadId: respuestaId,
          descripcion: `Requerimientos de ${ref.nombre} (campana ${campana.periodo}): ${lineas.length} lineas, ${estado}`,
          metadata: {
            commandId: context.commandId,
            campanaId,
            espacioTipo: ref.tipo,
            espacioId: ref.id,
            estadoAnterior: existente?.estado ?? null,
            estado,
            lineas: lineas.length,
          },
        });

        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.REQUIREMENT,
          // `respuesta:{id}` para no chocar con `campana:{id}` en la unique
          // (tenantId, aggregateType, aggregateId, aggregateVersion).
          aggregateId: `respuesta:${respuestaId}`,
          aggregateVersion: guardada.version,
          type: DomainEventType.RequirementChanged,
          changeKinds: [existente ? 'updated' : 'created'],
          beforeScopes: existente ? requirementScopes() : [],
          afterScopes: requirementScopes(),
          queryKeys: requirementQueryKeys(tenantId, campanaId),
          payload: { respuesta: guardada },
        }]);

        return successOutcome(guardada, context.meta, existente ? 200 : 201);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

/**
 * El espacio tiene que ser del tenant. Sin esto la FK compuesta
 * (tenantId, laboratorioId) daría un error crudo de Postgres ante un id de otra
 * institución; este `findFirst` lo convierte en el 404 de siempre, que es
 * indistinguible de un espacio inexistente.
 */
async function assertEspacioDelTenant(
  tx: Prisma.TransactionClient,
  tenantId: string,
  espacio: { laboratorioId: number | null; aulaId: number | null },
) {
  if (espacio.laboratorioId !== null) {
    const laboratorio = await tx.laboratorio.findFirst({
      where: { tenantId, id: espacio.laboratorioId },
      select: { id: true },
    });
    if (!laboratorio) throw new ApiError(404, 'NOT_FOUND', 'Laboratorio no encontrado');
    return;
  }
  const aula = await tx.aula.findFirst({
    where: { tenantId, id: espacio.aulaId as number },
    select: { id: true },
  });
  if (!aula) throw new ApiError(404, 'NOT_FOUND', 'Aula no encontrada');
}
