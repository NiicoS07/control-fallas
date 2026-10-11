import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ZONA_HORARIA_CHILE,
  fechaParaNombreArchivo,
  filtroRangoFechas,
  formatearFecha,
  formatearFechaHora,
  inicioDeDia,
  inicioDelDiaSiguiente,
  instanteDeParametro,
} from '../src/lib/fechas';

/**
 * Las pruebas valen sobre todo corriendo con `TZ=UTC` —así corre el servidor—,
 * pero no dependen de la zona del proceso: todo entra y sale como instante
 * absoluto o como fecha local explícita.
 */
test('la zona del proceso no cambia el resultado', () => {
  assert.equal(ZONA_HORARIA_CHILE, 'America/Santiago');
  const antes = process.env.TZ;
  try {
    process.env.TZ = 'Asia/Tokyo';
    assert.equal(formatearFechaHora(new Date('2026-10-11T00:30:00Z')), '10-10-2026, 21:30:00');
  } finally {
    if (antes === undefined) delete process.env.TZ;
    else process.env.TZ = antes;
  }
});

test('un ticket de las 21:30 de Chile sale con esa fecha y hora, no con la de UTC', () => {
  // 2026-10-10 21:30 en Chile (UTC-3 en verano) es 2026-10-11 00:30 UTC: con la
  // zona del proceso salía con la fecha del día siguiente.
  const instante = new Date('2026-10-11T00:30:00Z');
  assert.equal(formatearFechaHora(instante), '10-10-2026, 21:30:00');
  assert.equal(formatearFecha(instante), '10-10-2026');
  assert.equal(fechaParaNombreArchivo(instante), '2026-10-10');
});

test('también en invierno, cuando el desfase es UTC-4', () => {
  // 2026-06-15 21:30 en Chile es 2026-06-16 01:30 UTC.
  assert.equal(formatearFechaHora(new Date('2026-06-16T01:30:00Z')), '15-06-2026, 21:30:00');
  assert.equal(fechaParaNombreArchivo(new Date('2026-06-16T01:30:00Z')), '2026-06-15');
});

test('la medianoche chilena sale como 00:00:00 y del día que corresponde', () => {
  // 2026-10-10 00:00 en Chile es 2026-10-10 03:00 UTC.
  assert.equal(formatearFechaHora(new Date('2026-10-10T03:00:00Z')), '10-10-2026, 00:00:00');
  assert.equal(fechaParaNombreArchivo(new Date('2026-10-10T03:00:00Z')), '2026-10-10');
  // Un milisegundo antes todavía es el 9, a las 23:59:59.
  assert.equal(formatearFechaHora(new Date('2026-10-10T02:59:59.999Z')), '09-10-2026, 23:59:59');
  assert.equal(fechaParaNombreArchivo(new Date('2026-10-10T02:59:59.999Z')), '2026-10-09');
  // Ida y vuelta: el comienzo del día local se vuelve a leer como medianoche.
  assert.equal(formatearFechaHora(inicioDeDia('2026-10-10')!), '10-10-2026, 00:00:00');
});

test('acepta Date, string y número, igual que el `new Date(valor)` de antes', () => {
  assert.equal(formatearFechaHora('2026-10-11T00:30:00Z'), '10-10-2026, 21:30:00');
  assert.equal(formatearFechaHora(Date.parse('2026-10-11T00:30:00Z')), '10-10-2026, 21:30:00');
});

test('el día de un YYYY-MM-DD local va de medianoche a medianoche, en UTC', () => {
  const inicio = inicioDeDia('2026-10-10')!;
  const fin = inicioDelDiaSiguiente('2026-10-10')!;
  // En verano chileno (UTC-3) el día local empieza a las 03:00 UTC.
  assert.equal(inicio.toISOString(), '2026-10-10T03:00:00.000Z');
  assert.equal(fin.toISOString(), '2026-10-11T03:00:00.000Z');
  assert.equal(fin.getTime() - inicio.getTime(), 24 * 60 * 60 * 1000);
  // En invierno (UTC-4), a las 04:00 UTC.
  assert.equal(inicioDeDia('2026-06-15')!.toISOString(), '2026-06-15T04:00:00.000Z');
  // Fin de mes y año bisiesto: el día siguiente se normaliza.
  assert.equal(inicioDelDiaSiguiente('2026-01-31')!.toISOString(), '2026-02-01T03:00:00.000Z');
  assert.equal(inicioDelDiaSiguiente('2028-02-28')!.toISOString(), '2028-02-29T03:00:00.000Z');
  // Lo que no es `YYYY-MM-DD` no es un día.
  assert.equal(inicioDeDia('2026-10-10T15:00:00Z'), null);
  assert.equal(inicioDelDiaSiguiente('ayer'), null);
});

