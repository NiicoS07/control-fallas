import {
  EstadoCampanaRequerimientos,
  EstadoRespuestaRequerimientos,
  PrioridadRequerimiento,
  Prisma,
  TipoRequerimiento,
} from '@prisma/client';
import { ApiError } from './rest';
import type { AuthenticatedPrincipal } from '@/lib/auth/session';

const PERIODO_MAX = 20;
const OBSERVACIONES_MAX = 1000;
const LINEA_DESCRIPCION_MAX = 500;
const LINEA_VERSION_MAX = 60;
const LINEA_CANTIDAD_MAX = 9999;
/**
 * Tope de líneas por respuesta. No es una cuota de institución (los
 * requerimientos no consumen ninguna de las cuatro dimensiones de
 * `TenantQuota`: se derivan de los espacios, que ya están medidos por
 * `SPACES`), es el límite que impide que un solo PUT escriba una lista
 * arbitrariamente larga dentro de la transacción Serializable.
 */
export const LINEAS_MAX = 200;

/* ─────────── Parsers ─────────── */

/**
 * El periodo es el texto con que la institución nombra el semestre. No se le
 * impone formato `AAAA-N` a propósito: la propuesta lo da como ejemplo, no como
 * contrato, y hay instituciones que escriben "2027 otoño" o "2027-I". Lo que sí
 * se exige es que no esté vacío y que sea corto, porque es la clave visible de
 * la campaña (y es único por tenant).
 */
export function parsePeriodo(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) throw new ApiError(400, 'BAD_REQUEST', 'periodo es obligatorio');
  if (value.length > PERIODO_MAX) {
    throw new ApiError(400, 'BAD_REQUEST', `periodo no puede pasar de ${PERIODO_MAX} caracteres`);
  }
  return value;
}

export function parseFecha(raw: unknown, label: string): Date {
  if (raw === undefined || raw === null || raw === '') {
    throw new ApiError(400, 'BAD_REQUEST', `${label} es obligatoria`);
  }
  const value = new Date(String(raw));
  if (Number.isNaN(value.getTime())) throw new ApiError(400, 'BAD_REQUEST', `${label} invalida`);
  return value;
}

/**
 * Apertura y fecha límite llegan juntas o no llegan: la invariante es entre las
 * dos, así que validarlas de a una dejaría pasar una edición que invierte el
 * rango. A diferencia de `fechaRealizacion` de una mantención, acá el futuro es
 * lo normal — una campaña se planifica.
 */
export function parseVentana(fechaApertura: unknown, fechaLimite: unknown): { fechaApertura: Date; fechaLimite: Date } {
  const apertura = parseFecha(fechaApertura, 'fechaApertura');
  const limite = parseFecha(fechaLimite, 'fechaLimite');
  if (limite <= apertura) {
    throw new ApiError(400, 'BAD_REQUEST', 'fechaLimite debe ser posterior a fechaApertura');
  }
  return { fechaApertura: apertura, fechaLimite: limite };
}

export function parseObservaciones(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  if (value.length > OBSERVACIONES_MAX) {
    throw new ApiError(400, 'BAD_REQUEST', `observaciones no puede pasar de ${OBSERVACIONES_MAX} caracteres`);
  }
  return value;
}

/**
 * `hasOwnProperty` y no el operador `in`, por lo mismo que `parseClase` en
 * `maintenance-command.ts`: el enum generado es un objeto literal, así que `in`
 * recorre el prototipo y `'constructor'` pasaría el validador para terminar
 * como una función dentro del `where` de Prisma.
 */
function parseEnum<T extends object>(enumObj: T, raw: unknown, mensaje: string): T[keyof T] {
  if (typeof raw === 'string' && Object.prototype.hasOwnProperty.call(enumObj, raw)) {
    return enumObj[raw as keyof T];
  }
  throw new ApiError(400, 'BAD_REQUEST', mensaje);
}

export function parseTipoRequerimiento(raw: unknown): TipoRequerimiento {
  return parseEnum(TipoRequerimiento, raw, 'tipo debe ser SOFTWARE, HARDWARE u OTRO');
}

