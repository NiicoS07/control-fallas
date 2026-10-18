import assert from 'node:assert/strict';
import test from 'node:test';

import {
  columnasDestino,
  compararAbiertas,
  compararTerminales,
  ESTADOS_TABLERO,
  evaluarTransicion,
  ordenarColumna,
  type EstadoTablero,
  type RolTablero,
  type TarjetaTablero,
} from '../src/lib/tablero/transiciones';

/**
 * Tests del mapa de transiciones del tablero (RF041). Es lógica pura, así que
 * no hace falta base de datos: lo que se verifica es que el tablero solo
 * ofrezca movimientos que existen como comando en `api/tickets/[id]/*` y con
 * las mismas precondiciones que esos comandos revalidan.
 */

const SOPORTE = 'usr-soporte';
const OTRO_SOPORTE = 'usr-otro';

function tarjeta(over: Partial<TarjetaTablero> = {}): TarjetaTablero {
  return {
    id: 1,
    titulo: 'Fallas en Laboratorio 503',
    estado: 'PENDIENTE',
    tipo: 'FALLA',
    prioridad: 'MEDIA',
    ubicacion: 'Laboratorio 503',
    espacio: 'lab:1',
    asignadoA: null,
    asignadoANombre: null,
    cantidadEquipos: 1,
    fechaReporte: '2026-10-01T12:00:00.000Z',
    fechaCierre: null,
    // El mapa de transiciones no mira `puedeAbrir`: lo calcula el servidor y
    // lo consume la UI (ver `tablero-integration.test.ts`). Se fija en `true`
    // para no acoplar estos tests, que son de lógica pura, a esa regla.
    puedeAbrir: true,
    ...over,
  };
}

function evaluar(
  desde: EstadoTablero,
  hacia: EstadoTablero,
  opciones: { rol?: RolTablero; ticket?: Partial<TarjetaTablero>; usuarioId?: string } = {},
) {
  return evaluarTransicion({
    desde,
    hacia,
    ticket: tarjeta({ estado: desde, ...opciones.ticket }),
    rol: opciones.rol ?? 'SOPORTE_TECNICO',
    usuarioId: opciones.usuarioId ?? SOPORTE,
  });
}

/* --------------------------- Lo permitido --------------------------- */

test('tomar un pendiente sin asignar lo manda a revision con `asignar`', () => {
  const resultado = evaluar('PENDIENTE', 'EN_REVISION');
  assert.ok(resultado.permitida);
  assert.equal(resultado.comando.comando, 'asignar');
  assert.equal(resultado.comando.metodo, 'PATCH');
  assert.equal(resultado.comando.pide, undefined);
});

test('liberar un ticket tomado por mi lo devuelve a pendiente', () => {
  const resultado = evaluar('EN_REVISION', 'PENDIENTE', {
    ticket: { asignadoA: SOPORTE, asignadoANombre: 'Yo' },
  });
  assert.ok(resultado.permitida);
  assert.equal(resultado.comando.comando, 'liberar');
});

test('un admin puede liberar un ticket tomado por otra persona', () => {
  const resultado = evaluar('EN_REVISION', 'PENDIENTE', {
    rol: 'ADMIN',
    ticket: { asignadoA: OTRO_SOPORTE, asignadoANombre: 'Otro' },
  });
  assert.ok(resultado.permitida);
  assert.equal(resultado.comando.comando, 'liberar');
});

test('cerrar desde reparado pide un comentario opcional', () => {
  const resultado = evaluar('REPARADO', 'CERRADO', {
    ticket: { asignadoA: SOPORTE, asignadoANombre: 'Yo' },
  });
  assert.ok(resultado.permitida);
  assert.equal(resultado.comando.comando, 'close');
  assert.equal(resultado.comando.metodo, 'POST');
  assert.equal(resultado.comando.pide, 'comentarioCierre');
});

test('cancelar un pendiente sin asignar es de admin y pide motivo', () => {
  const resultado = evaluar('PENDIENTE', 'CANCELADO', { rol: 'ADMIN' });
  assert.ok(resultado.permitida);
  assert.equal(resultado.comando.comando, 'cancelar');
  assert.equal(resultado.comando.pide, 'motivoCancelacion');
});

