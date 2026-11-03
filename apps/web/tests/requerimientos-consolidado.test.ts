import assert from 'node:assert/strict';
import test from 'node:test';

import {
  agruparLineas,
  claveAgrupacion,
  estadoDeEspacioSinFila,
  ordenarPorEspacio,
  resumenConsolidado,
  type RespuestaConsolidada,
} from '../src/lib/api/requirements-command';
import { buildCsv } from '../src/lib/export/csv';
import { encabezados, filasParaCsv } from '../src/lib/export/columns';
import {
  COLUMNAS_REQUERIMIENTOS_AGRUPADO,
  COLUMNAS_REQUERIMIENTOS_POR_ESPACIO,
  filasAgrupado,
  filasPorEspacio,
} from '../src/lib/export/requerimientos-columns';

/**
 * El consolidado es la parte con reglas propias (normalización del texto,
 * conteo de espacios, prioridad máxima, orden) y es pura, así que se prueba sin
 * base de datos. La integración contra Postgres vive en
 * `requerimientos-integration.test.ts`.
 */

type LineaFixture = {
  id?: number;
  tipo: 'SOFTWARE' | 'HARDWARE' | 'OTRO';
  descripcion: string;
  versionPedida?: string | null;
  cantidad?: number;
  prioridad?: 'BAJA' | 'MEDIA' | 'ALTA';
};

let siguienteId = 1;

/**
 * Una entrada ya combinada con su espacio, que es lo que las funciones puras
 * reciben: `cargarRespuestasDeCampana` hace la unión con los espacios del
 * tenant contra la base, y eso se prueba en la suite de integración.
 */
function respuesta(
  espacio: { lab?: { id: number; nombre: string; numero?: string | null }; aula?: { id: number; nombre: string; numero?: string | null } },
  lineas: LineaFixture[],
  extra: {
    estado?: 'PENDIENTE' | 'CARGADA' | 'SIN_ABRIR' | 'NO_INCLUIDO';
    cargadaPorNombre?: string | null;
    observaciones?: string | null;
    /** `true` para una respuesta virtual: el espacio no tiene fila. */
    virtual?: boolean;
  } = {},
): RespuestaConsolidada {
  const ref = espacio.lab
    ? { tipo: 'LABORATORIO' as const, id: espacio.lab.id, nombre: espacio.lab.nombre, numero: espacio.lab.numero ?? null }
    : { tipo: 'AULA' as const, id: espacio.aula!.id, nombre: espacio.aula!.nombre, numero: espacio.aula!.numero ?? null };
  return {
    espacio: ref,
    respuestaId: extra.virtual ? null : siguienteId++,
    estado: extra.estado ?? 'CARGADA',
    cargadaPor: extra.cargadaPorNombre ? 'usuario-1' : null,
    cargadaPorNombre: extra.cargadaPorNombre ?? null,
    cargadaEn: extra.cargadaPorNombre ? new Date('2026-11-02T12:00:00.000Z') : null,
    observaciones: extra.observaciones ?? null,
    version: extra.virtual ? null : 1,
    lineas: lineas.map((linea, indice) => ({
      id: linea.id ?? 1000 + indice,
      tipo: linea.tipo,
      descripcion: linea.descripcion,
      versionPedida: linea.versionPedida ?? null,
      cantidad: linea.cantidad ?? 1,
      prioridad: linea.prioridad ?? 'MEDIA',
      orden: indice,
    })),
  };
}

