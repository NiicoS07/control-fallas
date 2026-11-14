import { ESTADOS_TICKET_TERMINALES, esTicketCerrado } from "@/lib/tickets/estados";
import { NextRequest } from 'next/server';
import { Prisma } from '@prisma/client';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { parsePrioridad, parseTipoReporte } from '@/lib/api/ticket-clasificacion';
import { authorize, isAuthorized, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest, type AuthenticatedPrincipal } from '@/lib/auth/session';
import { inicioDeDia, inicioDelDiaSiguiente } from '@/lib/fechas';
import { prisma } from '@/lib/prisma';
import { resolverNombresUsuarios } from '@/lib/usuarios/nombres';
import {
  ESTADOS_TABLERO,
  ESTADOS_TERMINALES,
  ordenarColumna,
  type EstadoTablero,
  type TarjetaTablero,
} from '@/lib/tablero/columnas';
import {
  COLUMNAS_MANTENCION,
  COLUMNAS_MANTENCION_TERMINALES,
  ordenarColumnaMantencion,
  type ColumnaMantencion,
  type EstadoTicketMantencion,
  type TarjetaMantencion,
} from '@/lib/tablero/columnas-mantenciones';

/**
 * GET /api/tickets/tablero — el tablero (RF041), con dos vistas.
 *
 * `?vista=reportes` (default): fallas, solicitudes y los tickets MANTENCION
 * históricos no programados, agrupados por `estado`. Excluye
 * `mantencionProgramada=true`: esos tickets viven en la otra vista.
 *
 * `?vista=mantenciones`: las mantenciones programadas, agrupadas por avance
 * (`lib/tablero/columnas-mantenciones.ts`) y no por `estado` crudo.
 *
 * Existe aparte de `GET /api/tickets` porque ese listado trae cada ticket con
 * sus items, equipos y comentarios completos: para un tablero en pantalla eso
 * es un payload enorme de datos que la tarjeta no dibuja. Acá la respuesta
 * lleva solo lo agregado que la tarjeta necesita, ya agrupado por columna, con
 * el total de cada una (que puede ser mayor a lo que viene, porque las
 * columnas terminales se recortan).
 */

export const dynamic = 'force-dynamic';
export const revalidate = 0;

type Vista = 'reportes' | 'mantenciones';

function parseVista(raw: string | null): Vista {
  if (raw === null || raw === 'reportes') return 'reportes';
  if (raw === 'mantenciones') return 'mantenciones';
  throw new ApiError(400, 'BAD_REQUEST', 'La vista debe ser "reportes" o "mantenciones"');
}

export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    // El tablero es la vista de trabajo de admin y soporte; la credencial
    // docente tiene su propia lista en el escritorio.
    authorize(principal, 'SUPPORT_OR_ADMIN', { tenantId });

    const vista = parseVista(new URL(req.url).searchParams.get('vista'));
    const payload =
      vista === 'mantenciones'
        ? await tableroMantenciones(req, principal, tenantId)
        : await tableroReportes(req, principal, tenantId);

    return jsonSuccess(payload, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

/* ------------------------------ Vista: reportes ------------------------------ */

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
  (estado) => !esTicketCerrado(estado),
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
  asignadoA: true,
  asignadoANombre: true,
  fechaReporte: true,
  fechaCierre: true,
  _count: { select: { itemsEquipo: true } },
} satisfies Prisma.TicketSelect;

type FilaTarjeta = Prisma.TicketGetPayload<{ select: typeof SELECT_TARJETA }>;

