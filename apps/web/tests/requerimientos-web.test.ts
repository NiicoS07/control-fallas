import assert from 'node:assert/strict';
import test from 'node:test';

import {
  accionesCampana,
  puedeCargarRespuestas,
  puedeEditarRespuesta,
  puedeGestionarCampanas,
  puedeVerRequerimientos,
} from '../src/app/requerimientos/_lib/permisos';
import {
  agregarLinea,
  actualizarLinea,
  lineaVacia,
  lineasDesdeServidor,
  lineasParaGuardar,
  quitarLinea,
} from '../src/app/requerimientos/_lib/lineas-form';
import {
  LIMITES,
  validarLinea,
  validarLineas,
  validarObservaciones,
  validarPeriodo,
  validarVentana,
} from '../src/app/requerimientos/_lib/validacion';
import {
  aplicarEleccionConflicto,
  reducirEstadoDialogo,
  resumenConflicto,
  type EstadoDialogoRespuesta,
} from '../src/app/requerimientos/_lib/conflicto-respuesta';
import { nombreArchivoDeDisposicion } from '../src/app/requerimientos/_lib/exportar-csv';

/* ─────────── Permisos: quién ve y quién actúa ─────────── */

test('puedeVerRequerimientos: solo admin y soporte; un docente (sin ese rol) no entra', () => {
  assert.equal(puedeVerRequerimientos('ADMIN'), true);
  assert.equal(puedeVerRequerimientos('SOPORTE_TECNICO'), true);
  // El docente no tiene sesión web con rol ADMIN/SOPORTE_TECNICO: cualquier
  // otro valor -incluido undefined, que es lo que llega antes de cargar la
  // sesión- queda fuera.
  assert.equal(puedeVerRequerimientos('DOCENTE'), false);
  assert.equal(puedeVerRequerimientos(undefined), false);
  assert.equal(puedeVerRequerimientos(null), false);
});

test('puedeGestionarCampanas: solo admin', () => {
  assert.equal(puedeGestionarCampanas('ADMIN'), true);
  assert.equal(puedeGestionarCampanas('SOPORTE_TECNICO'), false);
});

test('puedeCargarRespuestas: admin y soporte', () => {
  assert.equal(puedeCargarRespuestas('ADMIN'), true);
  assert.equal(puedeCargarRespuestas('SOPORTE_TECNICO'), true);
  assert.equal(puedeCargarRespuestas('DOCENTE'), false);
});

test('puedeEditarRespuesta: solo con la campaña ABIERTA, para quien puede cargar', () => {
  assert.equal(puedeEditarRespuesta('SOPORTE_TECNICO', 'ABIERTA'), true);
  assert.equal(puedeEditarRespuesta('SOPORTE_TECNICO', 'BORRADOR'), false);
  assert.equal(puedeEditarRespuesta('SOPORTE_TECNICO', 'CERRADA'), false);
  assert.equal(puedeEditarRespuesta('DOCENTE', 'ABIERTA'), false);
});

test('accionesCampana: soporte no gestiona campañas en ningún estado', () => {
  for (const estado of ['BORRADOR', 'ABIERTA', 'CERRADA'] as const) {
    assert.deepEqual(accionesCampana('SOPORTE_TECNICO', estado), {
      puedeEditar: false,
      puedeAbrir: false,
      puedeCerrar: false,
    });
  }
});

test('accionesCampana: admin edita y abre en BORRADOR, cierra en ABIERTA, nada en CERRADA', () => {
  assert.deepEqual(accionesCampana('ADMIN', 'BORRADOR'), {
    puedeEditar: true,
    puedeAbrir: true,
    puedeCerrar: false,
  });
  assert.deepEqual(accionesCampana('ADMIN', 'ABIERTA'), {
    puedeEditar: false,
    puedeAbrir: false,
    puedeCerrar: true,
  });
  assert.deepEqual(accionesCampana('ADMIN', 'CERRADA'), {
    puedeEditar: false,
    puedeAbrir: false,
    puedeCerrar: false,
  });
});

/* ─────────── Armado del formulario de líneas ─────────── */

test('agregarLinea / quitarLinea / actualizarLinea: cada fila tiene su propia clave', () => {
  let lineas = agregarLinea([]);
  assert.equal(lineas.length, 1);
  const id = lineas[0].id;

  lineas = agregarLinea(lineas);
  assert.equal(lineas.length, 2);
  assert.notEqual(lineas[0].id, lineas[1].id);

  lineas = actualizarLinea(lineas, id, { descripcion: 'Office 2021', cantidad: 5 });
  assert.equal(lineas[0].descripcion, 'Office 2021');
  assert.equal(lineas[0].cantidad, 5);
  // La otra fila no se toca.
  assert.equal(lineas[1].descripcion, '');

  lineas = quitarLinea(lineas, id);
  assert.equal(lineas.length, 1);
  assert.notEqual(lineas[0].id, id);
});

