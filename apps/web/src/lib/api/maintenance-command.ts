import { ClaseMantencion, Prisma } from '@prisma/client';
import { inicioDeDia, inicioDelDiaSiguiente } from '@/lib/fechas';
import { ApiError } from './rest';
import { prisma } from '@/lib/prisma';
import type { AuthenticatedPrincipal } from '@/lib/auth/session';

export const DESCRIPCION_MAX = 1000;
const CATEGORIA_NOMBRE_MAX = 60;
const CATEGORIA_DESCRIPCION_MAX = 200;

export function parseCategoriaNombre(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) throw new ApiError(400, 'BAD_REQUEST', 'Nombre obligatorio');
  if (value.length > CATEGORIA_NOMBRE_MAX) {
    throw new ApiError(400, 'BAD_REQUEST', `El nombre no puede pasar de ${CATEGORIA_NOMBRE_MAX} caracteres`);
  }
  return value;
}

export function parseCategoriaDescripcion(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  if (value.length > CATEGORIA_DESCRIPCION_MAX) {
    throw new ApiError(400, 'BAD_REQUEST', `La descripcion no puede pasar de ${CATEGORIA_DESCRIPCION_MAX} caracteres`);
  }
  return value;
}

/** Lo que la lista y el panel devuelven de cada registro. */
export const registroSelect = {
  id: true,
  clase: true,
  descripcion: true,
  fechaRealizacion: true,
  autorId: true,
  autorNombre: true,
  ticketId: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  categoria: { select: { id: true, nombre: true } },
  laboratorio: { select: { id: true, nombre: true, numero: true, layoutJson: true } },
  equipo: {
    select: {
      id: true,
      codigoQR: true,
      descripcion: true,
      tipo: { select: { id: true, nombre: true } },
      marca: { select: { nombre: true } },
      modelo: { select: { nombre: true } },
    },
  },
} satisfies Prisma.RegistroMantencionSelect;

export function parseClase(raw: unknown): ClaseMantencion {
  // `hasOwnProperty` y no el operador `in`: el enum generado por Prisma es un
  // objeto literal corriente, así que `in` recorre la cadena de prototipos y
  // `'toString'` o `'constructor'` pasarían el validador para terminar como una
  // función en el `where` de Prisma, que revienta como 500 en vez de 400.
  if (typeof raw === 'string' && Object.prototype.hasOwnProperty.call(ClaseMantencion, raw)) {
    return ClaseMantencion[raw as keyof typeof ClaseMantencion];
  }
  throw new ApiError(400, 'BAD_REQUEST', 'clase debe ser MANTENCION, REPARACION o MEJORA');
}

export function parseOptionalClase(raw: unknown): ClaseMantencion | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  return parseClase(raw);
}

export function parseDescripcion(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) throw new ApiError(400, 'BAD_REQUEST', 'descripcion es obligatoria');
  if (value.length > DESCRIPCION_MAX) {
    throw new ApiError(400, 'BAD_REQUEST', `descripcion no puede pasar de ${DESCRIPCION_MAX} caracteres`);
  }
  return value;
}

export function parsePositiveInt(raw: unknown, label: string): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new ApiError(400, 'BAD_REQUEST', `${label} invalido`);
  return value;
}

export function parseOptionalPositiveInt(raw: unknown, label: string): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  return parsePositiveInt(raw, label);
}

/**
 * Fecha en que se hizo el trabajo. Se permite hacia atrás (soporte anota algo
 * que terminó hace un rato) pero no hacia adelante: una mantención futura no
 * es un registro, es una planificación, y eso es otro requisito.
 */
export function parseFechaRealizacion(raw: unknown): Date | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const value = new Date(String(raw));
  if (Number.isNaN(value.getTime())) {
    throw new ApiError(400, 'BAD_REQUEST', 'fechaRealizacion invalida');
  }
  // Un minuto de tolerancia por el desfase de reloj entre el navegador y el servidor.
  if (value.getTime() > Date.now() + 60_000) {
    throw new ApiError(400, 'BAD_REQUEST', 'fechaRealizacion no puede ser a futuro');
  }
  return value;
}

