/**
 * Fechas del registro de mantenciones, sin base de datos.
 *
 * El arnés corre con `TZ=UTC` (ver el script `test:mantenciones-fechas`): es la
 * zona del servidor de producción y la que hacía que el rango del panel se
 * corriera un día. Si estas pruebas dependieran de la zona del proceso, pasarían
 * en un portátil chileno y fallarían en el servidor, que es exactamente el bug
 * que vienen a fijar.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { inicioDeDia as inicioDeDiaChile, inicioDelDiaSiguiente as inicioDelDiaSiguienteChile } from '../src/lib/fechas';
import { mesChileno, parseClase, parseOptionalClase, parseRango } from '../src/lib/api/maintenance-command';
import { ApiError } from '../src/lib/api/rest';

/** El día chileno de un instante, leído con `Intl` y no con la zona del proceso. */
function diaChileno(instante: Date): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instante);
  return partes;
}

function rango(params: Record<string, string>) {
  return parseRango(new URLSearchParams(params));
}

test('inicioDeDiaChile da la medianoche chilena, no la del proceso', () => {
  const inicio = inicioDeDiaChile('2026-10-01')!;
  assert.ok(inicio, 'un dia valido no puede dar null');
  // En octubre Chile está en UTC−3 (horario de verano), así que la medianoche
  // local del 1 es el 1 a las 03:00 UTC. El bug daba 2026-09-30T03:00:00Z.
  assert.equal(inicio.toISOString(), '2026-10-01T03:00:00.000Z');
  assert.equal(diaChileno(inicio), '2026-10-01');
});

test('inicioDeDiaChile respeta el invierno chileno (UTC-4)', () => {
  // En junio no hay horario de verano: la medianoche del 15 es 04:00 UTC.
  const inicio = inicioDeDiaChile('2026-06-15')!;
  assert.equal(inicio.toISOString(), '2026-06-15T04:00:00.000Z');
  assert.equal(diaChileno(inicio), '2026-06-15');
});

test('el fin exclusivo cubre el dia completo incluso cuando dura 23 o 25 horas', () => {
  // Adelanto: el 6 de septiembre de 2026 el reloj salta de las 00:00 a la 01:00,
  // así que ese día chileno dura 23 horas.
  const inicioAdelanto = inicioDeDiaChile('2026-09-06')!;
  const finAdelanto = inicioDelDiaSiguienteChile('2026-09-06')!;
  const horasAdelanto = (finAdelanto.getTime() - inicioAdelanto.getTime()) / 3_600_000;
  assert.equal(horasAdelanto, 23, 'el dia del adelanto dura 23 horas');
  assert.equal(diaChileno(inicioAdelanto), '2026-09-06');

  // Atraso: el reloj vuelve atrás a las 00:00 del domingo 5 de abril de 2026,
  // así que la hora que se repite pertenece al sábado 4, que dura 25.
  const inicioAtraso = inicioDeDiaChile('2026-04-04')!;
  const finAtraso = inicioDelDiaSiguienteChile('2026-04-04')!;
  const horasAtraso = (finAtraso.getTime() - inicioAtraso.getTime()) / 3_600_000;
  assert.equal(horasAtraso, 25, 'el sabado del atraso dura 25 horas');

  // Y un día corriente dura 24.
  const inicioNormal = inicioDeDiaChile('2026-10-15')!;
  const finNormal = inicioDelDiaSiguienteChile('2026-10-15')!;
  assert.equal((finNormal.getTime() - inicioNormal.getTime()) / 3_600_000, 24);
});

test('los dias se encadenan sin huecos ni solapes, tambien en los cambios de hora', () => {
  // La propiedad que de verdad importa para los baldes del panel: el fin de un
  // día es exactamente el inicio del siguiente, así que ningún registro se
  // cuenta dos veces ni se pierde entre dos rangos contiguos.
  for (const [desde, hasta] of [['2026-04-02', '2026-04-08'], ['2026-09-03', '2026-09-09']]) {
    let dia = desde;
    while (dia !== hasta) {
      const fin = inicioDelDiaSiguienteChile(dia)!;
      const siguiente = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Santiago',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(fin);
      assert.equal(
        fin.toISOString(),
        inicioDeDiaChile(siguiente)!.toISOString(),
        `el fin de ${dia} tiene que ser el inicio de ${siguiente}`,
      );
      dia = siguiente;
    }
  }
});

test('el fin exclusivo es el primer instante del dia siguiente, y cruza mes y año', () => {
  assert.equal(inicioDelDiaSiguienteChile('2026-10-31')!.toISOString(), inicioDeDiaChile('2026-11-01')!.toISOString());
  assert.equal(inicioDelDiaSiguienteChile('2026-12-31')!.toISOString(), inicioDeDiaChile('2027-01-01')!.toISOString());
  // Bisiesto.
  assert.equal(inicioDelDiaSiguienteChile('2028-02-28')!.toISOString(), inicioDeDiaChile('2028-02-29')!.toISOString());
});