test('consolidado: agrupa la misma linea pedida por varios espacios y cuenta cuantos la piden', () => {
  const agrupado = agruparLineas([
    respuesta({ lab: { id: 1, nombre: 'Lab 503', numero: '503' } }, [
      { tipo: 'SOFTWARE', descripcion: 'Office', versionPedida: '2021', cantidad: 30, prioridad: 'ALTA' },
      { tipo: 'HARDWARE', descripcion: 'Proyector', cantidad: 1 },
    ]),
    respuesta({ lab: { id: 2, nombre: 'Lab 504', numero: '504' } }, [
      // Mismo pedido escrito distinto: espacios de más, mayúsculas y un acento.
      { tipo: 'SOFTWARE', descripcion: '  OFFICE  ', versionPedida: '2021', cantidad: 20, prioridad: 'BAJA' },
    ]),
    respuesta({ aula: { id: 7, nombre: 'Aula 201' } }, [
      { tipo: 'SOFTWARE', descripcion: 'Office', versionPedida: '2021', cantidad: 10, prioridad: 'MEDIA' },
    ]),
  ]);

  const office = agrupado.find((g) => g.tipo === 'SOFTWARE');
  assert.ok(office);
  assert.equal(office.espacios, 3, 'los tres espacios piden Office 2021');
  assert.equal(office.cantidadTotal, 60);
  // La descripción que se muestra es el primer texto visto, sin normalizar: la
  // normalización es solo la clave de agrupación.
  assert.equal(office.descripcion, 'Office');
  assert.equal(office.prioridadMaxima, 'ALTA', 'la prioridad del grupo es la mas alta pedida');
  assert.deepEqual(
    office.detalle.map((d) => [d.espacio.nombre, d.cantidad, d.prioridad]),
    [['Lab 503', 30, 'ALTA'], ['Lab 504', 20, 'BAJA'], ['Aula 201', 10, 'MEDIA']],
  );

  // Software antes que hardware, que es el orden con que se decide la compra.
  assert.deepEqual(agrupado.map((g) => g.tipo), ['SOFTWARE', 'HARDWARE']);
  const proyector = agrupado[1];
  assert.equal(proyector.espacios, 1);
  assert.equal(proyector.versionPedida, null);
});

test('consolidado: una version distinta y un tipo distinto no se suman', () => {
  const agrupado = agruparLineas([
    respuesta({ lab: { id: 1, nombre: 'Lab A' } }, [
      { tipo: 'SOFTWARE', descripcion: 'AutoCAD', versionPedida: '2026' },
      { tipo: 'SOFTWARE', descripcion: 'AutoCAD', versionPedida: '2027' },
      // Mismo texto, otro tipo: no es la misma compra.
      { tipo: 'OTRO', descripcion: 'AutoCAD', versionPedida: '2026' },
    ]),
  ]);
  assert.equal(agrupado.length, 3);
  assert.deepEqual(
    agrupado.map((g) => [g.tipo, g.versionPedida]),
    [['SOFTWARE', '2026'], ['SOFTWARE', '2027'], ['OTRO', '2026']],
  );
});

test('consolidado: dos lineas iguales del mismo espacio suman cantidad pero cuentan un solo espacio', () => {
  const agrupado = agruparLineas([
    respuesta({ lab: { id: 1, nombre: 'Lab A' } }, [
      { tipo: 'HARDWARE', descripcion: 'Teclado', cantidad: 5, prioridad: 'BAJA' },
      { tipo: 'HARDWARE', descripcion: 'teclado', cantidad: 3, prioridad: 'ALTA' },
    ]),
  ]);
  assert.equal(agrupado.length, 1);
  assert.equal(agrupado[0].cantidadTotal, 8);
  assert.equal(agrupado[0].espacios, 1, 'cuantos espacios lo piden es un conteo de salas, no de filas');
  assert.equal(agrupado[0].detalle.length, 1);
  assert.equal(agrupado[0].detalle[0].cantidad, 8);
  assert.equal(agrupado[0].detalle[0].prioridad, 'ALTA');
});

test('consolidado: los laboratorios van antes que las aulas, y el resumen cuenta lo cargado', () => {
  const porEspacio = ordenarPorEspacio([
    respuesta({ aula: { id: 9, nombre: 'Aula 101' } }, [{ tipo: 'OTRO', descripcion: 'Pizarra' }]),
    respuesta({ lab: { id: 4, nombre: 'Lab Z' } }, [{ tipo: 'SOFTWARE', descripcion: 'Python' }]),
    respuesta({ lab: { id: 3, nombre: 'Lab A' } }, [], { estado: 'PENDIENTE' }),
  ]);

  assert.deepEqual(porEspacio.map((r) => r.espacio.nombre), ['Lab A', 'Lab Z', 'Aula 101']);

  const resumen = resumenConsolidado(porEspacio);
  assert.deepEqual(resumen, {
    espacios: 3,
    cargadas: 2,
    pendientes: 1,
    sinAbrir: 0,
    noIncluidos: 0,
    lineas: 2,
    lineasPorTipo: { SOFTWARE: 1, HARDWARE: 0, OTRO: 1 },
  });
});