export function parseEstadoRespuesta(raw: unknown): EstadoRespuestaRequerimientos {
  return parseEnum(EstadoRespuestaRequerimientos, raw, 'estado debe ser PENDIENTE o CARGADA');
}

/**
 * Versión que el cliente leyó. `null` significa "la respuesta todavía no
 * existía cuando abrí el formulario", que es un valor legítimo y distinto de
 * "no me fijé": el comando compara contra `existing?.version ?? null`, así que
 * omitirla sobre una respuesta ya cargada choca, igual que en las plantillas de
 * reporte.
 */
export function parseVersionEsperada(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) throw new ApiError(400, 'BAD_REQUEST', 'version invalida');
  return value;
}

export type LineaInput = {
  tipo: TipoRequerimiento;
  descripcion: string;
  versionPedida: string | null;
  cantidad: number;
  prioridad: PrioridadRequerimiento;
  orden: number;
};

/**
 * Las líneas se guardan como un bloque: el formulario manda la lista completa y
 * el comando reemplaza la anterior. Por eso se valida toda la lista antes de
 * escribir nada — una línea mala no puede dejar media respuesta guardada.
 */
export function parseLineas(raw: unknown): LineaInput[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new ApiError(400, 'BAD_REQUEST', 'lineas debe ser una lista');
  if (raw.length > LINEAS_MAX) {
    throw new ApiError(400, 'BAD_REQUEST', `una respuesta no puede tener mas de ${LINEAS_MAX} lineas`);
  }
  return raw.map((entrada, indice) => {
    const linea = (entrada ?? {}) as Record<string, unknown>;
    const descripcion = typeof linea.descripcion === 'string' ? linea.descripcion.trim() : '';
    if (!descripcion) {
      throw new ApiError(400, 'BAD_REQUEST', `lineas[${indice}]: descripcion es obligatoria`);
    }
    if (descripcion.length > LINEA_DESCRIPCION_MAX) {
      throw new ApiError(
        400,
        'BAD_REQUEST',
        `lineas[${indice}]: descripcion no puede pasar de ${LINEA_DESCRIPCION_MAX} caracteres`,
      );
    }

    const versionCruda = typeof linea.versionPedida === 'string' ? linea.versionPedida.trim() : '';
    if (versionCruda.length > LINEA_VERSION_MAX) {
      throw new ApiError(
        400,
        'BAD_REQUEST',
        `lineas[${indice}]: versionPedida no puede pasar de ${LINEA_VERSION_MAX} caracteres`,
      );
    }

    const cantidad = linea.cantidad === undefined || linea.cantidad === null ? 1 : Number(linea.cantidad);
    if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > LINEA_CANTIDAD_MAX) {
      throw new ApiError(
        400,
        'BAD_REQUEST',
        `lineas[${indice}]: cantidad debe ser un entero entre 1 y ${LINEA_CANTIDAD_MAX}`,
      );
    }

    return {
      tipo: parseTipoRequerimiento(linea.tipo),
      descripcion,
      versionPedida: versionCruda || null,
      cantidad,
      prioridad:
        linea.prioridad === undefined || linea.prioridad === null
          ? PrioridadRequerimiento.MEDIA
          : parseEnum(PrioridadRequerimiento, linea.prioridad, `lineas[${indice}]: prioridad debe ser BAJA, MEDIA o ALTA`),
      // El orden del formulario es el dato: la lectura devuelve las líneas tal
      // como las escribió quien cargó la respuesta.
      orden: indice,
    };
  });
}

/**
 * El espacio de una respuesta: un laboratorio **o** un aula. Exactamente uno,
 * igual que el CHECK de la tabla — con los dos o con ninguno el comando no
 * sabría a qué sala se refiere, y una fila con los dos en NULL se escaparía de
 * las uniques parciales.
 */
export type EspacioInput = { laboratorioId: number; aulaId: null } | { laboratorioId: null; aulaId: number };

