import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DIAS_ATRAS,
  MESES_ATRAS,
  SEMANAS_ATRAS,
  resumenPorEstado,
  seriesDiarias,
  seriesMensuales,
  seriesSemanales,
  type TicketSerie,
} from '../src/lib/estadisticas';

/**
 * Las pruebas valen sobre todo corriendo con `TZ=UTC` —así corre el servidor—,
 * y no dependen de la zona del proceso: el «ahora» entra por parámetro y los
 * tickets se fijan como instantes absolutos.
 */

function ticket(createdAt: string, estado = 'PENDIENTE'): TicketSerie {
  return { estado, createdAt: new Date(createdAt) };
}

/** El balde cuya etiqueta se busca, con su total. */
function totalDe(series: Array<{ total: number }>, indice: number): number {
  return series[indice].total;
}

test('un ticket de las 21:30 del 10 cae en la barra del 10, no en la del 11', () => {
  // 2026-10-10 21:30 en Chile es 2026-10-11 00:30 UTC. Con los baldes en la
  // zona del proceso, en UTC este ticket se contaba en el día 11.
  const tickets = [ticket('2026-10-11T00:30:00Z')];
  // El «ahora» es el 11 a las 12:00 de Chile, así que la serie llega hasta el 11.
  const series = seriesDiarias(tickets, new Date('2026-10-11T15:00:00Z'));

  assert.equal(series.length, DIAS_ATRAS);
  const ultimo = series[DIAS_ATRAS - 1];
  const anteultimo = series[DIAS_ATRAS - 2];
  assert.equal(ultimo.dia, '11/10');
  assert.equal(anteultimo.dia, '10/10');
  assert.equal(anteultimo.total, 1, 'el ticket va en la barra del 10');
  assert.equal(ultimo.total, 0, 'y no en la del 11');
  assert.equal(anteultimo.pendientes, 1);
});

test('la medianoche chilena abre el día, y el instante anterior cierra el de ayer', () => {
  // 2026-10-10 00:00 en Chile = 03:00 UTC; un milisegundo antes todavía es el 9.
  const series = seriesDiarias(
    [ticket('2026-10-10T03:00:00.000Z'), ticket('2026-10-10T02:59:59.999Z')],
    new Date('2026-10-10T15:00:00Z'),
  );
  const hoy = series[DIAS_ATRAS - 1];
  const ayer = series[DIAS_ATRAS - 2];
  assert.equal(hoy.dia, '10/10');
  assert.equal(ayer.dia, '9/10');
  assert.equal(hoy.total, 1);
  assert.equal(ayer.total, 1);
});

test('los 14 días son contiguos y no se pisan: cada ticket se cuenta una sola vez', () => {
  // Uno por hora durante tres días completos de Chile, incluidos los bordes.
  const tickets: TicketSerie[] = [];
  for (let h = 0; h < 72; h++) {
    tickets.push(ticket(new Date(Date.parse('2026-10-08T03:00:00Z') + h * 3600_000).toISOString()));
  }
  const series = seriesDiarias(tickets, new Date('2026-10-11T15:00:00Z'));
  const sumados = series.reduce((acc, s) => acc + s.total, 0);
  assert.equal(sumados, 72, 'ninguno se pierde ni se cuenta dos veces');
  // Los tres días llenos son el 8, el 9 y el 10, con 24 cada uno.
  assert.deepEqual(
    series.map((s) => [s.dia, s.total]).slice(-4),
    [
      ['8/10', 24],
      ['9/10', 24],
      ['10/10', 24],
      ['11/10', 0],
    ],
  );
});

test('el cambio de hora de abril: el día de 25 horas cuenta las dos pasadas por las 23:30', () => {
  // El horario de verano termina el 2026-04-04 a las 24:00: el reloj vuelve a
  // las 23:00, así que el sábado 4 tiene dos veces la hora 23 y dura 25 horas.
  const tickets = [
    ticket('2026-04-05T02:30:00Z'), // 04-04 23:30 en UTC-3 (primera pasada)
    ticket('2026-04-05T03:30:00Z'), // 04-04 23:30 en UTC-4 (segunda pasada)
    ticket('2026-04-05T04:00:00Z'), // 05-04 00:00, ya es domingo
  ];
  const series = seriesDiarias(tickets, new Date('2026-04-05T15:00:00Z'));
  const domingo = series[DIAS_ATRAS - 1];
  const sabado = series[DIAS_ATRAS - 2];
  assert.equal(sabado.dia, '4/4');
  assert.equal(domingo.dia, '5/4');
  assert.equal(sabado.total, 2, 'las dos pasadas por las 23:30 son del sábado');
  assert.equal(domingo.total, 1);
});