test('estadoDeEspacioSinFila: un espacio sin fila solo es pendiente con la campana ABIERTA', () => {
  // La regla completa en una línea: `pendientes` únicamente cuenta cargas que
  // alguien puede y debe completar ahora.
  assert.equal(estadoDeEspacioSinFila('BORRADOR'), 'SIN_ABRIR');
  assert.equal(estadoDeEspacioSinFila('ABIERTA'), 'PENDIENTE');
  assert.equal(estadoDeEspacioSinFila('CERRADA'), 'NO_INCLUIDO');
});

test('consolidado: en BORRADOR ningun espacio cuenta como pendiente', () => {
  // Lo que devuelve la lectura de una campaña recién creada: no hay una sola
  // fila (abrir es lo que las materializa y el PUT está bloqueado), así que
  // todos los espacios salen SIN_ABRIR. Antes salían PENDIENTE y la interfaz
  // habría reportado falta de carga antes de abrir la campaña.
  const borrador = ordenarPorEspacio([
    respuesta({ lab: { id: 1, nombre: 'Lab A' } }, [], { estado: 'SIN_ABRIR', virtual: true }),
    respuesta({ lab: { id: 2, nombre: 'Lab B' } }, [], { estado: 'SIN_ABRIR', virtual: true }),
    respuesta({ aula: { id: 7, nombre: 'Aula 201' } }, [], { estado: 'SIN_ABRIR', virtual: true }),
  ]);

  const resumen = resumenConsolidado(borrador);
  assert.deepEqual(resumen, {
    espacios: 3,
    cargadas: 0,
    pendientes: 0,
    sinAbrir: 3,
    noIncluidos: 0,
    lineas: 0,
    lineasPorTipo: { SOFTWARE: 0, HARDWARE: 0, OTRO: 0 },
  });
  // Los cuatro conteos cierran contra `espacios`, que es la invariante que
  // mantiene honesto cualquier "12 de 30" en pantalla.
  assert.equal(
    resumen.cargadas + resumen.pendientes + resumen.sinAbrir + resumen.noIncluidos,
    resumen.espacios,
  );
  // Y sin líneas no hay nada que consolidar.
  assert.deepEqual(agruparLineas(borrador), []);
});

test('consolidado: un espacio sin fila cuenta como pendiente, y como no incluido si la campana cerro', () => {
  // Lo que devuelve `cargarRespuestasDeCampana` para una campaña viva: el aula
  // se creó después de abrirla, así que no tiene fila (`respuestaId` y
  // `version` en `null`) pero sigue siendo una carga pendiente.
  const viva = ordenarPorEspacio([
    respuesta({ lab: { id: 1, nombre: 'Lab A' } }, [{ tipo: 'SOFTWARE', descripcion: 'Python' }]),
    respuesta({ aula: { id: 9, nombre: 'Aula nueva' } }, [], { estado: 'PENDIENTE', virtual: true }),
  ]);
  const aulaViva = viva.find((r) => r.espacio.tipo === 'AULA');
  assert.ok(aulaViva);
  assert.equal(aulaViva.respuestaId, null);
  // `version: null` es lo que el PUT espera para crear la fila: el cliente
  // reenvía este valor sin saber si existía.
  assert.equal(aulaViva.version, null);
  const resumenViva = resumenConsolidado(viva);
  assert.equal(resumenViva.espacios, 2);
  assert.equal(resumenViva.pendientes, 1);
  assert.equal(resumenViva.noIncluidos, 0);

  // La misma aula en una campaña ya CERRADA: nunca formó parte de ese semestre
  // y nadie puede cargarla, así que no infla `pendientes` para siempre.
  const cerrada = ordenarPorEspacio([
    respuesta({ lab: { id: 1, nombre: 'Lab A' } }, [{ tipo: 'SOFTWARE', descripcion: 'Python' }]),
    respuesta({ aula: { id: 9, nombre: 'Aula nueva' } }, [], { estado: 'NO_INCLUIDO', virtual: true }),
  ]);
  const resumenCerrada = resumenConsolidado(cerrada);
  assert.deepEqual(
    { ...resumenCerrada, lineasPorTipo: undefined },
    { espacios: 2, cargadas: 1, pendientes: 0, sinAbrir: 0, noIncluidos: 1, lineas: 1, lineasPorTipo: undefined },
  );

  // Una respuesta virtual no tiene líneas, así que no aporta nada al agrupado.
  assert.equal(agruparLineas(cerrada).length, 1);
});