test('reabrir no se arrastra: elegir los equipos es el centro de la operacion', () => {
  // `reabrir` existe y funciona, pero exige qué equipos volvieron a fallar.
  // Reabrir "todo el ticket" no es lo que alguien quiere, así que la operación
  // vive solo en el detalle y el tablero manda ahí.
  for (const rol of ['ADMIN', 'SOPORTE_TECNICO'] as RolTablero[]) {
    const resultado = evaluar('CERRADO', 'PENDIENTE', {
      rol,
      ticket: { asignadoA: SOPORTE, asignadoANombre: 'Yo' },
    });
    assert.equal(resultado.permitida, false, `CERRADO->PENDIENTE como ${rol}`);
    assert.match(resultado.permitida === false ? resultado.motivo : '', /detalle/);
    assert.match(resultado.permitida === false ? resultado.motivo : '', /equipos/);
  }
});

/* ------------------------- Reglas de cada rol ------------------------- */

test('un admin no puede tomar un ticket: no existe comando para asignar a otro', () => {
  const resultado = evaluar('PENDIENTE', 'EN_REVISION', { rol: 'ADMIN' });
  assert.equal(resultado.permitida, false);
  assert.match(resultado.permitida === false ? resultado.motivo : '', /[Ss]olo soporte/);
});

test('soporte no puede tomar un ticket que ya tomó otra persona', () => {
  const resultado = evaluar('PENDIENTE', 'EN_REVISION', {
    ticket: { asignadoA: OTRO_SOPORTE, asignadoANombre: 'Otro' },
  });
  assert.equal(resultado.permitida, false);
  assert.match(resultado.permitida === false ? resultado.motivo : '', /Otro/);
});

test('un pendiente reabierto y ya asignado a mi no se arrastra: `asignar` no moveria el estado', () => {
  // `asignar` responde "ya estaba asignado" sin tocar el estado, así que
  // ofrecer el arrastre dejaría la tarjeta visualmente movida y el ticket
  // quieto. El motivo manda al detalle, que es donde sí se avanza.
  const resultado = evaluar('PENDIENTE', 'EN_REVISION', {
    ticket: { asignadoA: SOPORTE, asignadoANombre: 'Yo' },
  });
  assert.equal(resultado.permitida, false);
  assert.match(resultado.permitida === false ? resultado.motivo : '', /detalle/);
});

test('soporte no puede cerrar un ticket que no tiene tomado', () => {
  const ajeno = evaluar('REPARADO', 'CERRADO', {
    ticket: { asignadoA: OTRO_SOPORTE, asignadoANombre: 'Otro' },
  });
  assert.equal(ajeno.permitida, false, 'con ticket ajeno');
  const sinAsignar = evaluar('REPARADO', 'CERRADO');
  assert.equal(sinAsignar.permitida, false, 'sin asignar');
});

test('soporte no puede cancelar', () => {
  const resultado = evaluar('PENDIENTE', 'CANCELADO');
  assert.equal(resultado.permitida, false);
  assert.match(resultado.permitida === false ? resultado.motivo : '', /admin/);
});

test('no se cancela un pendiente ya tomado, como hace 409 el comando', () => {
  const resultado = evaluar('PENDIENTE', 'CANCELADO', {
    rol: 'ADMIN',
    ticket: { asignadoA: OTRO_SOPORTE, asignadoANombre: 'Otro' },
  });
  assert.equal(resultado.permitida, false);
  assert.match(resultado.permitida === false ? resultado.motivo : '', /liberarlo/);
});

test('no se libera un en revision sin asignado, como hace 409 el comando', () => {
  // Es alcanzable: iniciar la reparación de un equipo mueve el ticket a
  // EN_REVISION sin tomarlo.
  const resultado = evaluar('EN_REVISION', 'PENDIENTE', { rol: 'ADMIN' });
  assert.equal(resultado.permitida, false);
  assert.match(resultado.permitida === false ? resultado.motivo : '', /no está tomado/);
});

/* --------------------------- Lo prohibido --------------------------- */

