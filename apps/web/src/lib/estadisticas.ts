/**
 * Series de tiempo del dashboard (RF010): los últimos 6 meses, las últimas 8
 * semanas y los últimos 14 días.
 *
 * Los baldes son días **chilenos**. Se armaban con `setHours` y `getDay`, o sea
 * en la zona del proceso: en un servidor en UTC los días del gráfico eran días
 * UTC, así que un ticket reportado a las 21:30 del 10 en Chile se contaba en la
 * barra del 11. Las etiquetas salían con la misma corrida.
 *
 * El módulo es puro —no importa Prisma ni Next, y el «ahora» entra por
 * parámetro— para que los tests puedan fijar el instante y la zona.
 */

import {
  diaLocal,
  etiquetaDiaMes,
  etiquetaMes,
  inicioDeSemana,
  primerDiaDelMes,
  rangoDeDias,
  sumarDias,
  ZONA_HORARIA_CHILE,
} from '@/lib/fechas';

export const MESES_ATRAS = 6;
export const SEMANAS_ATRAS = 8;
export const DIAS_ATRAS = 14;

/**
 * Lo mínimo que necesita una serie. Laxo a propósito, como en
 * `lib/export/columns.ts`: a la función le llega el resultado de un `findMany`
 * con sus `include`, que trae estos campos y muchos más.
 */
export type TicketSerie = {
  estado?: string | null;
  createdAt?: Date | string | number | null;
};

export type ResumenPorEstado = {
  total: number;
  pendientes: number;
  enRevision: number;
  reparados: number;
  cerrados: number;
  cancelados: number;
};

export function resumenPorEstado(tickets: readonly TicketSerie[]): ResumenPorEstado {
  const cuantos = (estado: string) => tickets.filter((t) => t.estado === estado).length;
  return {
    total: tickets.length,
    pendientes: cuantos('PENDIENTE'),
    enRevision: cuantos('EN_REVISION'),
    reparados: cuantos('REPARADO'),
    cerrados: cuantos('CERRADO'),
    cancelados: cuantos('CANCELADO'),
  };
}

/**
 * Los tickets de un tramo de días locales. El fin es exclusivo, así que dos
 * baldes contiguos no se pisan ni dejan un hueco: ni el milisegundo del borde
 * —el tramo mensual terminaba en `23:59:59` sin milisegundos y perdía lo que
 * cayera en el último segundo— ni las horas que sobran o faltan en los días de
 * los cambios de hora.
 */
function ticketsEntre<T extends TicketSerie>(
  tickets: readonly T[],
  desde: string,
  hastaExclusivo: string,
  zona: string,
): T[] {
  const { inicio, fin } = rangoDeDias(desde, hastaExclusivo, zona);
  return tickets.filter((t) => {
    if (!t.createdAt) return false;
    const fecha = new Date(t.createdAt);
    return fecha >= inicio && fecha < fin;
  });
}

export type SerieMensual = ResumenPorEstado & { mes: string };
export type SerieSemanal = ResumenPorEstado & { semana: string };
export type SerieDiaria = ResumenPorEstado & { dia: string };

/** Los últimos `MESES_ATRAS` meses, del más antiguo al actual. */
export function seriesMensuales(
  tickets: readonly TicketSerie[],
  ahora: Date = new Date(),
  zona: string = ZONA_HORARIA_CHILE,
): SerieMensual[] {
  const hoy = diaLocal(ahora, zona);
  const series: SerieMensual[] = [];
  for (let i = MESES_ATRAS - 1; i >= 0; i--) {
    const primero = primerDiaDelMes(hoy, -i);
    const siguiente = primerDiaDelMes(primero, 1);
    series.push({
      mes: etiquetaMes(primero, zona),
      ...resumenPorEstado(ticketsEntre(tickets, primero, siguiente, zona)),
    });
  }
  return series;
}

/** Las últimas `SEMANAS_ATRAS` semanas, de lunes a domingo. */
export function seriesSemanales(
  tickets: readonly TicketSerie[],
  ahora: Date = new Date(),
  zona: string = ZONA_HORARIA_CHILE,
): SerieSemanal[] {
  const lunesDeEstaSemana = inicioDeSemana(diaLocal(ahora, zona));
  const series: SerieSemanal[] = [];
  for (let i = SEMANAS_ATRAS - 1; i >= 0; i--) {
    const lunes = sumarDias(lunesDeEstaSemana, -i * 7);
    const domingo = sumarDias(lunes, 6);
    series.push({
      semana: `${etiquetaDiaMes(lunes, zona)} - ${etiquetaDiaMes(domingo, zona)}`,
      ...resumenPorEstado(ticketsEntre(tickets, lunes, sumarDias(lunes, 7), zona)),
    });
  }
  return series;
}

/** Los últimos `DIAS_ATRAS` días, hasta hoy inclusive. */
export function seriesDiarias(
  tickets: readonly TicketSerie[],
  ahora: Date = new Date(),
  zona: string = ZONA_HORARIA_CHILE,
): SerieDiaria[] {
  const hoy = diaLocal(ahora, zona);
  const series: SerieDiaria[] = [];
  for (let i = DIAS_ATRAS - 1; i >= 0; i--) {
    const dia = sumarDias(hoy, -i);
    series.push({
      dia: etiquetaDiaMes(dia, zona),
      ...resumenPorEstado(ticketsEntre(tickets, dia, sumarDias(dia, 1), zona)),
    });
  }
  return series;
}