test('lineaVacia: trae los defaults del servidor (MEDIA, cantidad 1)', () => {
  const linea = lineaVacia();
  assert.equal(linea.prioridad, 'MEDIA');
  assert.equal(linea.cantidad, 1);
  assert.equal(linea.tipo, 'SOFTWARE');
});

test('lineasDesdeServidor / lineasParaGuardar: round-trip sin perder datos', () => {
  const delServidor = [
    { tipo: 'SOFTWARE', descripcion: 'AutoCAD', versionPedida: '2024', cantidad: 30, prioridad: 'ALTA' },
    { tipo: 'HARDWARE', descripcion: 'Mouse', versionPedida: null, cantidad: 10, prioridad: 'BAJA' },
  ];
  const formulario = lineasDesdeServidor(delServidor);
  assert.equal(formulario.length, 2);
  assert.equal(formulario[1].versionPedida, '');

  const paraGuardar = lineasParaGuardar(formulario);
  assert.deepEqual(paraGuardar, [
    { tipo: 'SOFTWARE', descripcion: 'AutoCAD', versionPedida: '2024', cantidad: 30, prioridad: 'ALTA' },
    { tipo: 'HARDWARE', descripcion: 'Mouse', versionPedida: null, cantidad: 10, prioridad: 'BAJA' },
  ]);
});

test('lineasParaGuardar: descarta filas sin descripción (una fila vacía no bloquea el resto)', () => {
  const lineas = [
    { ...lineaVacia(), descripcion: 'Office', cantidad: 2 },
    { ...lineaVacia(), descripcion: '   ' },
    { ...lineaVacia(), descripcion: 'Impresora', versionPedida: '  HP 2024  ' },
  ];
  const guardadas = lineasParaGuardar(lineas);
  assert.equal(guardadas.length, 2);
  assert.equal(guardadas[0].descripcion, 'Office');
  // Se recorta el texto antes de mandarlo.
  assert.equal(guardadas[1].versionPedida, 'HP 2024');
});

/* ─────────── Validaciones de cliente, en los bordes del servidor ─────────── */

test('validarLinea: descripcion en el borde de LIMITES.descripcion', () => {
  const base = { versionPedida: '', cantidad: 1 };
  assert.equal(validarLinea({ ...base, descripcion: 'x'.repeat(LIMITES.descripcion) }), null);
  assert.match(
    validarLinea({ ...base, descripcion: 'x'.repeat(LIMITES.descripcion + 1) }) ?? '',
    /no puede pasar/,
  );
});

test('validarLinea: versionPedida en el borde de LIMITES.versionPedida', () => {
  const base = { descripcion: 'Office', cantidad: 1 };
  assert.equal(validarLinea({ ...base, versionPedida: 'x'.repeat(LIMITES.versionPedida) }), null);
  assert.match(
    validarLinea({ ...base, versionPedida: 'x'.repeat(LIMITES.versionPedida + 1) }) ?? '',
    /versión/,
  );
});

test('validarLinea: cantidad en los dos bordes de LIMITES.cantidadMax', () => {
  const base = { descripcion: 'Office', versionPedida: '' };
  assert.equal(validarLinea({ ...base, cantidad: 1 }), null);
  assert.equal(validarLinea({ ...base, cantidad: LIMITES.cantidadMax }), null);
  assert.match(validarLinea({ ...base, cantidad: 0 }) ?? '', /cantidad/);
  assert.match(validarLinea({ ...base, cantidad: LIMITES.cantidadMax + 1 }) ?? '', /cantidad/);
});

test('validarLinea: descripcion vacia o solo espacios es obligatoria', () => {
  assert.match(validarLinea({ descripcion: '  ', versionPedida: '', cantidad: 1 }) ?? '', /obligatoria/);
});

test('validarLineas: tope de LIMITES.lineasMax', () => {
  const unaLinea = { descripcion: 'x', versionPedida: '', cantidad: 1 };
  assert.equal(validarLineas(Array(LIMITES.lineasMax).fill(unaLinea)), null);
  assert.match(validarLineas(Array(LIMITES.lineasMax + 1).fill(unaLinea)) ?? '', /no puede tener más/);
});

test('validarLineas: reporta la primera línea con error, con su número (1-based)', () => {
  const buena = { descripcion: 'Office', versionPedida: '', cantidad: 1 };
  const mala = { descripcion: '', versionPedida: '', cantidad: 1 };
  assert.match(validarLineas([buena, mala]) ?? '', /^Línea 2:/);
});