async function tableroReportes(req: NextRequest, principal: AuthenticatedPrincipal, tenantId: string) {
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
    // Las mantenciones programadas tienen su propia vista (RF041 opción B):
    // acá solo quedan fallas, solicitudes y los MANTENCION históricos.
    mantencionProgramada: false,
    // «Fallas» también trae los MANTENCION históricos no programados: el tablero
    // separa Fallas de Solicitudes y las mantenciones programadas viven en su vista.
    ...(tipo ? { tipo: tipo === 'FALLA' ? { in: ['FALLA' as const, 'MANTENCION' as const] } : tipo } : {}),
    ...(prioridad ? { prioridad } : {}),
    ...(espacio ?? {}),
    ...(desde || hasta ? { fechaReporte: { ...(desde ? { gte: desde } : {}), ...(hasta ? { lt: hasta } : {}) } } : {}),
    ...(soloMios ? { asignadoA: principal.id } : {}),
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
  const nombresUsuarios = await resolverNombresUsuarios(tenantId, filas.map((fila) => fila.asignadoA));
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
      asignadoANombre: (fila.asignadoA && nombresUsuarios.get(fila.asignadoA)) || fila.asignadoANombre,
      cantidadEquipos: fila._count.itemsEquipo,
      fechaReporte: fila.fechaReporte.toISOString(),
      fechaCierre: fila.fechaCierre?.toISOString() ?? null,
      // La misma regla que decide si `GET /api/tickets/[id]` responde 200
      // para este usuario (tablero-autorizacion): nunca pueden divergir
      // porque las calcula la misma `authorize()`.
      puedeAbrir: isAuthorized(principal, 'TICKET_VIEW', {
        tenantId, asignadoA: fila.asignadoA, estado: fila.estado,
      }),
    };
  };

  const porEstado = new Map<EstadoTablero, TarjetaTablero[]>(
    ESTADOS_TABLERO.map((estado) => [estado, []]),
  );
  for (const fila of filas) porEstado.get(fila.estado)!.push(aTarjeta(fila));

  const totalPorEstado = new Map(totales.map((fila) => [fila.estado, fila._count._all]));

  return {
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
  };
}

/* ------------------------------ Vista: mantenciones programadas ------------------------------ */

/** Mismo criterio que `TOPE_TERMINALES`: historial, no trabajo en curso. */
const TOPE_TERMINALES_MANTENCION = 15;
/** Mismo criterio que `TOPE_ABIERTAS`: tope de seguridad, no se espera alcanzarlo. */
const TOPE_ABIERTAS_MANTENCION = 400;

/**
 * El `where` de cada columna: terminal por `estado`, y para las abiertas,
 * según si algún soporte la tiene tomada (`asignaciones`), no por `estado`
 * crudo — ver `columnaDeMantencion` en `columnas-mantenciones.ts`. Combinado
 * con el resto de los filtros vía `AND` (y no spread): dos filtros sobre la
 * misma relación `asignaciones` (este y, si corresponde, el de "soporte
 * asignado") no pueden convivir en una sola clave de objeto sin que el
 * segundo pise al primero.
 */
const WHERE_COLUMNA_MANTENCION: Record<ColumnaMantencion, Prisma.TicketWhereInput> = {
  SIN_TOMAR: { estado: { notIn: [...ESTADOS_TICKET_TERMINALES] }, asignaciones: { none: {} } },
  EN_CURSO: { estado: { notIn: [...ESTADOS_TICKET_TERMINALES] }, asignaciones: { some: {} } },
  COMPLETAS: { estado: 'CERRADO' },
  CANCELADAS: { estado: 'CANCELADO' },
};

/** Un período en la URL: texto no vacío, hasta el mismo largo que acepta `crearProgramada`. */
function parsePeriodoFiltro(raw: string | null): string | undefined {
  if (!raw) return undefined;
  if (!raw.trim() || raw.length > 80) {
    throw new ApiError(400, 'BAD_REQUEST', 'El período debe tener entre 1 y 80 caracteres');
  }
  return raw;
}

/** El máximo de un `Int` de Postgres/Prisma: más que esto y la consulta falla con un 500, no un 400. */
const INT_MAXIMO = 2147483647;

/** Un id de laboratorio en la URL (sin prefijo: acá nunca hay aula con quien confundirlo). */
function parseLaboratorioFiltro(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const id = Number(raw);
  if (!/^\d+$/.test(raw) || id <= 0 || id > INT_MAXIMO) {
    throw new ApiError(400, 'BAD_REQUEST', 'El laboratorio debe venir como un id numérico válido');
  }
  return id;
}

