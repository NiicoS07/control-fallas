import {
  EstadoCampanaRequerimientos,
  EstadoRespuestaRequerimientos,
  PrioridadRequerimiento,
  Prisma,
  TipoRequerimiento,
} from '@prisma/client';
import { ApiError } from './rest';
import type { AuthenticatedPrincipal } from '@/lib/auth/session';

/**
 * Máximos de los campos de texto libre del módulo.
 *
 * Están acá y además como CHECK de longitud en la migración
 * `20261103100000_requerimientos_semestrales`, con los mismos valores: la API
 * es la que devuelve el 400 con el mensaje, la base es el respaldo para
 * cualquier escritura que no pase por ella. Se exportan para que el test de
 * integración pruebe los dos bordes contra la base real leyendo de acá — subir
 * una constante sin tocar el CHECK rompe ese test.
 */
export const LIMITES_TEXTO = {
  periodo: 20,
  observaciones: 1000,
  descripcion: 500,
  versionPedida: 60,
} as const;

const PERIODO_MAX = LIMITES_TEXTO.periodo;
const OBSERVACIONES_MAX = LIMITES_TEXTO.observaciones;
const LINEA_DESCRIPCION_MAX = LIMITES_TEXTO.descripcion;
const LINEA_VERSION_MAX = LIMITES_TEXTO.versionPedida;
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

/**
 * Estado de un espacio dentro de una campaña, tal como lo lee el consolidado.
 * Son los dos valores de `EstadoRespuestaRequerimientos` más dos sintéticos que
 * no existen en la base:
 *
 * - `PENDIENTE` / `CARGADA`: lo que dice la fila, o `PENDIENTE` cuando el
 *   espacio todavía no tiene fila en una campaña ABIERTA.
 * - `SIN_ABRIR`: el espacio no tiene fila y la campaña sigue en BORRADOR. No
 *   hay nada que cargar todavía — el PUT está bloqueado y las filas se
 *   materializan al abrir —, así que no es una carga pendiente y no suma a
 *   `pendientes`.
 * - `NO_INCLUIDO`: el espacio no tiene fila y la campaña ya está CERRADA, o
 *   sea que nunca formó parte de ella (se creó después de abrirla, o después
 *   de cerrarla). No es "a alguien se le olvidó cargarlo": es "esto quedó
 *   fuera de ese semestre", y por eso tampoco suma a `pendientes`.
 *
 * Los dos sintéticos existen por la misma razón: `pendientes` solo debe contar
 * cargas que alguien puede y debe completar ahora. Un espacio sin fila es
 * "pendiente" únicamente mientras la campaña está ABIERTA.
 */
export type EstadoRespuestaConsolidada =
  | EstadoRespuestaRequerimientos
  | 'SIN_ABRIR'
  | 'NO_INCLUIDO';

/** Los tres estados que puede tener un espacio sin fila, uno por estado de campaña. */
export const ESTADOS_SIN_FILA = ['SIN_ABRIR', 'NO_INCLUIDO'] as const;

/**
 * Con qué estado se lee un espacio que no tiene fila en esta campaña. Única
 * fuente de esa regla: la usan `cargarRespuestasDeCampana` (que arma la lista)
 * y el avance de `GET /campanas` (que solo cuenta), así que los dos no pueden
 * divergir.
 */
export function estadoDeEspacioSinFila(
  estadoCampana: EstadoCampanaRequerimientos,
): EstadoRespuestaConsolidada {
  switch (estadoCampana) {
    case EstadoCampanaRequerimientos.BORRADOR:
      return 'SIN_ABRIR';
    case EstadoCampanaRequerimientos.CERRADA:
      return 'NO_INCLUIDO';
    default:
      return EstadoRespuestaRequerimientos.PENDIENTE;
  }
}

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
  /** `null` cuando el espacio todavía no tiene fila (respuesta virtual). */
  respuestaId: number | null;
  estado: EstadoRespuestaConsolidada;
  cargadaPor: string | null;
  cargadaPorNombre: string | null;
  cargadaEn: Date | null;
  observaciones: string | null;
  /**
   * `null` en una respuesta virtual, que es exactamente lo que el PUT espera
   * para crearla: el CAS compara contra `version ?? null`, así que el cliente
   * reenvía este valor tal cual y no necesita saber si la fila existía.
   */
  version: number | null;
  lineas: RespuestaConLineas['lineas'];
};

/** Un espacio del tenant, con el tipo que lo distingue en la respuesta. */
type EspacioDelTenant = { tipo: 'LABORATORIO' | 'AULA'; id: number; nombre: string; numero: string | null };

function claveEspacio(espacio: { tipo: string; id: number }): string {
  return `${espacio.tipo}:${espacio.id}`;
}

/** Laboratorios y aulas que la institución tiene **ahora**, no al abrir la campaña. */
export async function espaciosDelTenant(
  db: Prisma.TransactionClient,
  tenantId: string,
): Promise<EspacioDelTenant[]> {
  const seleccion = { id: true, nombre: true, numero: true } as const;
  const [laboratorios, aulas] = await Promise.all([
    db.laboratorio.findMany({ where: { tenantId }, select: seleccion }),
    db.aula.findMany({ where: { tenantId }, select: seleccion }),
  ]);
  return [
    ...laboratorios.map((lab) => ({ tipo: 'LABORATORIO' as const, ...lab })),
    ...aulas.map((aula) => ({ tipo: 'AULA' as const, ...aula })),
  ];
}

/**
 * Cuántos espacios tiene la institución ahora. Lo usa el avance de la lista de
 * campañas, que necesita el total pero no los nombres.
 */