test('un dia que no existe se rechaza en vez de normalizarse en silencio', () => {
  for (const malo of ['2026-13-45', '2026-02-30', '2026-11-00', '2026-1-1', '2026/10/10', 'hoy', '']) {
    assert.equal(inicioDeDiaChile(malo), null, `"${malo}" no deberia ser un dia valido`);
  }
});

test('parseRango: un rango que termina hoy incluye lo registrado hoy', () => {
  // El caso que rompía el flujo principal: el panel arranca con fechaFin = hoy,
  // y una mantención recién anotada quedaba fuera de la lista y de los totales.
  const hoy = diaChileno(new Date());
  const { gte, lt } = rango({ fechaInicio: '2026-01-01', fechaFin: hoy });
  const ahora = new Date();
  assert.ok(gte && lt, 'el rango debe traer los dos extremos');
  assert.ok(ahora >= gte!, 'ahora no puede quedar antes del inicio del rango');
  assert.ok(ahora < lt!, 'ahora tiene que caer dentro del rango que termina hoy');
});

test('parseRango: un rango de un solo dia trae ese dia completo', () => {
  const { gte, lt } = rango({ fechaInicio: '2026-10-11', fechaFin: '2026-10-11' });
  assert.equal(gte!.toISOString(), '2026-10-11T03:00:00.000Z');
  assert.equal(lt!.toISOString(), '2026-10-12T03:00:00.000Z');

  // Las 23:30 chilenas de ese día (02:30 UTC del 12) caen dentro: es el
  // instante que el `lte` a las 23:59:59.999 locales del proceso perdía.
  const casiMedianoche = new Date('2026-10-12T02:30:00.000Z');
  assert.equal(diaChileno(casiMedianoche), '2026-10-11');
  assert.ok(casiMedianoche >= gte! && casiMedianoche < lt!);

  // Y las 00:30 chilenas del día anterior no: el bug las incluía.
  const diaAnterior = new Date('2026-10-11T02:30:00.000Z');
  assert.equal(diaChileno(diaAnterior), '2026-10-10');
  assert.ok(diaAnterior < gte!);
});

test('parseRango: extremos sueltos, invalidos y al reves', () => {
  assert.deepEqual(rango({}), {});
  assert.ok(rango({ fechaInicio: '2026-10-01' }).gte);
  assert.equal(rango({ fechaInicio: '2026-10-01' }).lt, undefined);
  assert.ok(rango({ fechaFin: '2026-10-01' }).lt);
  assert.equal(rango({ fechaFin: '2026-10-01' }).gte, undefined);

  assert.throws(() => rango({ fechaInicio: 'no-es-fecha' }), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 400);
    return true;
  });
  assert.throws(() => rango({ fechaFin: '2026-02-30' }), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 400);
    return true;
  });
  // Inicio posterior al fin.
  assert.throws(() => rango({ fechaInicio: '2026-10-12', fechaFin: '2026-10-11' }), ApiError);
});

test('mesChileno agrupa por el mes de Chile, no por el del proceso', () => {
  // 31 de octubre a las 22:00 chilenas = 1 de noviembre 01:00 UTC. Con
  // getMonth() sobre un proceso en UTC esta mantención caía en noviembre.
  const finDeOctubre = new Date('2026-11-01T01:00:00.000Z');
  assert.equal(diaChileno(finDeOctubre), '2026-10-31');
  assert.equal(mesChileno(finDeOctubre), '2026-10');

  assert.equal(mesChileno(new Date('2026-06-15T12:00:00.000Z')), '2026-06');
  assert.equal(mesChileno(new Date(NaN)), 'fecha-invalida');
});

test('parseClase: la cadena de prototipos da 400 y no 500', () => {
  assert.equal(parseClase('MANTENCION'), 'MANTENCION');
  assert.equal(parseClase('REPARACION'), 'REPARACION');
  assert.equal(parseClase('MEJORA'), 'MEJORA');

  // `in` recorría el prototipo y devolvía la función, que reventaba en Prisma.
  for (const malo of ['toString', 'constructor', 'hasOwnProperty', 'valueOf', '__proto__', 'NO_EXISTE', 'mantencion']) {
    assert.throws(() => parseClase(malo), (error: unknown) => {
      assert.ok(error instanceof ApiError, `"${malo}" deberia dar ApiError`);
      assert.equal(error.status, 400, `"${malo}" deberia dar 400`);
      assert.equal(error.code, 'BAD_REQUEST');
      return true;
    }, `"${malo}" tiene que rechazarse`);
  }
  assert.throws(() => parseClase(undefined), ApiError);
  assert.throws(() => parseClase(42), ApiError);
});

test('parseOptionalClase: vacio pasa, prototipo no', () => {
  assert.equal(parseOptionalClase(null), undefined);
  assert.equal(parseOptionalClase(undefined), undefined);
  assert.equal(parseOptionalClase(''), undefined);
  assert.equal(parseOptionalClase('MEJORA'), 'MEJORA');
  // El filtro de la lista y del panel pasa por acá.
  assert.throws(() => parseOptionalClase('toString'), ApiError);
  assert.throws(() => parseOptionalClase('constructor'), ApiError);
});