/** Un id de soporte (`Usuario.id`) en la URL: se valida el formato, no que exista. */
function parseSoporteFiltro(raw: string | null): string | undefined {
  if (!raw) return undefined;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(raw)) {
    throw new ApiError(400, 'BAD_REQUEST', 'El soporte debe venir como un id válido');
  }
  return raw;
}

const SELECT_TARJETA_MANTENCION = {
  id: true,
  titulo: true,
  descripcion: true,
  estado: true,
  periodo: true,
  laboratorioId: true,
  alcanceEspacioCompleto: true,
  categoriaMantencion: { select: { nombre: true } },
  asignaciones: { select: { usuarioId: true, nombre: true } },
  fechaReporte: true,
  fechaCierre: true,
  _count: { select: { itemsEquipo: true } },
} satisfies Prisma.TicketSelect;

type FilaMantencion = Prisma.TicketGetPayload<{ select: typeof SELECT_TARJETA_MANTENCION }>;

async function tableroMantenciones(req: NextRequest, principal: AuthenticatedPrincipal, tenantId: string) {
  const { searchParams } = new URL(req.url);
  const periodo = parsePeriodoFiltro(searchParams.get('periodo'));
  const laboratorioId = parseLaboratorioFiltro(searchParams.get('laboratorio'));
  const soporteId = parseSoporteFiltro(searchParams.get('soporte'));

  const base: Prisma.TicketWhereInput = {
    tenantId,
    mantencionProgramada: true,
    // Igualdad exacta, no `contains`: la UI ofrece un `<select>` con los
    // períodos que existen de verdad (`periodos` más abajo), así que elegir
    // "2027-1" no puede traer también "2027-10" o "x2027-1x".
    ...(periodo ? { periodo: { equals: periodo, mode: 'insensitive' as const } } : {}),
    ...(laboratorioId ? { laboratorioId } : {}),
    ...(soporteId ? { asignaciones: { some: { usuarioId: soporteId } } } : {}),
  };

  const whereDeColumna = (columna: ColumnaMantencion): Prisma.TicketWhereInput => ({
    AND: [base, WHERE_COLUMNA_MANTENCION[columna]],
  });

  // Conteo, lista de períodos y tarjetas de las cuatro columnas: una sola
  // ronda en paralelo. Los conteos son por columna (y no un solo `groupBy`
  // sobre `estado`) porque SIN_TOMAR/EN_CURSO comparten estados abiertos y se
  // distinguen por `asignaciones`, no por una columna escalar agrupable.
  const [totales, periodosFilas, ...porColumna] = await Promise.all([
    Promise.all(COLUMNAS_MANTENCION.map((columna) => prisma.ticket.count({ where: whereDeColumna(columna) }))),
    prisma.ticket.findMany({
      where: { tenantId, mantencionProgramada: true, periodo: { not: null } },
      select: { periodo: true },
      distinct: ['periodo'],
      orderBy: { periodo: 'asc' },
    }),
    ...COLUMNAS_MANTENCION.map((columna) => {
      const terminal = COLUMNAS_MANTENCION_TERMINALES.includes(columna);
      return prisma.ticket.findMany({
        where: whereDeColumna(columna),
        select: SELECT_TARJETA_MANTENCION,
        orderBy: terminal ? [{ fechaCierre: 'desc' }, { id: 'desc' }] : [{ fechaReporte: 'asc' }, { id: 'asc' }],
        take: terminal ? TOPE_TERMINALES_MANTENCION : TOPE_ABIERTAS_MANTENCION,
      });
    }),
  ]);

  const filas = porColumna.flat();
  const nombresUsuarios = await resolverNombresUsuarios(tenantId, filas.flatMap((fila) => fila.asignaciones.map((asignacion) => asignacion.usuarioId)));
  const ids = filas.map((f) => f.id);
  const labIds = [...new Set(filas.map((f) => f.laboratorioId).filter((id): id is number => id !== null))];

  // El progreso se calcula con un agregado (`groupBy` por ticket y resultado),
  // no trayendo cada `itemsEquipo` completo: una sola consulta extra, sin
  // importar cuántas tarjetas haya ni cuántos equipos tenga cada una.
  const [laboratorios, itemsPorResultado] = await Promise.all([
    labIds.length
      ? prisma.laboratorio.findMany({
          where: { tenantId, id: { in: labIds } },
          select: { id: true, nombre: true, numero: true },
        })
      : [],
    ids.length
      ? prisma.ticketEquipoItem.groupBy({
          by: ['ticketId', 'resultado'],
          where: { tenantId, ticketId: { in: ids } },
          _count: { _all: true },
        })
      : [],
  ]);

  const nombresLab = new Map(laboratorios.map((lab) => [lab.id, lab] as const));
  const resultadosPorTicket = new Map<number, Partial<Record<string, number>>>();
  for (const fila of itemsPorResultado) {
    const mapa = resultadosPorTicket.get(fila.ticketId) ?? {};
    mapa[fila.resultado ?? 'PENDIENTE'] = fila._count._all;
    resultadosPorTicket.set(fila.ticketId, mapa);
  }

  const aTarjeta = (fila: FilaMantencion): TarjetaMantencion => {
    const resultados = resultadosPorTicket.get(fila.id) ?? {};
    const listos = resultados.APLICADO ?? 0;
    const omitidos = resultados.OMITIDO ?? 0;
    const conFalla = resultados.CON_FALLA ?? 0;
    const lab = fila.laboratorioId ? nombresLab.get(fila.laboratorioId) : undefined;
    return {
      id: fila.id,
      titulo: fila.titulo,
      descripcion: fila.descripcion,
      estado: fila.estado as EstadoTicketMantencion,
      periodo: fila.periodo,
      categoria: fila.categoriaMantencion?.nombre ?? null,
      laboratorio: lab ? [lab.nombre, lab.numero].filter(Boolean).join(' ') : 'Sin laboratorio',
      laboratorioId: fila.laboratorioId,
      alcanceEspacioCompleto: fila.alcanceEspacioCompleto,
      cantidadEquipos: fila._count.itemsEquipo,
      progreso: { total: fila._count.itemsEquipo, listos, resueltos: listos + omitidos },
      conFalla,
      omitidos,
      asignados: fila.asignaciones.map((asignacion) => ({ ...asignacion, nombre: nombresUsuarios.get(asignacion.usuarioId) || asignacion.nombre })),
      fechaReporte: fila.fechaReporte.toISOString(),
      fechaCierre: fila.fechaCierre?.toISOString() ?? null,
      // Todo ADMIN/SOPORTE_TECNICO ve el detalle de cualquier mantención
      // programada (`authorize`: TICKET_VIEW es isAdmin||isSupport para
      // `mantencionProgramada`), así que esto es siempre `true` acá; se
      // calcula igual, con la misma regla que el detalle, para que nunca
      // puedan divergir si esa regla cambia.
      puedeAbrir: isAuthorized(principal, 'TICKET_VIEW', {
        tenantId, estado: fila.estado, mantencionProgramada: true, asignaciones: fila.asignaciones,
      }),
    };
  };

  const tarjetasPorColumna = new Map<ColumnaMantencion, TarjetaMantencion[]>();
  COLUMNAS_MANTENCION.forEach((columna, i) => {
    tarjetasPorColumna.set(columna, porColumna[i].map(aTarjeta));
  });

  return {
    columnas: COLUMNAS_MANTENCION.map((columna, i) => {
      const tarjetas = ordenarColumnaMantencion(columna, tarjetasPorColumna.get(columna)!);
      const total = totales[i];
      return {
        columna,
        tarjetas,
        /** Todas las que cumplen el filtro, aunque vengan recortadas. */
        total,
        /** `true` si la columna no viene completa, para decirlo en pantalla. */
        recortada: total > tarjetas.length,
      };
    }),
    /** Períodos existentes (sin filtrar por los filtros activos), para el `<select>`. */
    periodos: periodosFilas.map((fila) => fila.periodo).filter((p): p is string => !!p),
  };
}
