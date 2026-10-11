/**
 * Fechas en hora de Chile.
 *
 * Todo lo que se muestra o se exporta tiene que leerse en la hora de la
 * institución, no en la del proceso: el servidor corre en UTC y un ticket
 * reportado el 10-10 a las 21:30 de Chile salía en los archivos como
 * `11-10-2026, 00:30` — otro día. Acá está la zona, los formatos y la
 * traducción de un día local a los instantes UTC que necesita la consulta.
 *
 * El módulo es puro a propósito — no importa Prisma ni Next — así los tests
 * pueden fijar instantes y comparar la salida, y sirve igual en el servidor y
 * en el navegador.
 */

/**
 * Zona horaria de la institución. `America/Santiago` trae el horario de verano
 * de Chile incluido (vía `Intl`, que usa la base de datos de zonas de ICU), así
 * que el desfase sale bien a los dos lados de los cambios de abril y
 * septiembre.
 *
 * Hoy es una constante porque `Tenant` todavía no tiene un campo de zona. El
 * día que lo tenga (por ejemplo `Tenant.zonaHoraria`), el enganche es este: las
 * funciones de acá ya reciben la zona como último parámetro con este valor por
 * defecto, así que basta con que cada llamador le pase
 * `tenant.zonaHoraria ?? ZONA_HORARIA_CHILE`. Las dos rutas de export ya
 * consultan el `Tenant` para el nombre del archivo, de ahí puede salir.
 */
export const ZONA_HORARIA_CHILE = 'America/Santiago';

/** Partes de una fecha-hora ya leída en una zona. */
type PartesFecha = {
  anio: number;
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
  segundo: number;
};

/**
 * `Intl.DateTimeFormat` es caro de construir y las exportaciones formatean una
 * fecha por celda, así que se arma uno por zona y se reusa.
 */
const formateadores = new Map<string, Intl.DateTimeFormat>();