test('nadie llega a reparado arrastrando: se marca equipo por equipo', () => {
  for (const desde of ['PENDIENTE', 'EN_REVISION', 'CERRADO', 'CANCELADO'] as EstadoTablero[]) {
    for (const rol of ['ADMIN', 'SOPORTE_TECNICO'] as RolTablero[]) {
      const resultado = evaluar(desde, 'REPARADO', {
        rol,
        ticket: { asignadoA: SOPORTE, asignadoANombre: 'Yo' },
      });
      assert.equal(resultado.permitida, false, `${desde}->REPARADO como ${rol}`);
    }
  }
  assert.match(
    (() => {
      const r = evaluar('EN_REVISION', 'REPARADO');
      return r.permitida === false ? r.motivo : '';
    })(),
    /detalle del ticket/,
  );
});

test('un cancelado es definitivo: no sale a ninguna parte', () => {
  for (const hacia of ESTADOS_TABLERO.filter((e) => e !== 'CANCELADO')) {
    for (const rol of ['ADMIN', 'SOPORTE_TECNICO'] as RolTablero[]) {
      const resultado = evaluar('CANCELADO', hacia, {
        rol,
        ticket: { asignadoA: SOPORTE, asignadoANombre: 'Yo' },
      });
      assert.equal(resultado.permitida, false, `CANCELADO->${hacia} como ${rol}`);
    }
  }
});

test('un cerrado no sale del tablero por ninguna columna', () => {
  for (const hacia of ESTADOS_TABLERO.filter((e) => e !== 'CERRADO')) {
    for (const rol of ['ADMIN', 'SOPORTE_TECNICO'] as RolTablero[]) {
      const resultado = evaluar('CERRADO', hacia, {
        rol,
        ticket: { asignadoA: SOPORTE, asignadoANombre: 'Yo' },
      });
      assert.equal(resultado.permitida, false, `CERRADO->${hacia} como ${rol}`);
      // Los cuatro avisos tienen que mandar al mismo lugar: si uno dijera
      // "muévelo a Pendiente" estaría mandando a un arrastre que ya no existe.
      assert.match(resultado.permitida === false ? resultado.motivo : '', /detalle/, `CERRADO->${hacia}`);
    }
  }
});

test('desde reparado solo se cierra', () => {
  for (const hacia of ['PENDIENTE', 'EN_REVISION', 'CANCELADO'] as EstadoTablero[]) {
    const resultado = evaluar('REPARADO', hacia, {
      rol: 'ADMIN',
      ticket: { asignadoA: SOPORTE, asignadoANombre: 'Yo' },
    });
    assert.equal(resultado.permitida, false, `REPARADO->${hacia}`);
  }
});

test('no se salta a cerrado sin pasar por reparado', () => {
  for (const desde of ['PENDIENTE', 'EN_REVISION'] as EstadoTablero[]) {
    const resultado = evaluar(desde, 'CERRADO', {
      rol: 'ADMIN',
      ticket: { asignadoA: SOPORTE, asignadoANombre: 'Yo' },
    });
    assert.equal(resultado.permitida, false, `${desde}->CERRADO`);
  }
});

test('soltar en la misma columna no es un movimiento', () => {
  for (const estado of ESTADOS_TABLERO) {
    const resultado = evaluar(estado, estado, { rol: 'ADMIN' });
    assert.equal(resultado.permitida, false, `${estado}->${estado}`);
  }
});

test('cada motivo de rechazo es una frase util, no un codigo', () => {
  for (const desde of ESTADOS_TABLERO) {
    for (const hacia of ESTADOS_TABLERO) {
      const resultado = evaluar(desde, hacia, { rol: 'SOPORTE_TECNICO' });
      if (resultado.permitida) continue;
      assert.ok(resultado.motivo.length > 20, `${desde}->${hacia}: "${resultado.motivo}"`);
      assert.ok(resultado.motivo.endsWith('.'), `${desde}->${hacia}: "${resultado.motivo}"`);
    }
  }
});

/* ------------------------- Columnas de destino ------------------------- */