test('validarObservaciones: borde de LIMITES.observaciones', () => {
  assert.equal(validarObservaciones('x'.repeat(LIMITES.observaciones)), null);
  assert.match(validarObservaciones('x'.repeat(LIMITES.observaciones + 1)) ?? '', /no pueden pasar/);
});

test('validarPeriodo: vacío, borde y exceso', () => {
  assert.match(validarPeriodo('   ') ?? '', /obligatorio/);
  assert.equal(validarPeriodo('x'.repeat(LIMITES.periodo)), null);
  assert.match(validarPeriodo('x'.repeat(LIMITES.periodo + 1)) ?? '', /no puede pasar/);
});

test('validarVentana: la fecha límite debe ser posterior a la apertura', () => {
  assert.equal(validarVentana('2027-03-01', '2027-07-01'), null);
  assert.match(validarVentana('2027-07-01', '2027-03-01') ?? '', /posterior/);
  assert.match(validarVentana('2027-03-01', '2027-03-01') ?? '', /posterior/);
  assert.match(validarVentana('', '2027-07-01') ?? '', /apertura/);
  assert.match(validarVentana('2027-03-01', '') ?? '', /límite/);
});

/* ─────────── Guardar: una fila vacía no bloquea el resto ───────────
 *
 * `RespuestaEspacioDialog.guardar()` valida `lineasParaGuardar(lineas)`, NO
 * `lineas` crudas: por eso el orden exacto de estas dos llamadas es el caso a
 * cubrir, no solo cada función por separado (ya probadas arriba).
 */

test('lineasParaGuardar + validarLineas: una fila vacía junto a válidas no bloquea el guardado', () => {
  const lineas = [
    { ...lineaVacia(), descripcion: 'Office', cantidad: 2 },
    lineaVacia(),
    { ...lineaVacia(), descripcion: 'Impresora' },
  ];
  const aGuardar = lineasParaGuardar(lineas);
  assert.equal(aGuardar.length, 2);
  assert.equal(validarLineas(aGuardar), null);
});

test('lineasParaGuardar + validarLineas: solo filas vacías guarda una lista vacía, no un error', () => {
  const lineas = [lineaVacia(), lineaVacia()];
  const aGuardar = lineasParaGuardar(lineas);
  assert.deepEqual(aGuardar, []);
  // El servidor acepta `lineas: []` (`parseLineas` no exige mínimo): una
  // respuesta sin líneas es "esta sala no necesita nada este semestre".
  assert.equal(validarLineas(aGuardar), null);
});

test('lineasParaGuardar + validarLineas: una fila inválida de verdad (no vacía) sigue bloqueando', () => {
  const lineas = [{ ...lineaVacia(), descripcion: 'x'.repeat(LIMITES.descripcion + 1) }];
  const aGuardar = lineasParaGuardar(lineas);
  assert.equal(aGuardar.length, 1);
  assert.match(validarLineas(aGuardar) ?? '', /no puede pasar/);
});

/* ─────────── Conflicto de versión al guardar una respuesta ─────────── */

test('resumenConflicto: cuenta las líneas locales (ya filtradas) y las del servidor', () => {
  const lineasLocal = [
    { ...lineaVacia(), descripcion: 'Office', cantidad: 1 },
    lineaVacia(),
  ];
  const servidor = {
    version: 3,
    observaciones: null,
    lineas: [
      { tipo: 'HARDWARE', descripcion: 'Mouse', versionPedida: null, cantidad: 5, prioridad: 'BAJA' },
      { tipo: 'HARDWARE', descripcion: 'Teclado', versionPedida: null, cantidad: 5, prioridad: 'BAJA' },
    ],
  };
  assert.deepEqual(resumenConflicto({ lineas: lineasLocal, observaciones: '' }, servidor), {
    lineasLocal: 1,
    lineasServidor: 2,
    observacionesCambiaron: false,
  });
});

test('resumenConflicto: detecta que las observaciones del servidor son distintas de las locales', () => {
  const servidor = { version: 3, observaciones: 'Lo cargó soporte', lineas: [] };
  assert.equal(
    resumenConflicto({ lineas: [], observaciones: 'Lo que yo escribí' }, servidor).observacionesCambiaron,
    true,
  );
  assert.equal(
    resumenConflicto({ lineas: [], observaciones: 'Lo cargó soporte' }, servidor).observacionesCambiaron,
    false,
  );
  // null del servidor y '' local es "no cambiaron", no un string vs null distinto.
  assert.equal(
    resumenConflicto({ lineas: [], observaciones: '' }, { ...servidor, observaciones: null }).observacionesCambiaron,
    false,
  );
});