/**
 * Rango de fechas de los filtros, en **días chilenos** y con el fin exclusivo.
 *
 * `fechaInicio=fechaFin=2026-10-11` trae exactamente lo del 11 de octubre en
 * hora de Chile, incluido lo que se registró hace un rato: el fin es el primer
 * instante del día siguiente (`lt`) y no un `lte` a las 23:59:59.999, así que
 * no se pierde nada en el milisegundo del borde ni en un día de 23 o 25 horas.
 */
export function parseRango(search: URLSearchParams): { gte?: Date; lt?: Date } {
  const rango: { gte?: Date; lt?: Date } = {};
  const desde = search.get('fechaInicio');
  const hasta = search.get('fechaFin');
  if (desde) {
    const inicio = inicioDeDia(desde);
    if (!inicio) throw new ApiError(400, 'BAD_REQUEST', 'fechaInicio invalida');
    rango.gte = inicio;
  }
  if (hasta) {
    const finExclusivo = inicioDelDiaSiguiente(hasta);
    if (!finExclusivo) throw new ApiError(400, 'BAD_REQUEST', 'fechaFin invalida');
    rango.lt = finExclusivo;
  }
  // Con el fin exclusivo, un rango de un solo día es válido (`gte < lt`); lo
  // que se rechaza es un inicio posterior al fin, que no puede traer nada.
  if (rango.gte && rango.lt && rango.gte >= rango.lt) {
    throw new ApiError(400, 'BAD_REQUEST', 'fechaInicio no puede ser posterior a fechaFin');
  }
  return rango;
}

type FiltrosRegistro = {
  laboratorioId: number | null;
  equipoId: number | null;
  categoriaId: number | null;
  clase: ClaseMantencion | undefined;
  rango: { gte?: Date; lt?: Date };
};

/** Filtros de la lista y del panel, parseados una sola vez para alimentar el `where` tipado y el SQL crudo del resumen por mes. */
function parseFiltrosRegistro(search: URLSearchParams): FiltrosRegistro {
  return {
    laboratorioId: parseOptionalPositiveInt(search.get('laboratorioId'), 'laboratorioId'),
    equipoId: parseOptionalPositiveInt(search.get('equipoId'), 'equipoId'),
    categoriaId: parseOptionalPositiveInt(search.get('categoriaId'), 'categoriaId'),
    clase: parseOptionalClase(search.get('clase')),
    rango: parseRango(search),
  };
}

/** Filtros compartidos por la lista y por el endpoint de agregados del panel. */
export function registroWhere(
  tenantId: string,
  search: URLSearchParams,
): Prisma.RegistroMantencionWhereInput {
  const { laboratorioId, equipoId, categoriaId, clase, rango } = parseFiltrosRegistro(search);
  return {
    tenantId,
    ...(laboratorioId ? { laboratorioId } : {}),
    ...(equipoId ? { equipoId } : {}),
    ...(categoriaId ? { categoriaId } : {}),
    ...(clase ? { clase } : {}),
    ...(Object.keys(rango).length ? { fechaRealizacion: rango } : {}),
  };
}

/**
 * Conteo mensual del panel (RF042), en SQL: `date_trunc` agrupa por mes
 * chileno dentro de Postgres en vez de traer una fila por registro. Antes de
 * esto, sin rango de fechas el `findMany` que alimentaba el agrupado en
 * memoria traía el historial completo del tenant.
 *
 * Mismos filtros que `registroWhere`, pero armados con `Prisma.sql` y
 * parámetros: nunca se concatena un valor del usuario dentro del SQL.
 */