test('las columnas de destino son las que aceptarian el arrastre', () => {
  assert.deepEqual(
    columnasDestino({ ticket: tarjeta({ estado: 'PENDIENTE' }), rol: 'SOPORTE_TECNICO', usuarioId: SOPORTE }),
    ['EN_REVISION'],
  );
  assert.deepEqual(
    columnasDestino({ ticket: tarjeta({ estado: 'PENDIENTE' }), rol: 'ADMIN', usuarioId: 'adm' }),
    ['CANCELADO'],
  );
  assert.deepEqual(
    columnasDestino({
      ticket: tarjeta({ estado: 'EN_REVISION', asignadoA: SOPORTE, asignadoANombre: 'Yo' }),
      rol: 'SOPORTE_TECNICO',
      usuarioId: SOPORTE,
    }),
    ['PENDIENTE'],
  );
  // Las dos columnas terminales no ofrecen ningún destino, así que sus
  // tarjetas no se arrastran.
  for (const estado of ['CERRADO', 'CANCELADO'] as EstadoTablero[]) {
    for (const rol of ['ADMIN', 'SOPORTE_TECNICO'] as RolTablero[]) {
      assert.deepEqual(
        columnasDestino({
          ticket: tarjeta({ estado, asignadoA: SOPORTE, asignadoANombre: 'Yo' }),
          rol,
          usuarioId: SOPORTE,
        }),
        [],
        `${estado} como ${rol}`,
      );
    }
  }
});

/* ------------------------------ Orden ------------------------------ */

test('una columna abierta ordena por prioridad y despues por antiguedad', () => {
  const tarjetas: TarjetaTablero[] = [
    tarjeta({ id: 1, prioridad: 'BAJA', fechaReporte: '2026-10-01T00:00:00.000Z' }),
    tarjeta({ id: 2, prioridad: 'ALTA', fechaReporte: '2026-10-05T00:00:00.000Z' }),
    tarjeta({ id: 3, prioridad: 'MEDIA', fechaReporte: '2026-10-02T00:00:00.000Z' }),
    tarjeta({ id: 4, prioridad: 'ALTA', fechaReporte: '2026-10-03T00:00:00.000Z' }),
  ];
  assert.deepEqual(
    ordenarColumna('PENDIENTE', tarjetas).map((t) => t.id),
    [4, 2, 3, 1],
  );
});

test('a igual prioridad y fecha el id desempata, asi el orden no baila', () => {
  const a = tarjeta({ id: 7, prioridad: 'ALTA' });
  const b = tarjeta({ id: 3, prioridad: 'ALTA' });
  assert.ok(compararAbiertas(a, b) > 0);
  assert.ok(compararAbiertas(b, a) < 0);
  assert.equal(compararAbiertas(a, a), 0);
});

test('una columna terminal ordena por lo ultimo cerrado, sin mirar la prioridad', () => {
  const tarjetas: TarjetaTablero[] = [
    tarjeta({ id: 1, estado: 'CERRADO', prioridad: 'ALTA', fechaCierre: '2026-10-01T00:00:00.000Z' }),
    tarjeta({ id: 2, estado: 'CERRADO', prioridad: 'BAJA', fechaCierre: '2026-10-09T00:00:00.000Z' }),
    tarjeta({ id: 3, estado: 'CERRADO', prioridad: 'MEDIA', fechaCierre: '2026-10-05T00:00:00.000Z' }),
  ];
  assert.deepEqual(
    ordenarColumna('CERRADO', tarjetas).map((t) => t.id),
    [2, 3, 1],
  );
});

test('un terminal sin fecha de cierre cae en su fecha de reporte', () => {
  const sinCierre = tarjeta({ id: 1, estado: 'CANCELADO', fechaReporte: '2026-10-08T00:00:00.000Z' });
  const conCierre = tarjeta({
    id: 2,
    estado: 'CANCELADO',
    fechaReporte: '2026-10-01T00:00:00.000Z',
    fechaCierre: '2026-10-02T00:00:00.000Z',
  });
  assert.deepEqual(
    ordenarColumna('CANCELADO', [conCierre, sinCierre]).map((t) => t.id),
    [1, 2],
  );
  assert.ok(compararTerminales(sinCierre, conCierre) < 0);
});

test('ordenar no toca el arreglo que recibe', () => {
  const tarjetas = [tarjeta({ id: 1, prioridad: 'BAJA' }), tarjeta({ id: 2, prioridad: 'ALTA' })];
  const ordenadas = ordenarColumna('PENDIENTE', tarjetas);
  assert.deepEqual(tarjetas.map((t) => t.id), [1, 2]);
  assert.deepEqual(ordenadas.map((t) => t.id), [2, 1]);
});