test('el adelanto de septiembre: el día empieza a la 01:00, porque las 00:00 no existen', () => {
  // El horario de verano arranca el primer sábado de septiembre a las 24:00: el
  // reloj salta del 2026-09-06 00:00 (UTC-4) a la 01:00 (UTC-3), así que la
  // medianoche de ese domingo no existe y el día dura 23 horas.
  const inicio = inicioDeDia('2026-09-06')!;
  assert.equal(inicio.toISOString(), '2026-09-06T04:00:00.000Z');
  assert.equal(formatearFechaHora(inicio), '06-09-2026, 01:00:00');
  // El sábado anterior termina exactamente donde empieza el domingo: no queda
  // ningún instante afuera del rango por el salto.
  assert.equal(inicioDelDiaSiguiente('2026-09-05')!.toISOString(), inicio.toISOString());
  const sabado = inicioDeDia('2026-09-05')!;
  assert.equal(inicio.getTime() - sabado.getTime(), 24 * 60 * 60 * 1000);
  // Y el domingo corto dura 23 horas.
  assert.equal(inicioDelDiaSiguiente('2026-09-06')!.getTime() - inicio.getTime(), 23 * 3600 * 1000);
});

test('el atraso de abril: el día dura 25 horas y la hora repetida queda adentro', () => {
  // El horario de verano termina el primer sábado de abril a las 24:00: el
  // reloj vuelve del 2026-04-05 00:00 (UTC-3) al 2026-04-04 23:00 (UTC-4), así
  // que el sábado 4 tiene dos veces la hora 23 y dura 25 horas.
  const sabado = inicioDeDia('2026-04-04')!;
  const domingo = inicioDeDia('2026-04-05')!;
  assert.equal(sabado.toISOString(), '2026-04-04T03:00:00.000Z');
  assert.equal(domingo.toISOString(), '2026-04-05T04:00:00.000Z');
  assert.equal(inicioDelDiaSiguiente('2026-04-04')!.toISOString(), domingo.toISOString());
  assert.equal(domingo.getTime() - sabado.getTime(), 25 * 3600 * 1000);
  // Las dos pasadas por las 23:30 locales caen dentro del sábado.
  const primeraPasada = new Date('2026-04-05T02:30:00Z');
  const segundaPasada = new Date('2026-04-05T03:30:00Z');
  assert.equal(formatearFechaHora(primeraPasada), '04-04-2026, 23:30:00');
  assert.equal(formatearFechaHora(segundaPasada), '04-04-2026, 23:30:00');
  assert.ok(primeraPasada >= sabado && primeraPasada < domingo);
  assert.ok(segundaPasada >= sabado && segundaPasada < domingo);
});

test('un día chileno visto en UTC: el rango de un solo día', () => {
  const rango = filtroRangoFechas('2026-10-10', '2026-10-10')!;
  assert.equal(rango.gte!.toISOString(), '2026-10-10T03:00:00.000Z');
  assert.equal(rango.lt!.toISOString(), '2026-10-11T03:00:00.000Z');
  assert.equal(rango.lte, undefined);

  // Un historial de las 22:00 del 10 (01:00 UTC del 11) entra; el de las 21:30
  // del 9 (00:30 UTC del 10) no. Con los límites en UTC era al revés.
  const dentro = new Date('2026-10-11T01:00:00Z');
  const fuera = new Date('2026-10-10T00:30:00Z');
  assert.ok(dentro >= rango.gte! && dentro < rango.lt!);
  assert.ok(!(fuera >= rango.gte!));
  assert.equal(formatearFechaHora(dentro), '10-10-2026, 22:00:00');
  assert.equal(formatearFechaHora(fuera), '09-10-2026, 21:30:00');
});

