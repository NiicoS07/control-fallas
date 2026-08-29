import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { EstadoOperativo, EstadoTecnico, PrincipalKind, RolEquipo } from "@prisma/client";
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import {
  AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents,
  equipmentQueryKeys, equipmentScopes,
} from '@/lib/api/realtime-events';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { assertQuotaAvailable } from '@/lib/platform/quotas';
import { generarCodigoQR } from '@/lib/qr';

// Opcional pero útil cuando hay dudas de runtime
export const runtime = "nodejs";

/* ========== GET: listado ========== */
export async function GET(req: NextRequest) {
  const principal = await authenticateRequest(req);
  if (!principal.tenantId) return jsonError(new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada'));
  const { searchParams } = new URL(req.url);
  const estadoOperativoParam = searchParams.get("estadoOperativo") as EstadoOperativo | null;
  const estadoTecnicoParam = searchParams.get("estadoTecnico") as EstadoTecnico | null;
  const incluirBaja = searchParams.get("incluirBaja") === "1";
  const laboratorioIdParam = searchParams.get("laboratorioId");
  const tipoParam = searchParams.get("tipo"); // Filtro por tipo (rol)

  const where: any = {
    tenantId: principal.tenantId,
    ...(principal.kind === 'DESKTOP_CREDENTIAL' ? { credencialDocenteId: principal.id } : {}),
  };

  // Filtro por estado operativo
  if (estadoOperativoParam && Object.values(EstadoOperativo).includes(estadoOperativoParam)) {
    where.estadoOperativo = estadoOperativoParam;
  } else if (!incluirBaja) {
    // Por defecto: excluir DADO_BAJA
    where.estadoOperativo = { not: EstadoOperativo.DADO_BAJA };
  }

  // Filtro por estado técnico
  if (estadoTecnicoParam && Object.values(EstadoTecnico).includes(estadoTecnicoParam)) {
    where.estadoTecnico = estadoTecnicoParam;
  }

  // Filtro por laboratorioId
  if (laboratorioIdParam) {
    where.laboratorioId = Number(laboratorioIdParam);
  }

  // Filtro por tipo (rol)
  if (tipoParam && Object.values(RolEquipo).includes(tipoParam as RolEquipo)) {
    where.rol = tipoParam as RolEquipo;
  }

  const equipos = await prisma.equipo.findMany({
    where,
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
      tipo: { select: { nombre: true, icono: true } },
      marca: { select: { nombre: true } },
      modelo: { select: { nombre: true } },
      laboratorio: {
        select: {
          id: true,
          nombre: true
        }
      },
      aula: {
        select: {
          id: true,
          nombre: true
        }
      },
      credencialDocente: {
        select: {
          id: true,
          username: true,
        },
      },
    },
    orderBy: { id: "desc" },
    take: 500,
  });

  // Mapear los datos para que coincidan con el tipo esperado por el frontend
  const equiposMapeados = equipos.map(equipo => ({
    id: equipo.id,
    nombre: equipo.tipo?.nombre || 'Equipo',
    tipoEquipo: equipo.tipo?.nombre || '',
    laboratorioNombre: equipo.laboratorio?.nombre || '',
    laboratorioId: equipo.laboratorioId?.toString() || '',
    credencialDocenteId: equipo.credencialDocenteId,
    credencialDocente: equipo.credencialDocente,
    codigoQR: equipo.codigoQR,
    qrImpreso: equipo.qrImpreso,
    qrImpresoFecha: equipo.qrImpresoFecha,
    estadoOperativo: equipo.estadoOperativo,
    estadoTecnico: equipo.estadoTecnico,
    motivoBaja: equipo.motivoBaja,
    fechaBaja: equipo.fechaBaja,
    descripcion: equipo.descripcion,
    rol: equipo.rol,
    aulaId: equipo.aulaId,
    tipo: equipo.tipo,
    marca: equipo.marca,
    modelo: equipo.modelo,
    laboratorio: equipo.laboratorio,
    aula: equipo.aula,
  }));

  return NextResponse.json(equiposMapeados);
}