test('aplicarEleccionConflicto "reemplazar": conserva mis líneas Y mis observaciones, toma la version del servidor', () => {
  const local = { lineas: [{ ...lineaVacia(), descripcion: 'AutoCAD' }], observaciones: 'Mi observación' };
  const servidor = {
    version: 7,
    observaciones: 'La de soporte',
    lineas: [{ tipo: 'SOFTWARE', descripcion: 'Otra cosa', versionPedida: null, cantidad: 1, prioridad: 'MEDIA' }],
  };
  const resultado = aplicarEleccionConflicto('reemplazar', local, servidor);
  assert.equal(resultado.version, 7);
  assert.equal(resultado.lineas.length, 1);
  assert.equal(resultado.lineas[0].descripcion, 'AutoCAD');
  assert.equal(resultado.observaciones, 'Mi observación');
});

test('aplicarEleccionConflicto "descartar": trae las líneas Y las observaciones del servidor, descarta las locales', () => {
  const local = { lineas: [{ ...lineaVacia(), descripcion: 'AutoCAD' }], observaciones: 'Mi observación' };
  const servidor = {
    version: 7,
    observaciones: 'La de soporte',
    lineas: [{ tipo: 'SOFTWARE', descripcion: 'Lo que guardó soporte', versionPedida: '2024', cantidad: 3, prioridad: 'ALTA' }],
  };
  const resultado = aplicarEleccionConflicto('descartar', local, servidor);
  assert.equal(resultado.version, 7);
  assert.equal(resultado.lineas.length, 1);
  assert.equal(resultado.lineas[0].descripcion, 'Lo que guardó soporte');
  assert.equal(resultado.lineas[0].versionPedida, '2024');
  assert.equal(resultado.observaciones, 'La de soporte');
});

test('aplicarEleccionConflicto "descartar": observaciones null del servidor se vuelven cadena vacía en el formulario', () => {
  const local = { lineas: [], observaciones: 'Mi observación' };
  const servidor = { version: 1, observaciones: null, lineas: [] };
  assert.equal(aplicarEleccionConflicto('descartar', local, servidor).observaciones, '');
});

test('reducirEstadoDialogo: 409 pasa a conflicto; cualquiera de las dos elecciones vuelve a edición', () => {
  const inicial: EstadoDialogoRespuesta = { fase: 'edicion' };
  const servidor = { version: 2, observaciones: null, lineas: [] };

  const enConflicto = reducirEstadoDialogo(inicial, { tipo: 'RECIBIR_CONFLICTO', servidor });
  assert.equal(enConflicto.fase, 'conflicto');
  assert.equal(enConflicto.fase === 'conflicto' && enConflicto.servidor.version, 2);

  const resueltoPorReemplazo = reducirEstadoDialogo(enConflicto, { tipo: 'RESOLVER_CONFLICTO' });
  assert.deepEqual(resueltoPorReemplazo, { fase: 'edicion' });

  const resueltoPorDescarte = reducirEstadoDialogo(enConflicto, { tipo: 'RESOLVER_CONFLICTO' });
  assert.deepEqual(resueltoPorDescarte, { fase: 'edicion' });
});

/* ─────────── Nombre del archivo CSV, desde Content-Disposition ─────────── */

test('nombreArchivoDeDisposicion: filename simple', () => {
  assert.equal(
    nombreArchivoDeDisposicion('attachment; filename="requerimientos-agrupado-inacap-2026-11-03.csv"', 'respaldo.csv'),
    'requerimientos-agrupado-inacap-2026-11-03.csv',
  );
});

test('nombreArchivoDeDisposicion: filename* codificado (RFC 5987) tiene prioridad sobre el simple', () => {
  const disposition =
    "attachment; filename=\"requerimientos.csv\"; filename*=UTF-8''requerimientos-INACAP%20Ol%C3%A9.csv";
  assert.equal(
    nombreArchivoDeDisposicion(disposition, 'respaldo.csv'),
    'requerimientos-INACAP Olé.csv',
  );
});

test('nombreArchivoDeDisposicion: sin cabecera, cae al respaldo', () => {
  assert.equal(nombreArchivoDeDisposicion(null, 'respaldo.csv'), 'respaldo.csv');
  assert.equal(nombreArchivoDeDisposicion('', 'respaldo.csv'), 'respaldo.csv');
});

test('nombreArchivoDeDisposicion: cabecera sin filename reconocible, cae al respaldo', () => {
  assert.equal(nombreArchivoDeDisposicion('attachment', 'respaldo.csv'), 'respaldo.csv');
});