test('el cambio de hora de septiembre: el día de 23 horas empieza a la 01:00', () => {
  // El horario de verano arranca el 2026-09-05 a las 24:00: el reloj salta a la
  // 01:00 del domingo 6, así que la medianoche del 6 no existe.
  const tickets = [
    ticket('2026-09-06T03:59:59.999Z'), // 05-09 23:59:59 en UTC-4: sábado
    ticket('2026-09-06T04:00:00Z'), // 06-09 01:00 en UTC-3: el primer instante del domingo
  ];
  const series = seriesDiarias(tickets, new Date('2026-09-06T15:00:00Z'));
  const domingo = series[DIAS_ATRAS - 1];
  const sabado = series[DIAS_ATRAS - 2];
  assert.equal(sabado.dia, '5/9');
  assert.equal(domingo.dia, '6/9');
  assert.equal(sabado.total, 1);
  assert.equal(domingo.total, 1, 'el salto no deja ningún instante afuera');
});

test('las semanas van de lunes a domingo, en hora de Chile', () => {
  // El 2026-10-11 es domingo; su semana empieza el lunes 5.
  const tickets = [
    ticket('2026-10-05T03:00:00Z'), // lunes 5, 00:00 de Chile
    ticket('2026-10-12T02:59:59.999Z'), // domingo 11, 23:59:59 de Chile
    ticket('2026-10-12T03:00:00Z'), // lunes 12, 00:00: ya es la semana siguiente
  ];
  const series = seriesSemanales(tickets, new Date('2026-10-11T15:00:00Z'));

  assert.equal(series.length, SEMANAS_ATRAS);
  const actual = series[SEMANAS_ATRAS - 1];
  assert.equal(actual.semana, '5/10 - 11/10');
  assert.equal(actual.total, 2, 'el lunes a las 00:00 y el domingo a las 23:59 son de la semana');
  // Las etiquetas salen corridas de siete en siete, de la más vieja a la actual.
  assert.equal(series[0].semana, '17/8 - 23/8');
  // Y el ticket del lunes siguiente no está en ninguno de los ocho baldes.
  assert.equal(series.reduce((acc, s) => acc + s.total, 0), 2);
});

test('un lunes a las 21:30 de Chile es de su propia semana, no de la anterior', () => {
  // Lunes 2026-10-05 21:30 de Chile = martes 6 a las 00:30 UTC. Con la semana
  // en UTC el lunes arrancaba a las 21:00 del domingo, así que un ticket del
  // domingo a las 22:00 se contaba en la semana siguiente.
  const tickets = [
    ticket('2026-10-06T00:30:00Z'), // lunes 5, 21:30 de Chile
    ticket('2026-10-05T01:00:00Z'), // domingo 4, 22:00 de Chile: semana anterior
  ];
  const series = seriesSemanales(tickets, new Date('2026-10-11T15:00:00Z'));
  assert.equal(series[SEMANAS_ATRAS - 1].semana, '5/10 - 11/10');
  assert.equal(totalDe(series, SEMANAS_ATRAS - 1), 1);
  assert.equal(series[SEMANAS_ATRAS - 2].semana, '28/9 - 4/10');
  assert.equal(totalDe(series, SEMANAS_ATRAS - 2), 1);
});

test('los meses van del día 1 al último día, en hora de Chile', () => {
  const tickets = [
    ticket('2026-10-01T03:00:00Z'), // 01-10 00:00 de Chile
    ticket('2026-11-01T02:59:59.999Z'), // 31-10 23:59:59.999 de Chile
    ticket('2026-11-01T03:00:00Z'), // 01-11 00:00: ya es noviembre
    ticket('2026-10-01T02:59:59.999Z'), // 30-09 23:59:59.999: todavía es septiembre
  ];
  const series = seriesMensuales(tickets, new Date('2026-10-11T15:00:00Z'));

  assert.equal(series.length, MESES_ATRAS);
  const octubre = series[MESES_ATRAS - 1];
  const septiembre = series[MESES_ATRAS - 2];
  assert.equal(octubre.mes, 'oct 2026');
  assert.equal(septiembre.mes, 'sept 2026');
  assert.equal(octubre.total, 2);
  assert.equal(septiembre.total, 1);
  // El de noviembre no entra en ningún balde: la serie termina en el mes actual.
  assert.equal(series.reduce((acc, s) => acc + s.total, 0), 3);
  // Seis meses corridos, de mayo a octubre.
  assert.deepEqual(
    series.map((s) => s.mes),
    ['may 2026', 'jun 2026', 'jul 2026', 'ago 2026', 'sept 2026', 'oct 2026'],
  );
});

