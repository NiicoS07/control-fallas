/**
 * Los días de los filtros son días **chilenos**, no días del proceso.
 *
 * `new Date("2026-10-01")` es una fecha-solo ISO y la especificación manda
 * interpretarla en UTC, así que en un servidor en `America/Santiago` ese
 * instante ya es el 30 de septiembre a las 21:00 local. Sumarle un
 * `setHours(0,0,0,0)` lo lleva a la medianoche del 30 y corre todo el rango un
 * día hacia atrás: incluye el día anterior al inicio y pierde el último día
 * pedido, que es justo el día de hoy en el panel.
 *
 * La zona sale de `Intl` (base de datos de zonas de ICU), nunca de `TZ` ni del
 * desfase del proceso, así que el resultado es el mismo con `TZ=UTC` que con
 * `TZ=America/Santiago`, y el horario de verano de abril y septiembre queda
 * incluido.
 *
 * TODO integración: reemplazar por `lib/fechas` (`inicioDeDia` /
 * `inicioDelDiaSiguiente` / `filtroRangoFechas`), que viene en la rama
 * `fix/fechas-hora-chile` y cubre además el formateo y la aritmética de días.
 * Este módulo existe sólo para no duplicar ese helper antes de integrarlo: es
 * un archivo que se borra completo, y `parseRango` pasa a llamar al de allá.
 */

const ZONA_CHILE = 'America/Santiago';
const SOLO_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `Intl.DateTimeFormat` es caro de construir; una consulta pide dos fechas. */
let formateador: Intl.DateTimeFormat | null = null;

function partesEnZona(instante: Date) {
  if (Number.isNaN(instante.getTime())) return null;
  formateador ??= new Intl.DateTimeFormat('en-US', {
    timeZone: ZONA_CHILE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const partes: Record<string, string> = {};
  for (const { type, value } of formateador.formatToParts(instante)) {
    if (type !== 'literal') partes[type] = value;
  }
  return {
    anio: Number(partes.year),
    mes: Number(partes.month),
    dia: Number(partes.day),
    hora: Number(partes.hour) % 24,
    minuto: Number(partes.minute),
    segundo: Number(partes.second),
  };
}

/**
 * Instante UTC de una fecha-hora literal. No se usa `Date.UTC` porque mapea los
 * años 0 a 99 a 1900+n; `setUTCFullYear` toma el año tal cual y normaliza igual
 * los desbordes de mes y de día, que es lo que aprovecha la validación.
 */
function instanteUtc(anio: number, mes: number, dia: number, hora = 0, minuto = 0, segundo = 0): number {
  const d = new Date(0);
  d.setUTCFullYear(anio, mes - 1, dia);
  d.setUTCHours(hora, minuto, segundo, 0);
  return d.getTime();
}

/** Cuánto hay que sumarle al instante para obtener su hora de pared chilena. */
function desfase(instante: Date): number {
  const p = partesEnZona(instante);
  if (!p) return NaN;
  return instanteUtc(p.anio, p.mes, p.dia, p.hora, p.minuto, p.segundo) - instante.getTime();
}

function comoDia(utc: number): string {
  const d = new Date(utc);
  return [
    String(d.getUTCFullYear()).padStart(4, '0'),
    String(d.getUTCMonth() + 1).padStart(2, '0'),
    String(d.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

/**
 * Primer instante de la medianoche chilena de un día.
 *
 * El desfase depende del instante y el instante depende del desfase, así que se
 * prueban los dos candidatos y gana el que reproduzca la medianoche pedida. En
 * el adelanto de septiembre no la reproduce ninguno —el reloj salta de las
 * 00:00 a la 01:00 y esa medianoche no existe— y se usa el primero, que cae
 * justo al terminar el salto: el primer instante que de verdad pertenece al día.
 */
function medianocheChilena(anio: number, mes: number, dia: number): Date {
  const comoSiFueraUtc = instanteUtc(anio, mes, dia);
  const primero = comoSiFueraUtc - desfase(new Date(comoSiFueraUtc));
  if (desfase(new Date(primero)) === comoSiFueraUtc - primero) return new Date(primero);
  const segundo = comoSiFueraUtc - desfase(new Date(primero));
  return desfase(new Date(segundo)) === comoSiFueraUtc - segundo ? new Date(segundo) : new Date(primero);
}

/**
 * Las partes de un `YYYY-MM-DD`, o `null` si el día no existe. La validación de
 * los desbordes importa: `instanteUtc` normaliza sin chistar, así que
 * `2026-13-45` sería el 15 de febrero de 2027 y el filtro saldría con 200 en vez
 * de avisar. Se exige que el día vuelva a leerse igual.
 */
function partesDeDia(dia: string): [number, number, number] | null {
  const m = SOLO_FECHA.exec(dia);
  if (!m) return null;
  const partes: [number, number, number] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return comoDia(instanteUtc(...partes)) === dia ? partes : null;
}

/**
 * El mes chileno de un instante, como `2026-10`.
 *
 * El agrupado por mes del panel tiene el mismo problema que el rango: con
 * `getFullYear()`/`getMonth()` una mantención de las 22:00 del 31 de octubre
 * chileno cae en noviembre si el proceso corre en UTC.
 */
export function mesChileno(instante: Date): string {
  const p = partesEnZona(instante);
  if (!p) return 'fecha-invalida';
  return `${String(p.anio).padStart(4, '0')}-${String(p.mes).padStart(2, '0')}`;
}

/** Primer instante del día chileno `YYYY-MM-DD`, o `null` si no es un día válido. */
export function inicioDeDiaChile(dia: string): Date | null {
  const partes = partesDeDia(dia);
  return partes ? medianocheChilena(...partes) : null;
}

/**
 * Primer instante del día chileno **siguiente**: el fin exclusivo del día.
 *
 * Con `gte: inicioDeDiaChile(f)` y `lt: inicioDelDiaSiguienteChile(f)` el rango
 * es exactamente el día local, sin depender de cuántos milisegundos tiene el
 * último segundo ni de si ese día duró 23, 24 o 25 horas — que es la razón de
 * que el fin sea exclusivo y no un `lte` a las 23:59:59.999.
 */
export function inicioDelDiaSiguienteChile(dia: string): Date | null {
  const partes = partesDeDia(dia);
  if (!partes) return null;
  // Se suma en días del calendario (no 24 h en milisegundos) para que los fines
  // de mes, los bisiestos y los días de 23 o 25 horas los normalice el calendario.
  const siguiente = partesDeDia(comoDia(instanteUtc(partes[0], partes[1], partes[2] + 1)));
  return siguiente ? medianocheChilena(...siguiente) : null;
}