export async function contarEspacios(db: Prisma.TransactionClient, tenantId: string): Promise<number> {
  const [laboratorios, aulas] = await Promise.all([
    db.laboratorio.count({ where: { tenantId } }),
    db.aula.count({ where: { tenantId } }),
  ]);
  return laboratorios + aulas;
}

/**
 * La respuesta de **cada espacio actual** de la institución en esta campaña.
 *
 * Parte de los espacios, no de las filas: abrir la campaña materializa una fila
 * por espacio, pero un laboratorio o un aula creados después de ese momento no
 * tienen fila, y la regla del módulo es "una respuesta por espacio y campaña".
 * Si la lectura partiera de las filas, esa sala desaparecería del listado, del
 * avance y del consolidado — no saldría ni como pendiente —, que es justo lo
 * que no se puede permitir en la pantalla que sirve para perseguir a quien
 * falta por cargar.
 *
 * Un espacio sin fila se devuelve como respuesta **virtual**: `respuestaId` y
 * `version` en `null`. En una campaña viva cuenta como PENDIENTE y el PUT crea
 * la fila cuando alguien la guarda. En una campaña CERRADA cuenta como
 * `NO_INCLUIDO`: el consolidado histórico es lo que se pidió ese semestre, y un
 * espacio que no existía entonces no puede aparecer como una carga pendiente
 * que nadie va a poder completar (la campaña cerrada no acepta escrituras).
 *
 * No hay rama para una fila cuyo espacio ya no existe: las FK a `Laboratorio` y
 * `Aula` son `RESTRICT`, así que un espacio con respuesta no se puede borrar.
 */
export async function cargarRespuestasDeCampana(
  db: Prisma.TransactionClient,
  tenantId: string,
  campana: { id: number; estado: EstadoCampanaRequerimientos },
): Promise<RespuestaConsolidada[]> {
  const [filas, espacios] = await Promise.all([
    db.respuestaRequerimientos.findMany({
      where: { tenantId, campanaId: campana.id },
      select: respuestaSelect,
    }),
    espaciosDelTenant(db, tenantId),
  ]);

  const porClave = new Map(filas.map((fila) => [claveEspacio(espacioDeRespuesta(fila)), fila] as const));
  const estadoSinFila = estadoDeEspacioSinFila(campana.estado);

  const porEspacio = espacios.map((espacio): RespuestaConsolidada => {
    const fila = porClave.get(claveEspacio(espacio));
    if (!fila) {
      return {
        espacio,
        respuestaId: null,
        estado: estadoSinFila,
        cargadaPor: null,
        cargadaPorNombre: null,
        cargadaEn: null,
        observaciones: null,
        version: null,
        lineas: [],
      };
    }
    return {
      espacio,
      respuestaId: fila.id,
      estado: fila.estado,
      cargadaPor: fila.cargadaPor,
      cargadaPorNombre: fila.cargadaPorNombre,
      cargadaEn: fila.cargadaEn,
      observaciones: fila.observaciones,
      version: fila.version,
      lineas: fila.lineas,
    };
  });

  return ordenarPorEspacio(porEspacio);
}

/**
 * Laboratorios antes que aulas, y dentro de cada grupo por nombre. Separada y
 * exportada para que el orden —que es lo que ve quien recorre el consolidado
 * sala por sala— se pueda probar sin base de datos.
 */
export function ordenarPorEspacio<T extends { espacio: EspacioRef }>(entradas: T[]): T[] {
  return [...entradas].sort(compararEspacios);
}

/**
 * La vista agrupada: las líneas iguales de varios espacios sumadas en una, con
 * cuántos espacios las piden.
 *
 * Es pura para que se pueda probar sin base de datos — la agrupación es la
 * parte con reglas (normalización, conteo de espacios, prioridad máxima) y es
 * donde conviene tener casos escritos.
 *
 * Dos líneas iguales **dentro del mismo espacio** suman cantidad pero cuentan
 * ese espacio una sola vez: "cuántos espacios lo piden" es un conteo de salas,
 * no de filas.
 */
export function agruparLineas(porEspacio: RespuestaConsolidada[]): GrupoConsolidado[] {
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
  return [...grupos.values()].sort(
    (a, b) =>
      ORDEN_TIPO[a.tipo] - ORDEN_TIPO[b.tipo] ||
      b.espacios - a.espacios ||
      b.cantidadTotal - a.cantidadTotal ||
      a.descripcion.localeCompare(b.descripcion, 'es'),
  );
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
  let sinAbrir = 0;
  let noIncluidos = 0;
  for (const entrada of porEspacio) {
    if (entrada.estado === EstadoRespuestaRequerimientos.CARGADA) cargadas += 1;
    if (entrada.estado === 'SIN_ABRIR') sinAbrir += 1;
    if (entrada.estado === 'NO_INCLUIDO') noIncluidos += 1;
    for (const linea of entrada.lineas) {
      lineas += 1;
      lineasPorTipo[linea.tipo] += 1;
    }
  }
  return {
    // `espacios` son los que la institución tiene ahora, y los cuatro conteos
    // suman exactamente eso: un espacio está cargado, pendiente, todavía sin
    // abrir (campaña en BORRADOR) o fuera de la campaña (CERRADA). `pendientes`
    // se deriva del resto justamente para que la suma cierre siempre.
    espacios: porEspacio.length,
    cargadas,
    pendientes: porEspacio.length - cargadas - sinAbrir - noIncluidos,
    sinAbrir,
    noIncluidos,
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
