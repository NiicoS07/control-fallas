import { NextRequest } from 'next/server';
import { Prisma } from '@prisma/client';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { parsePrioridad, parseTipoReporte } from '@/lib/api/ticket-clasificacion';
import { authorize, isAuthorized, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { inicioDeDia, inicioDelDiaSiguiente } from '@/lib/fechas';
import { prisma } from '@/lib/prisma';
import {
  ESTADOS_TABLERO,
  ESTADOS_TERMINALES,
  ordenarColumna,
  type EstadoTablero,
  type TarjetaTablero,
} from '@/lib/tablero/columnas';

/**
 * GET /api/tickets/tablero — una vista del tablero de reportes (RF041).
 *
 * Existe aparte de `GET /api/tickets` porque ese listado trae cada ticket con
 * sus items, equipos y comentarios completos: para cinco columnas en pantalla
 * eso es un payload enorme de datos que la tarjeta no dibuja. Acá la respuesta
 * lleva solo lo agregado que la tarjeta necesita, ya agrupado por columna, con
 * el total de cada una (que puede ser mayor a lo que viene, porque las columnas
 * terminales se recortan).
 */

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/** Cuántos cerrados y cancelados se mandan: son historial, no trabajo en curso. */
const TOPE_TERMINALES = 15;

/**
 * Tope de seguridad de cada columna abierta. No se espera llegar nunca (serían
 * 400 tickets en un mismo estado), pero deja la respuesta acotada en lugar de
 * crecer sin límite. Cuando se alcanza, el orden del que se recorta lo pone la
 * base de datos (prioridad y después antigüedad), para que lo que quede afuera
 * sea lo menos urgente y no lo que casualmente llegó último.
 *
 * El tope es **por estado**, una consulta por columna, y no uno global sobre
 * las tres: con un solo `take` sobre `estado: { in: ... }` una columna cargada
 * se come la cuota y deja a las otras sin ninguna tarjeta, con su total
 * diciendo que sí hay. Una columna vacía que miente es peor que una respuesta
 * grande.
 */
const TOPE_ABIERTAS = 400;

const ESTADOS_ABIERTOS = ESTADOS_TABLERO.filter(
  (estado) => !ESTADOS_TERMINALES.includes(estado),
);

/** `lab:12` / `aula:3`, la misma clave que usa el filtro en la URL. */
function parseEspacio(raw: string | null): { laboratorioId: number } | { aulaId: number } | undefined {
  if (!raw) return undefined;
  const [clase, valor] = raw.split(':');
  const id = Number(valor);
  if ((clase !== 'lab' && clase !== 'aula') || !Number.isInteger(id) || id <= 0) {
    throw new ApiError(400, 'BAD_REQUEST', 'El espacio debe venir como lab:<id> o aula:<id>');
  }
  return clase === 'lab' ? { laboratorioId: id } : { aulaId: id };
}

/**
 * Una fecha `YYYY-MM-DD` del filtro, en **día chileno** (`lib/fechas`): quien
 * filtra "del 1 al 5 de octubre" piensa en sus días, no en días del proceso.
 * El `fin` toma el primer instante del día chileno **siguiente** (fin
 * exclusivo), así `hasta` queda inclusivo sin depender de si ese día duró 23,
 * 24 o 25 horas.
 */
function parseFecha(raw: string | null, borde: 'inicio' | 'fin', label: string): Date | undefined {
  if (!raw) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new ApiError(400, 'BAD_REQUEST', `La fecha ${label} debe venir como YYYY-MM-DD`);
  }
  const instante = borde === 'inicio' ? inicioDeDia(raw) : inicioDelDiaSiguiente(raw);
  if (!instante) {
    throw new ApiError(400, 'BAD_REQUEST', `La fecha ${label} no existe`);
  }
  return instante;
}

const SELECT_TARJETA = {
  id: true,
  titulo: true,
  estado: true,
  tipo: true,
  prioridad: true,
  laboratorioId: true,
  aulaId: true,
  mantencionProgramada: true,
  asignaciones: { select: { usuarioId: true, nombre: true } },
  asignadoA: true,
  asignadoANombre: true,
  fechaReporte: true,
  fechaCierre: true,
  _count: { select: { itemsEquipo: true } },
} satisfies Prisma.TicketSelect;

type FilaTarjeta = Prisma.TicketGetPayload<{ select: typeof SELECT_TARJETA }>;