function formateador(zona: string): Intl.DateTimeFormat {
  const cacheado = formateadores.get(zona);
  if (cacheado) return cacheado;

  // `en-US` con `h23` sólo se usa para leer las partes numéricas; el formato
  // que ve el usuario se arma a mano más abajo, para que no dependa de la
  // versión de ICU ni del idioma del proceso.
  const nuevo = new Intl.DateTimeFormat('en-US', {
    timeZone: zona,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  formateadores.set(zona, nuevo);
  return nuevo;
}

/** Lee un instante como fecha-hora de pared en `zona`. */
export function partesEnZona(instante: Date, zona: string = ZONA_HORARIA_CHILE): PartesFecha {
  const partes: Record<string, string> = {};
  for (const { type, value } of formateador(zona).formatToParts(instante)) {
    if (type !== 'literal') partes[type] = value;
  }
  return {
    anio: Number(partes.year),
    mes: Number(partes.month),
    dia: Number(partes.day),
    // `h23` ya evita el `24`; el módulo queda por si alguna versión de ICU lo
    // devuelve igual para la medianoche.
    hora: Number(partes.hour) % 24,
    minuto: Number(partes.minute),
    segundo: Number(partes.second),
  };
}

function dosDigitos(valor: number): string {
  return String(valor).padStart(2, '0');
}

/**
 * Desfase de la zona en el instante dado, en milisegundos: cuánto hay que
 * sumarle al instante para obtener su hora de pared local.
 */
function desfase(instante: Date, zona: string): number {
  const p = partesEnZona(instante, zona);
  const comoUtc = Date.UTC(
    p.anio,
    p.mes - 1,
    p.dia,
    p.hora,
    p.minuto,
    p.segundo,
    instante.getUTCMilliseconds(),
  );
  return comoUtc - instante.getTime();
}

/**
 * Instante UTC de una hora de pared local.
 *
 * El desfase depende del instante y el instante depende del desfase, así que se
 * prueban los dos candidatos y gana el que de verdad reproduzca la hora pedida.
 * En el adelanto de septiembre no la reproduce ninguno —esa hora local no
 * existe, el reloj salta de las 00:00 a la 01:00— y se usa el primero, que cae
 * justo al terminar el salto: para el comienzo de un día es exactamente el
 * primer instante que pertenece a ese día. En el atraso de abril, donde la hora
 * se repite, el primer candidato es la primera de las dos pasadas.
 */
function instanteDeHoraLocal(
  anio: number,
  mes: number,
  dia: number,
  hora: number,
  minuto: number,
  segundo: number,
  milisegundo: number,
  zona: string,
): Date {
  const comoUtc = Date.UTC(anio, mes - 1, dia, hora, minuto, segundo, milisegundo);
  const primero = comoUtc - desfase(new Date(comoUtc), zona);
  if (desfase(new Date(primero), zona) === comoUtc - primero) return new Date(primero);

  const segundoCandidato = comoUtc - desfase(new Date(primero), zona);
  if (desfase(new Date(segundoCandidato), zona) === comoUtc - segundoCandidato) {
    return new Date(segundoCandidato);
  }
  return new Date(primero);
}

const SOLO_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
/** `2026-10-10T15:30`, `2026-10-10T15:30:45`, `2026-10-10 15:30:45.120`. */
const FECHA_HORA_SIN_ZONA =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;

/**
 * Primer instante de un día local `YYYY-MM-DD`.
 *
 * Fuera del formato `YYYY-MM-DD` devuelve `null`: el llamador decide qué hacer
 * con un parámetro que no es una fecha.
 */
export function inicioDeDia(fecha: string, zona: string = ZONA_HORARIA_CHILE): Date | null {
  const m = SOLO_FECHA.exec(fecha);
  if (!m) return null;
  return instanteDeHoraLocal(Number(m[1]), Number(m[2]), Number(m[3]), 0, 0, 0, 0, zona);
}

/**
 * Primer instante del día local siguiente a `YYYY-MM-DD`. Es el fin
 * **exclusivo** del día: con `gte: inicioDeDia(f)` y `lt: inicioDelDiaSiguiente(f)`
 * el rango es exactamente el día local, sin depender de cuántos milisegundos
 * tiene el último segundo ni de si ese día duró 23, 24 o 25 horas.
 */
export function inicioDelDiaSiguiente(
  fecha: string,
  zona: string = ZONA_HORARIA_CHILE,
): Date | null {
  const m = SOLO_FECHA.exec(fecha);
  if (!m) return null;
  // El `+ 1` en el día lo normaliza `Date.UTC` (fin de mes, años bisiestos).
  const siguiente = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1));
  return instanteDeHoraLocal(
    siguiente.getUTCFullYear(),
    siguiente.getUTCMonth() + 1,
    siguiente.getUTCDate(),
    0,
    0,
    0,
    0,
    zona,
  );
}

/**
 * Interpreta un parámetro de fecha de la query.
 *
 * - `2026-10-10` → el comienzo de ese día local (la variante `finDeDia` la
 *   resuelve `filtroRangoFechas`, que necesita el día siguiente).
 * - `2026-10-10T15:30` (sin zona) → esa hora **local**, que es lo coherente con
 *   que los días sean chilenos.
 * - `2026-10-10T15:30:00Z` o con `-03:00` → el instante tal cual, se respeta.
 *
 * Un valor que no se puede interpretar vuelve como `Invalid Date`, igual que
 * con el `new Date(param)` que había antes.
 */
export function instanteDeParametro(
  valor: string,
  zona: string = ZONA_HORARIA_CHILE,
): Date {
  const soloFecha = SOLO_FECHA.exec(valor);
  if (soloFecha) {
    return instanteDeHoraLocal(
      Number(soloFecha[1]),
      Number(soloFecha[2]),
      Number(soloFecha[3]),
      0,
      0,
      0,
      0,
      zona,
    );
  }

  const sinZona = FECHA_HORA_SIN_ZONA.exec(valor);
  if (sinZona) {
    return instanteDeHoraLocal(
      Number(sinZona[1]),
      Number(sinZona[2]),
      Number(sinZona[3]),
      Number(sinZona[4]),
      Number(sinZona[5]),
      Number(sinZona[6] ?? 0),
      Number((sinZona[7] ?? '').padEnd(3, '0')),
      zona,
    );
  }

  return new Date(valor);
}