export function parseEspacio(body: Record<string, unknown>): EspacioInput {
  const laboratorioId = parseOpcionalId(body.laboratorioId, 'laboratorioId');
  const aulaId = parseOpcionalId(body.aulaId, 'aulaId');
  if ((laboratorioId === null) === (aulaId === null)) {
    throw new ApiError(400, 'BAD_REQUEST', 'indica laboratorioId o aulaId, exactamente uno de los dos');
  }
  return laboratorioId !== null ? { laboratorioId, aulaId: null } : { laboratorioId: null, aulaId: aulaId as number };
}

function parseOpcionalId(raw: unknown, label: string): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new ApiError(400, 'BAD_REQUEST', `${label} invalido`);
  return value;
}

/* ─────────── Lectura ─────────── */

export const campanaSelect = {
  id: true,
  periodo: true,
  estado: true,
  fechaApertura: true,
  fechaLimite: true,
  fechaCierre: true,
  version: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CampanaRequerimientosSelect;

export const lineaSelect = {
  id: true,
  tipo: true,
  descripcion: true,
  versionPedida: true,
  cantidad: true,
  prioridad: true,
  orden: true,
} satisfies Prisma.LineaRequerimientoSelect;

export const respuestaSelect = {
  id: true,
  campanaId: true,
  estado: true,
  cargadaPor: true,
  cargadaPorNombre: true,
  cargadaEn: true,
  observaciones: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  laboratorio: { select: { id: true, nombre: true, numero: true } },
  aula: { select: { id: true, nombre: true, numero: true } },
  lineas: { select: lineaSelect, orderBy: [{ orden: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.RespuestaRequerimientosSelect;

export type RespuestaConLineas = Prisma.RespuestaRequerimientosGetPayload<{ select: typeof respuestaSelect }>;

/**
 * Carga la campaña dentro del tenant. Como todos los `findFirst` del proyecto
 * lleva el `tenantId`, así que una campaña de otra institución es
 * indistinguible de una inexistente: 404.
 */
export async function loadCampana(
  tx: Prisma.TransactionClient,
  tenantId: string,
  id: number,
) {
  const campana = await tx.campanaRequerimientos.findFirst({ where: { tenantId, id }, select: campanaSelect });
  if (!campana) throw new ApiError(404, 'NOT_FOUND', 'Campana de requerimientos no encontrada');
  return campana;
}

/** Una campaña que no está ABIERTA es de solo lectura: nadie carga ni edita respuestas. */
export function assertCampanaAbierta(campana: { estado: EstadoCampanaRequerimientos }) {
  if (campana.estado !== EstadoCampanaRequerimientos.ABIERTA) {
    throw new ApiError(
      409,
      'REQUIREMENT_CAMPAIGN_NOT_OPEN',
      campana.estado === EstadoCampanaRequerimientos.CERRADA
        ? 'La campana esta cerrada: sus respuestas son de solo lectura'
        : 'La campana todavia no esta abierta',
      { estado: campana.estado },
    );
  }
}

export function assertVersionCampana(campana: { version: number }, esperada: number | null) {
  if (esperada !== null && esperada !== campana.version) {
    throw new ApiError(
      409,
      'REQUIREMENT_CAMPAIGN_VERSION_CONFLICT',
      'La campana cambio desde la lectura',
      { currentVersion: campana.version },
    );
  }
}

/* ─────────── Consolidado ─────────── */

export type EspacioRef = {
  tipo: 'LABORATORIO' | 'AULA';
  id: number;
  nombre: string;
  numero: string | null;
};

export function espacioDeRespuesta(respuesta: RespuestaConLineas): EspacioRef {
  if (respuesta.laboratorio) {
    return {
      tipo: 'LABORATORIO',
      id: respuesta.laboratorio.id,
      nombre: respuesta.laboratorio.nombre,
      numero: respuesta.laboratorio.numero,
    };
  }
  if (respuesta.aula) {
    return { tipo: 'AULA', id: respuesta.aula.id, nombre: respuesta.aula.nombre, numero: respuesta.aula.numero };
  }
  // El CHECK de la tabla lo impide; si pasara, es un bug de datos y no un 500
  // silencioso con `undefined` viajando al cliente.
  throw new ApiError(500, 'INTERNAL_ERROR', 'Error interno del servidor');
}

/**
 * Clave de agrupación de dos líneas "iguales". Se normaliza porque el texto lo
 * escriben a mano personas distintas en salas distintas: "Office 2021",
 * "office  2021" y "Office 2021 " son la misma compra. Se le quitan los
 * diacríticos por el mismo motivo ("Instalación" / "Instalacion").
 *
 * El tipo entra en la clave: un "Office" de SOFTWARE y uno de OTRO no se
 * compran igual, así que no se suman.
 */
export function claveAgrupacion(linea: {
  tipo: TipoRequerimiento;
  descripcion: string;
  versionPedida: string | null;
}): string {
  return [linea.tipo, normalizarTexto(linea.descripcion), normalizarTexto(linea.versionPedida ?? '')].join('|');
}

function normalizarTexto(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const ORDEN_PRIORIDAD: Record<PrioridadRequerimiento, number> = {
  [PrioridadRequerimiento.BAJA]: 0,
  [PrioridadRequerimiento.MEDIA]: 1,
  [PrioridadRequerimiento.ALTA]: 2,
};

const ORDEN_TIPO: Record<TipoRequerimiento, number> = {
  [TipoRequerimiento.SOFTWARE]: 0,
  [TipoRequerimiento.HARDWARE]: 1,
  [TipoRequerimiento.OTRO]: 2,
};

export type EspacioDelGrupo = {
  espacio: EspacioRef;
  cantidad: number;
  prioridad: PrioridadRequerimiento;
};

export type GrupoConsolidado = {
  tipo: TipoRequerimiento;
  /** El primer texto visto, sin normalizar: el normalizado es solo la clave. */
  descripcion: string;
  versionPedida: string | null;
  cantidadTotal: number;
  /** Cuántos espacios lo piden, que es la pregunta de la vista consolidada. */
  espacios: number;
  prioridadMaxima: PrioridadRequerimiento;
  detalle: EspacioDelGrupo[];
};

export type RespuestaConsolidada = {
  espacio: EspacioRef;
  respuestaId: number;
  estado: EstadoRespuestaRequerimientos;
  cargadaPor: string | null;
  cargadaPorNombre: string | null;
  cargadaEn: Date | null;
  observaciones: string | null;
  version: number;
  lineas: RespuestaConLineas['lineas'];
};

/**
 * Las dos vistas que pide el ticket, armadas de una sola pasada sobre las
 * respuestas de la campaña: por espacio y agrupada.
 *
 * Es una función pura para que se pueda probar sin base de datos — la
 * agrupación es la parte con reglas (normalización, conteo de espacios,
 * prioridad máxima) y es donde conviene tener casos escritos.
 *
 * Dos líneas iguales **dentro del mismo espacio** suman cantidad pero cuentan
 * ese espacio una sola vez: "cuántos espacios lo piden" es un conteo de salas,
 * no de filas.
 */
export function construirConsolidado(respuestas: RespuestaConLineas[]): {
  porEspacio: RespuestaConsolidada[];
  agrupado: GrupoConsolidado[];
} {
  const porEspacio: RespuestaConsolidada[] = respuestas.map((respuesta) => ({
    espacio: espacioDeRespuesta(respuesta),
    respuestaId: respuesta.id,
    estado: respuesta.estado,
    cargadaPor: respuesta.cargadaPor,
    cargadaPorNombre: respuesta.cargadaPorNombre,
    cargadaEn: respuesta.cargadaEn,
    observaciones: respuesta.observaciones,
    version: respuesta.version,
    lineas: respuesta.lineas,
  }));

  porEspacio.sort(compararEspacios);

  const grupos = new Map<string, GrupoConsolidado>();
  for (const entrada of porEspacio) {
    for (const linea of entrada.lineas) {
      const clave = claveAgrupacion(linea);
      let grupo = grupos.get(clave);
      if (!grupo) {
        grupo = {
          tipo: linea.tipo,
          descripcion: linea.descripcion,
          versionPedida: linea.versionPedida,
          cantidadTotal: 0,
          espacios: 0,
          prioridadMaxima: linea.prioridad,
          detalle: [],
        };
        grupos.set(clave, grupo);
      }
      grupo.cantidadTotal += linea.cantidad;
      if (ORDEN_PRIORIDAD[linea.prioridad] > ORDEN_PRIORIDAD[grupo.prioridadMaxima]) {
        grupo.prioridadMaxima = linea.prioridad;
      }
      const yaDelEspacio = grupo.detalle.find(
        (d) => d.espacio.tipo === entrada.espacio.tipo && d.espacio.id === entrada.espacio.id,
      );
      if (yaDelEspacio) {
        yaDelEspacio.cantidad += linea.cantidad;
        if (ORDEN_PRIORIDAD[linea.prioridad] > ORDEN_PRIORIDAD[yaDelEspacio.prioridad]) {
          yaDelEspacio.prioridad = linea.prioridad;
        }
      } else {
        grupo.detalle.push({ espacio: entrada.espacio, cantidad: linea.cantidad, prioridad: linea.prioridad });
        grupo.espacios += 1;
      }
    }
  }

  // Primero software, después hardware, después lo demás; dentro de cada tipo,
  // lo que piden más salas arriba — es el orden en que se decide una compra.
  const agrupado = [...grupos.values()].sort(
    (a, b) =>
      ORDEN_TIPO[a.tipo] - ORDEN_TIPO[b.tipo] ||
      b.espacios - a.espacios ||
      b.cantidadTotal - a.cantidadTotal ||
      a.descripcion.localeCompare(b.descripcion, 'es'),
  );

  return { porEspacio, agrupado };
}

/** Laboratorios antes que aulas, y dentro de cada grupo por nombre. */
function compararEspacios(a: { espacio: EspacioRef }, b: { espacio: EspacioRef }): number {
  if (a.espacio.tipo !== b.espacio.tipo) return a.espacio.tipo === 'LABORATORIO' ? -1 : 1;
  return a.espacio.nombre.localeCompare(b.espacio.nombre, 'es') || a.espacio.id - b.espacio.id;
}

export function resumenConsolidado(porEspacio: RespuestaConsolidada[]) {
  const lineasPorTipo: Record<TipoRequerimiento, number> = {
    [TipoRequerimiento.SOFTWARE]: 0,
    [TipoRequerimiento.HARDWARE]: 0,
    [TipoRequerimiento.OTRO]: 0,
  };
  let lineas = 0;
  let cargadas = 0;
  for (const entrada of porEspacio) {
    if (entrada.estado === EstadoRespuestaRequerimientos.CARGADA) cargadas += 1;
    for (const linea of entrada.lineas) {
      lineas += 1;
      lineasPorTipo[linea.tipo] += 1;
    }
  }
  return {
    espacios: porEspacio.length,
    cargadas,
    pendientes: porEspacio.length - cargadas,
    lineas,
    lineasPorTipo,
  };
}

/* ─────────── Auditoría ─────────── */

/** Nombre humano de quien ejecuta, igual que `autorNombre` de las mantenciones. */
export async function actorNombre(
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

/**
 * Fila de auditoría con entidad e id. `withIdempotency` ya audita el comando,
 * pero sin la entidad ni su id: sin esto la auditoría no responde quién cerró
 * la campaña 7 ni quién cargó la respuesta del laboratorio 3.
 */
export async function auditarRequerimiento(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string;
    principal: AuthenticatedPrincipal;
    accion: string;
    entidad: 'CampanaRequerimientos' | 'RespuestaRequerimientos';
    entidadId: number;
    descripcion: string;
    metadata: Prisma.InputJsonValue;
  },
) {
  await tx.auditLog.create({
    data: {
      tenantId: input.tenantId,
      accion: input.accion,
      entidad: input.entidad,
      entidadId: String(input.entidadId),
      usuarioId: input.principal.id,
      usuarioNombre: await actorNombre(tx, input.principal),
      usuarioTipo: input.principal.kind === 'USER' ? input.principal.role : 'DESKTOP_CREDENTIAL',
      descripcion: input.descripcion,
      metadata: input.metadata,
    },
  });
}