/* ========== POST: crear individual (opcional) ========== */
export async function POST(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', { tenantId });
    const b = await req.json().catch(() => ({}));
    return withIdempotency({
      request: req,
      routeId: 'equipment.create',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body: b,
      // Every semantic validation below lives inside the ledger so a 4xx that
      // reached the handler is stored once and replayed byte-identically.
      execute: async (tx, context) => {
        if ('tenantId' in b || 'tenantSlug' in b) {
          throw new ApiError(400, 'BAD_REQUEST', 'El tenant se deriva de la sesion');
        }
        const tipoId = Number(b?.tipoId) || null;
        if (!tipoId) throw new ApiError(400, 'BAD_REQUEST', 'tipoId es requerido');

        // Por defecto: INACTIVO y OK (recién creado, sin asignar)
        const estadoOperativo: EstadoOperativo =
          Object.values(EstadoOperativo).includes(b?.estadoOperativo as EstadoOperativo)
            ? (b.estadoOperativo as EstadoOperativo)
            : EstadoOperativo.INACTIVO;

        const estadoTecnico: EstadoTecnico =
          Object.values(EstadoTecnico).includes(b?.estadoTecnico as EstadoTecnico)
            ? (b.estadoTecnico as EstadoTecnico)
            : EstadoTecnico.OK;

        let rol: RolEquipo | null = null;
        if (b?.rol && Object.values(RolEquipo).includes(b.rol as RolEquipo)) {
          rol = b.rol as RolEquipo;
        }

        const laboratorioId = b?.laboratorioId ? Number(b.laboratorioId) : null;
        const aulaId = b?.aulaId ? Number(b.aulaId) : null;
        if (laboratorioId && aulaId) {
          throw new ApiError(400, 'BAD_REQUEST', 'laboratorioId y aulaId no pueden coexistir');
        }

        const marcaId = b?.marcaId ? Number(b.marcaId) : null;
        const modeloId = b?.modeloId ? Number(b.modeloId) : null;
        const credencialDocenteId = typeof b?.credencialDocenteId === 'string' ? b.credencialDocenteId : null;

        // Tenant-match of every referenced id (typed FK or not) inside the same
        // Serializable transaction: a foreign id is indistinguishable from a
        // missing one and never reaches a write.
        const [tipo, marca, modelo, laboratorio, aula, credential] = await Promise.all([
          tx.tipoEquipo.findUnique({ where: { tenantId_id: { tenantId, id: tipoId } } }),
          marcaId ? tx.marca.findUnique({ where: { tenantId_id: { tenantId, id: marcaId } } }) : null,
          modeloId ? tx.modelo.findUnique({ where: { tenantId_id: { tenantId, id: modeloId } } }) : null,
          laboratorioId ? tx.laboratorio.findUnique({ where: { tenantId_id: { tenantId, id: laboratorioId } } }) : null,
          aulaId ? tx.aula.findUnique({ where: { tenantId_id: { tenantId, id: aulaId } } }) : null,
          credencialDocenteId ? tx.credencialDocente.findUnique({ where: { tenantId_id: { tenantId, id: credencialDocenteId } } }) : null,
        ]);
        if (!tipo || (marcaId && !marca) || (modeloId && !modelo) || (laboratorioId && !laboratorio) || (aulaId && !aula) || (credencialDocenteId && !credential)) {
          throw new ApiError(404, 'NOT_FOUND', 'Referencia de equipo no encontrada');
        }
        await assertQuotaAvailable(tx, { tenantId, dimension: 'EQUIPMENT', delta: 1 });

        const equipment = await tx.equipo.create({
          data: {
            tenantId,
            tipoId,
            marcaId,
            modeloId,
            estadoOperativo,
            estadoTecnico,
            rol,
            descripcion: b?.descripcion ?? null,
            laboratorioId,
            aulaId,
            credencialDocenteId,
            // Honour the same `generarQR` flag the batch route already
            // implements; without it the frozen acceptance sequence cannot
            // reach `equipment.qrPdf` on the equipment it just created.
            codigoQR: b?.generarQR ? generarCodigoQR() : null,
          },
        });
        await tx.historialEquipo.create({
          data: {
            tenantId,
            equipoId: equipment.id,
            accion: 'CREADO',
            detalle: `Equipo creado - Estado operativo: ${equipment.estadoOperativo}, Estado tecnico: ${equipment.estadoTecnico}`,
            estadoOperativoNuevo: equipment.estadoOperativo,
            estadoTecnicoNuevo: equipment.estadoTecnico,
            laboratorioNuevoId: equipment.laboratorioId,
            aulaNuevoId: equipment.aulaId,
          },
        });

        // `space(equipment)` includes the indirect floor, so the freshly read
        // location rows carry their pisoId into scopes/query keys. Creating an
        // equipment does not emit a Space event: the matrix reserves that for a
        // layout that really changed (move/delete).
        const snapshot = {
          ...equipment,
          laboratorio: laboratorio ? { pisoId: laboratorio.pisoId } : null,
          aula: aula ? { pisoId: aula.pisoId } : null,
        };
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.EQUIPMENT,
          aggregateId: String(equipment.id),
          aggregateVersion: equipment.version,
          type: DomainEventType.EquipmentChanged,
          changeKinds: ['created'],
          beforeScopes: [],
          afterScopes: equipmentScopes(snapshot),
          queryKeys: equipmentQueryKeys(tenantId, snapshot),
          payload: {
            equipoId: equipment.id,
            estadoOperativo: equipment.estadoOperativo,
            estadoTecnico: equipment.estadoTecnico,
            laboratorioId: equipment.laboratorioId,
            aulaId: equipment.aulaId,
            credencialDocenteId: equipment.credencialDocenteId,
          },
        }]);
        return successOutcome(equipment, context.meta, 201);
      },
    });
  } catch (e) {
    return jsonError(toApiError(e));
  }
}