export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    // El tablero es la vista de trabajo de admin y soporte; la credencial
    // docente tiene su propia lista en el escritorio.
    authorize(principal, 'SUPPORT_OR_ADMIN', { tenantId });

    const { searchParams } = new URL(req.url);
    const tipo = parseTipoReporte(searchParams.get('tipo'));
    const prioridad = parsePrioridad(searchParams.get('prioridad'));
    const espacio = parseEspacio(searchParams.get('espacio'));
    const desde = parseFecha(searchParams.get('desde'), 'inicio', 'desde');
    const hasta = parseFecha(searchParams.get('hasta'), 'fin', 'hasta');
    if (desde && hasta && desde >= hasta) {
      throw new ApiError(400, 'BAD_REQUEST', 'La fecha desde no puede ser posterior a hasta');
    }
    // "Solo míos" se resuelve con el principal autenticado y nunca con un id
    // que venga en la URL: así nadie puede mirar la bandeja de otra persona
    // cambiando el query string.
    const soloMios = searchParams.get('soloMios') === '1';

    const where: Prisma.TicketWhereInput = {
      tenantId,
      ...(tipo ? { tipo } : {}),
      ...(prioridad ? { prioridad } : {}),
      ...(espacio ?? {}),
      ...(desde || hasta ? { fechaReporte: { ...(desde ? { gte: desde } : {}), ...(hasta ? { lt: hasta } : {}) } } : {}),
      ...(soloMios ? { OR: [{ asignadoA: principal.id }, { mantencionProgramada: true, asignaciones: { some: { usuarioId: principal.id } } }] } : {}),
    };

    // Una consulta por columna, para que el tope de cada una sea suyo. El orden
    // es el mismo criterio que aplica después `ordenarColumna`, así el recorte
    // deja afuera lo que esa columna considera menos importante.
    const [totales, ...porColumna] = await Promise.all([
      prisma.ticket.groupBy({ by: ['estado'], where, _count: { _all: true } }),
      ...ESTADOS_ABIERTOS.map((estado) =>
        prisma.ticket.findMany({
          where: { ...where, estado },
          select: SELECT_TARJETA,
          orderBy: [{ prioridad: 'desc' }, { fechaReporte: 'asc' }, { id: 'asc' }],
          take: TOPE_ABIERTAS,
        }),
      ),
      ...ESTADOS_TERMINALES.map((estado) =>
        prisma.ticket.findMany({
          where: { ...where, estado },
          select: SELECT_TARJETA,
          orderBy: [{ fechaCierre: 'desc' }, { id: 'desc' }],
          take: TOPE_TERMINALES,
        }),
      ),
    ]);

    const filas = porColumna.flat();
    const labIds = [...new Set(filas.map((f) => f.laboratorioId).filter((id): id is number => id !== null))];
    const aulaIds = [...new Set(filas.map((f) => f.aulaId).filter((id): id is number => id !== null))];
    const [laboratorios, aulas] = await Promise.all([
      labIds.length
        ? prisma.laboratorio.findMany({
            where: { tenantId, id: { in: labIds } },
            select: { id: true, nombre: true, numero: true },
          })
        : [],
      aulaIds.length
        ? prisma.aula.findMany({
            where: { tenantId, id: { in: aulaIds } },
            select: { id: true, nombre: true, numero: true },
          })
        : [],
    ]);
    const nombres = new Map<string, { nombre: string; numero: string | null }>([
      ...laboratorios.map((lab) => [`lab:${lab.id}`, lab] as const),
      ...aulas.map((aula) => [`aula:${aula.id}`, aula] as const),
    ]);

    const aTarjeta = (fila: FilaTarjeta): TarjetaTablero => {
      const espacioClave = fila.laboratorioId
        ? `lab:${fila.laboratorioId}`
        : fila.aulaId
          ? `aula:${fila.aulaId}`
          : null;
      const lugar = espacioClave ? nombres.get(espacioClave) : undefined;
      return {
        id: fila.id,
        titulo: fila.titulo,
        estado: fila.estado,
        tipo: fila.tipo,
        prioridad: fila.prioridad,
        ubicacion: lugar ? [lugar.nombre, lugar.numero].filter(Boolean).join(' ') : 'Sin ubicación',
        espacio: espacioClave,
        asignadoA: fila.asignadoA,
        asignadoANombre: fila.mantencionProgramada ? fila.asignaciones.map(a => a.nombre).join(', ') || null : fila.asignadoANombre,
        cantidadEquipos: fila._count.itemsEquipo,
        fechaReporte: fila.fechaReporte.toISOString(),
        fechaCierre: fila.fechaCierre?.toISOString() ?? null,
        // La misma regla que decide si `GET /api/tickets/[id]` responde 200
        // para este usuario (tablero-autorizacion): nunca pueden divergir
        // porque las calcula la misma `authorize()`.
        puedeAbrir: isAuthorized(principal, 'TICKET_VIEW', {
          tenantId, asignadoA: fila.asignadoA, estado: fila.estado, mantencionProgramada: fila.mantencionProgramada, asignaciones: fila.asignaciones,
        }),
      };
    };

    const porEstado = new Map<EstadoTablero, TarjetaTablero[]>(
      ESTADOS_TABLERO.map((estado) => [estado, []]),
    );
    for (const fila of filas) porEstado.get(fila.estado)!.push(aTarjeta(fila));

    const totalPorEstado = new Map(totales.map((fila) => [fila.estado, fila._count._all]));

    return jsonSuccess(
      {
        columnas: ESTADOS_TABLERO.map((estado) => {
          const tarjetas = ordenarColumna(estado, porEstado.get(estado)!);
          const total = totalPorEstado.get(estado) ?? 0;
          return {
            estado,
            tarjetas,
            /** Todos los que cumplen el filtro, aunque vengan recortados. */
            total,
            /** `true` si la columna no viene completa, para decirlo en pantalla. */
            recortada: total > tarjetas.length,
          };
        }),
      },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