/** Filtro de rango listo para el `where` de Prisma. */
export type FiltroRangoFechas = { gte?: Date; lt?: Date; lte?: Date };

/**
 * Traduce los `fechaInicio` / `fechaFin` de una query a un rango de instantes.
 *
 * Una fecha sola se toma como el día local completo: `fechaInicio=fechaFin=2026-10-10`
 * trae exactamente lo del 10 de octubre en hora de Chile. Si el parámetro trae
 * hora, se respeta tal cual — antes un `fechaInicio=2026-10-10T15:00:00Z` se
 * truncaba a la medianoche y ensanchaba el rango en silencio.
 *
 * El fin de un día va como `lt` del día siguiente, no como `lte` de las
 * 23:59:59.999: así no se cuela ni se pierde nada en el milisegundo del borde.
 * Con hora explícita el fin es inclusivo (`lte`), que es lo que significa
 * «hasta las 15:00».
 *
 * Devuelve `null` cuando no vino ninguno de los dos parámetros.
 */
export function filtroRangoFechas(
  fechaInicio: string | null | undefined,
  fechaFin: string | null | undefined,
  zona: string = ZONA_HORARIA_CHILE,
): FiltroRangoFechas | null {
  if (!fechaInicio && !fechaFin) return null;

  const filtro: FiltroRangoFechas = {};
  if (fechaInicio) {
    filtro.gte = instanteDeParametro(fechaInicio, zona);
  }
  if (fechaFin) {
    const diaSiguiente = inicioDelDiaSiguiente(fechaFin, zona);
    if (diaSiguiente) {
      filtro.lt = diaSiguiente;
    } else {
      filtro.lte = instanteDeParametro(fechaFin, zona);
    }
  }
  return filtro;
}

/**
 * `10-10-2026, 21:30:00`.
 *
 * Se arma a mano en vez de delegar en `toLocaleString('es-CL')` por dos
 * razones: el formato no cambia si cambia la versión de ICU, y queda en 24
 * horas en lugar del `9:30:00 p. m.` que devuelve el locale chileno — en una
 * planilla y en un PDF la hora de 24 no se puede leer mal.
 */
export function formatearFechaHora(
  valor: Date | string | number,
  zona: string = ZONA_HORARIA_CHILE,
): string {
  const p = partesEnZona(new Date(valor), zona);
  return `${dosDigitos(p.dia)}-${dosDigitos(p.mes)}-${p.anio}, ${dosDigitos(p.hora)}:${dosDigitos(
    p.minuto,
  )}:${dosDigitos(p.segundo)}`;
}

/** `10-10-2026`. */
export function formatearFecha(
  valor: Date | string | number,
  zona: string = ZONA_HORARIA_CHILE,
): string {
  const p = partesEnZona(new Date(valor), zona);
  return `${dosDigitos(p.dia)}-${dosDigitos(p.mes)}-${p.anio}`;
}

/**
 * `2026-10-10`, para nombres de archivo: ordena bien alfabéticamente y es el
 * día chileno, no el del servidor. A las 21:30 del 10 en Chile el archivo se
 * llamaba `...-2026-10-11` porque `toISOString()` es UTC.
 */
export function fechaParaNombreArchivo(
  valor: Date | string | number = new Date(),
  zona: string = ZONA_HORARIA_CHILE,
): string {
  const p = partesEnZona(new Date(valor), zona);
  return `${p.anio}-${dosDigitos(p.mes)}-${dosDigitos(p.dia)}`;
}
