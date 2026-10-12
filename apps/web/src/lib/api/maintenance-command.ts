import { ClaseMantencion, Prisma } from '@prisma/client';
import { FECHA_INVALIDA, diaLocal, inicioDeDia, inicioDelDiaSiguiente, primerDiaDelMes } from '@/lib/fechas';
import { ApiError } from './rest';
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
  laboratorio: { select: { id: true, nombre: true, numero: true } },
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

/**
 * El mes chileno de un instante, como `2026-10`. Compuesto desde `lib/fechas`:
 * `diaLocal` ya resuelve la zona, y `primerDiaDelMes` lo lleva al día 1 antes
 * de recortar a `YYYY-MM`. El agrupado por mes del resumen tiene el mismo
 * problema que el rango: con `getFullYear()`/`getMonth()` una mantención de
 * las 22:00 del 31 de octubre chileno cae en noviembre si el proceso corre en
 * UTC.
 */
export function mesChileno(instante: Date): string {
  const dia = diaLocal(instante);
  if (dia === FECHA_INVALIDA) return 'fecha-invalida';
  return primerDiaDelMes(dia).slice(0, 7);
}

/** Filtros compartidos por la lista y por el endpoint de agregados del panel. */
export function registroWhere(
  tenantId: string,
  search: URLSearchParams,
): Prisma.RegistroMantencionWhereInput {
  const rango = parseRango(search);
  const laboratorioId = parseOptionalPositiveInt(search.get('laboratorioId'), 'laboratorioId');
  const equipoId = parseOptionalPositiveInt(search.get('equipoId'), 'equipoId');
  const categoriaId = parseOptionalPositiveInt(search.get('categoriaId'), 'categoriaId');
  const clase = parseOptionalClase(search.get('clase'));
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