test('claveAgrupacion: normaliza espacios, mayusculas y diacriticos, pero no cruza tipos', () => {
  const base = { tipo: 'SOFTWARE' as const, descripcion: 'Instalación  de Java', versionPedida: ' 17 ' };
  assert.equal(
    claveAgrupacion(base),
    claveAgrupacion({ tipo: 'SOFTWARE', descripcion: 'instalacion de java', versionPedida: '17' }),
  );
  assert.notEqual(
    claveAgrupacion(base),
    claveAgrupacion({ ...base, tipo: 'HARDWARE' }),
  );
  // Versión ausente y versión vacía son lo mismo; "17" y "18" no.
  assert.equal(
    claveAgrupacion({ tipo: 'OTRO', descripcion: 'Cable', versionPedida: null }),
    claveAgrupacion({ tipo: 'OTRO', descripcion: 'Cable', versionPedida: '   ' }),
  );
});

test('export: un espacio sin lineas igual aporta una fila, con las celdas de la linea vacias', () => {
  const porEspacio = ordenarPorEspacio([
    respuesta({ lab: { id: 1, nombre: 'Lab sin cargar' } }, [], { estado: 'PENDIENTE' }),
    respuesta({ lab: { id: 2, nombre: 'Lab 503', numero: '503' } }, [
      { tipo: 'SOFTWARE', descripcion: 'Office', versionPedida: '2021', cantidad: 30, prioridad: 'ALTA' },
    ], { cargadaPorNombre: 'Ana Soporte', observaciones: 'Falta confirmar licencias' }),
  ]);

  const filas = filasPorEspacio(porEspacio);
  assert.equal(filas.length, 2);
  const sinCargar = filas.find((f) => f.espacioNombre === 'Lab sin cargar');
  assert.ok(sinCargar);
  assert.equal(sinCargar.cantidad, null);
  assert.equal(sinCargar.descripcion, null);

  const csv = buildCsv(
    encabezados(COLUMNAS_REQUERIMIENTOS_POR_ESPACIO),
    filasParaCsv(COLUMNAS_REQUERIMIENTOS_POR_ESPACIO, filas),
  );
  const lineasCsv = csv.split('\r\n');
  assert.match(lineasCsv[0], /^﻿Tipo de espacio;Espacio;Estado de la respuesta/);
  // La fila sin líneas deja la cantidad vacía, no un 0 que se leería como
  // "pidió cero unidades".
  const filaSinCargar = lineasCsv.find((l) => l.includes('Lab sin cargar'));
  assert.ok(filaSinCargar?.includes('Lab sin cargar;Pendiente;;;;;;;'), filaSinCargar);
  const filaCargada = lineasCsv.find((l) => l.includes('Lab 503'));
  assert.ok(filaCargada?.includes('Lab 503 (503);Cargada;Ana Soporte'), filaCargada);
  assert.ok(filaCargada?.includes('Software;Office;2021;30;Alta;Falta confirmar licencias'), filaCargada);
});

test('export: la vista agrupada trae el detalle por espacio en una celda y escapa el separador', () => {
  const agrupado = agruparLineas([
    respuesta({ lab: { id: 1, nombre: 'Lab 503', numero: '503' } }, [
      { tipo: 'SOFTWARE', descripcion: 'Office; edicion educacion', versionPedida: '2021', cantidad: 30 },
    ]),
    respuesta({ aula: { id: 7, nombre: 'Aula 201' } }, [
      { tipo: 'SOFTWARE', descripcion: 'Office; edicion educacion', versionPedida: '2021', cantidad: 10 },
    ]),
  ]);

  const filas = filasAgrupado(agrupado);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].espaciosTexto, 'Lab 503 (503) x30; Aula 201 x10');

  const csv = buildCsv(
    encabezados(COLUMNAS_REQUERIMIENTOS_AGRUPADO),
    filasParaCsv(COLUMNAS_REQUERIMIENTOS_AGRUPADO, filas),
  );
  // Las dos celdas con `;` van entrecomilladas: si no, la planilla las partiría
  // en columnas de más.
  assert.ok(csv.includes('"Office; edicion educacion"'), csv);
  assert.ok(csv.includes('"Lab 503 (503) x30; Aula 201 x10"'), csv);
  assert.ok(csv.includes(';40;2;'), 'cantidad total y cuantos espacios lo piden');
});