test('el rango toma los dos extremos, o uno solo, o ninguno', () => {
  const ambos = filtroRangoFechas('2026-10-01', '2026-10-31')!;
  assert.equal(ambos.gte!.toISOString(), '2026-10-01T03:00:00.000Z');
  assert.equal(ambos.lt!.toISOString(), '2026-11-01T03:00:00.000Z');

  const soloInicio = filtroRangoFechas('2026-10-10', null)!;
  assert.equal(soloInicio.gte!.toISOString(), '2026-10-10T03:00:00.000Z');
  assert.equal(soloInicio.lt, undefined);

  const soloFin = filtroRangoFechas(null, '2026-10-10')!;
  assert.equal(soloFin.gte, undefined);
  assert.equal(soloFin.lt!.toISOString(), '2026-10-11T03:00:00.000Z');

  // Sin parámetros no hay filtro, y el vacío de `URLSearchParams.get` tampoco
  // filtra (devuelve `''`, no `null`).
  assert.equal(filtroRangoFechas(null, null), null);
  assert.equal(filtroRangoFechas('', ''), null);
});

test('si el parámetro trae hora se respeta, en vez de truncarse al día', () => {
  // Antes `setUTCHours(0,0,0,0)` descartaba la hora y ensanchaba el rango.
  const conZona = filtroRangoFechas('2026-10-10T15:00:00Z', '2026-10-10T18:00:00Z')!;
  assert.equal(conZona.gte!.toISOString(), '2026-10-10T15:00:00.000Z');
  // Con hora explícita el fin es inclusivo: «hasta las 18:00» incluye las 18:00.
  assert.equal(conZona.lte!.toISOString(), '2026-10-10T18:00:00.000Z');
  assert.equal(conZona.lt, undefined);

  // Sin designador de zona la hora es chilena, que es lo coherente con que los
  // días sean chilenos: las 15:00 del 10 en Chile son las 18:00 UTC.
  assert.equal(instanteDeParametro('2026-10-10T15:00:00').toISOString(), '2026-10-10T18:00:00.000Z');
  assert.equal(instanteDeParametro('2026-10-10 15:00').toISOString(), '2026-10-10T18:00:00.000Z');
  assert.equal(instanteDeParametro('2026-10-10T15:00:00.250').toISOString(), '2026-10-10T18:00:00.250Z');
  // Con desfase explícito se toma tal cual.
  assert.equal(instanteDeParametro('2026-10-10T15:00:00-03:00').toISOString(), '2026-10-10T18:00:00.000Z');
  // Y una fecha sola sigue siendo el comienzo del día local.
  assert.equal(instanteDeParametro('2026-10-10').toISOString(), '2026-10-10T03:00:00.000Z');
});

test('un parámetro que no es fecha queda inválido, como con `new Date(valor)`', () => {
  // La ruta se comporta igual que antes del cambio; no se inventa un 400 nuevo.
  assert.ok(Number.isNaN(instanteDeParametro('cualquier cosa').getTime()));
  assert.ok(Number.isNaN(filtroRangoFechas('cualquier cosa', null)!.gte!.getTime()));
});

test('otra zona horaria se puede pasar explícitamente, para cuando salga del tenant', () => {
  assert.equal(formatearFechaHora(new Date('2026-10-11T00:30:00Z'), 'UTC'), '11-10-2026, 00:30:00');
  assert.equal(inicioDeDia('2026-10-10', 'UTC')!.toISOString(), '2026-10-10T00:00:00.000Z');
  const rango = filtroRangoFechas('2026-10-10', '2026-10-10', 'UTC')!;
  assert.equal(rango.gte!.toISOString(), '2026-10-10T00:00:00.000Z');
  assert.equal(rango.lt!.toISOString(), '2026-10-11T00:00:00.000Z');
});