test('el último segundo del mes ya no se pierde', () => {
  // El tramo mensual terminaba en `23:59:59` sin milisegundos, así que lo que
  // caía en ese último segundo quedaba afuera de los dos meses.
  const series = seriesMensuales(
    [ticket('2026-11-01T02:59:59.500Z')], // 31-10 23:59:59.500 de Chile
    new Date('2026-10-11T15:00:00Z'),
  );
  assert.equal(series[MESES_ATRAS - 1].mes, 'oct 2026');
  assert.equal(series[MESES_ATRAS - 1].total, 1);
});

test('el cruce de año corre los meses y las semanas hacia atrás sin saltos', () => {
  const meses = seriesMensuales([], new Date('2027-01-15T15:00:00Z'));
  assert.deepEqual(
    meses.map((s) => s.mes),
    ['ago 2026', 'sept 2026', 'oct 2026', 'nov 2026', 'dic 2026', 'ene 2027'],
  );
  // 2027-01-15 es viernes; su lunes es el 11.
  const semanas = seriesSemanales([], new Date('2027-01-15T15:00:00Z'));
  assert.equal(semanas[SEMANAS_ATRAS - 1].semana, '11/1 - 17/1');
  assert.equal(semanas[0].semana, '23/11 - 29/11');
});

test('cuenta cada estado por separado y no cuenta los que no tienen fecha', () => {
  const resumen = resumenPorEstado([
    ticket('2026-10-10T15:00:00Z', 'PENDIENTE'),
    ticket('2026-10-10T15:00:00Z', 'EN_REVISION'),
    ticket('2026-10-10T15:00:00Z', 'REPARADO'),
    ticket('2026-10-10T15:00:00Z', 'CERRADO'),
    ticket('2026-10-10T15:00:00Z', 'CANCELADO'),
    ticket('2026-10-10T15:00:00Z', 'CANCELADO'),
  ]);
  assert.deepEqual(resumen, {
    total: 6,
    pendientes: 1,
    enRevision: 1,
    reparados: 1,
    cerrados: 1,
    cancelados: 2,
  });

  // Un ticket sin `createdAt` no rompe la serie ni se cuenta en ningún balde.
  const series = seriesDiarias([{ estado: 'PENDIENTE' }], new Date('2026-10-11T15:00:00Z'));
  assert.equal(series.reduce((acc, s) => acc + s.total, 0), 0);
});

test('sin tickets devuelve las tres series completas y en cero', () => {
  const ahora = new Date('2026-10-11T15:00:00Z');
  assert.equal(seriesMensuales([], ahora).length, MESES_ATRAS);
  assert.equal(seriesSemanales([], ahora).length, SEMANAS_ATRAS);
  assert.equal(seriesDiarias([], ahora).length, DIAS_ATRAS);
  assert.ok(seriesDiarias([], ahora).every((s) => s.total === 0));
});

test('la zona del proceso no cambia los baldes', () => {
  const tickets = [ticket('2026-10-11T00:30:00Z')];
  const ahora = new Date('2026-10-11T15:00:00Z');
  const esperado = seriesDiarias(tickets, ahora);
  const antes = process.env.TZ;
  try {
    process.env.TZ = 'Asia/Tokyo';
    assert.deepEqual(seriesDiarias(tickets, ahora), esperado);
  } finally {
    if (antes === undefined) delete process.env.TZ;
    else process.env.TZ = antes;
  }
});

test('se puede pedir otra zona, para cuando salga del tenant', () => {
  const tickets = [ticket('2026-10-11T00:30:00Z')];
  const ahora = new Date('2026-10-11T15:00:00Z');
  // En UTC el mismo ticket es del 11, que es justamente lo que estaba mal.
  const enUtc = seriesDiarias(tickets, ahora, 'UTC');
  assert.equal(enUtc[DIAS_ATRAS - 1].dia, '11/10');
  assert.equal(enUtc[DIAS_ATRAS - 1].total, 1);
  assert.equal(enUtc[DIAS_ATRAS - 2].total, 0);
});