export async function resumenPorMes(
  tenantId: string,
  search: URLSearchParams,
): Promise<Array<{ clave: string; cantidad: number }>> {
  const { laboratorioId, equipoId, categoriaId, clase, rango } = parseFiltrosRegistro(search);

  const condiciones = [Prisma.sql`"tenantId" = ${tenantId}`];
  if (laboratorioId) condiciones.push(Prisma.sql`"laboratorioId" = ${laboratorioId}`);
  if (equipoId) condiciones.push(Prisma.sql`"equipoId" = ${equipoId}`);
  if (categoriaId) condiciones.push(Prisma.sql`"categoriaId" = ${categoriaId}`);
  if (clase) condiciones.push(Prisma.sql`"clase" = ${clase}::"ClaseMantencion"`);
  if (rango.gte) condiciones.push(Prisma.sql`"fechaRealizacion" >= ${rango.gte}`);
  if (rango.lt) condiciones.push(Prisma.sql`"fechaRealizacion" < ${rango.lt}`);

  // `fechaRealizacion` es `timestamp` sin zona: Postgres guarda los dígitos
  // UTC del instante tal cual. Un solo `AT TIME ZONE 'America/Santiago'`
  // interpretaría esos dígitos como si ya fueran hora chilena y los
  // convertiría mal; hay que anclarlos a UTC primero (`AT TIME ZONE 'UTC'`,
  // que sobre un `timestamp` solo le pega la zona sin mover los dígitos) y
  // ahí sí convertir a Chile.
  const filas = await prisma.$queryRaw<Array<{ clave: string; cantidad: bigint }>>(Prisma.sql`
    SELECT to_char(
             date_trunc('month', "fechaRealizacion" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Santiago'),
             'YYYY-MM'
           ) AS clave,
           COUNT(*) AS cantidad
    FROM "RegistroMantencion"
    WHERE ${Prisma.join(condiciones, ' AND ')}
    GROUP BY 1
    ORDER BY 1 ASC
  `);

  return filas.map((fila) => ({ clave: fila.clave, cantidad: Number(fila.cantidad) }));
}

/**
 * Resuelve y valida las referencias de un registro contra el tenant del
 * principal. Cada `findFirst` lleva el `tenantId`, así que una referencia de
 * otro tenant es indistinguible de una inexistente: 404.
 */
export async function resolveReferencias(
  tx: Prisma.TransactionClient,
  tenantId: string,
  input: { categoriaId: number; laboratorioId: number; equipoId: number | null; ticketId: number | null },
  options: { requireCategoriaActiva: boolean },
) {
  const [categoria, laboratorio] = await Promise.all([
    tx.categoriaMantencion.findFirst({
      where: { tenantId, id: input.categoriaId },
      select: { id: true, nombre: true, activo: true },
    }),
    tx.laboratorio.findFirst({
      where: { tenantId, id: input.laboratorioId },
      select: { id: true, nombre: true },
    }),
  ]);
  if (!categoria) throw new ApiError(404, 'NOT_FOUND', 'Categoria de mantencion no encontrada');
  if (options.requireCategoriaActiva && !categoria.activo) {
    throw new ApiError(409, 'CONFLICT', 'La categoria de mantencion esta desactivada');
  }
  if (!laboratorio) throw new ApiError(404, 'NOT_FOUND', 'Laboratorio no encontrado');

  if (input.equipoId !== null) {
    const equipo = await tx.equipo.findFirst({
      where: { tenantId, id: input.equipoId },
      select: { id: true, laboratorioId: true },
    });
    if (!equipo) throw new ApiError(404, 'NOT_FOUND', 'Equipo no encontrado');
    // El registro es del laboratorio; un equipo de otra sala haría que el
    // panel contara la mantención en el lugar equivocado.
    if (equipo.laboratorioId !== laboratorio.id) {
      throw new ApiError(400, 'BAD_REQUEST', 'El equipo no pertenece al laboratorio indicado');
    }
  }

  if (input.ticketId !== null) {
    // Mismo patrón que categoria/laboratorio/equipo: la FK por sí sola daría
    // un error crudo de Postgres ante un ticket inexistente o de otro
    // tenant; este `findFirst` lo convierte en un 404 limpio antes de llegar
    // al `create`/`update`.
    const ticket = await tx.ticket.findFirst({ where: { tenantId, id: input.ticketId }, select: { id: true } });
    if (!ticket) throw new ApiError(404, 'NOT_FOUND', 'Ticket no encontrado');
  }

  return { categoria, laboratorio };
}

/** Nombre humano del autor; `principalName()` devuelve el email, que no sirve en el panel. */
export async function autorNombre(
  tx: Prisma.TransactionClient,
  principal: AuthenticatedPrincipal,
): Promise<string> {
  if (principal.kind !== 'USER') return principal.username;
  const user = await tx.usuario.findUnique({
    where: { id: principal.id },
    select: { nombre: true, apellido: true, email: true },
  });
  if (!user) return principal.email;
  return [user.nombre, user.apellido].filter(Boolean).join(' ').trim() || user.email;
}
