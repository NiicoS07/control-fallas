import test from 'node:test';
import assert from 'node:assert/strict';
import { contarIndicadores, leerPreferenciaMiDia, mantencionesPendientes, saludoPorHora, ticketsParaTomar } from '../src/lib/inicio/mi-dia';

test('saludo por hora',()=>{assert.equal(saludoPorHora(8),'Buenos días');assert.equal(saludoPorHora(14),'Buenas tardes');assert.equal(saludoPorHora(22),'Buenas noches');});
test('ordena para tomar por prioridad y antigüedad',()=>{const xs=[{prioridad:'MEDIA',fechaReporte:'2026-01-02'},{prioridad:'ALTA',fechaReporte:'2026-01-03'},{prioridad:'ALTA',fechaReporte:'2026-01-01'},{prioridad:'BAJA',fechaReporte:'2025-01-01'}];assert.deepEqual(ticketsParaTomar(xs).map(x=>x.fechaReporte),['2026-01-01','2026-01-03','2026-01-02']);});
test('cuenta abiertos propios y elegibles',()=>{assert.deepEqual(contarIndicadores([{prioridad:'ALTA',estado:'PENDIENTE',asignadoA:null},{prioridad:'BAJA',estado:'EN_REVISION',asignadoA:'u1'},{prioridad:'MEDIA',estado:'CERRADO',asignadoA:null}],'u1'),{paraTomar:1,propios:1});});
test('mantenciones abiertas sin tomar o donde participa el soporte',()=>{const xs=[{columna:'SIN_TOMAR',asignados:[]},{columna:'EN_CURSO',asignados:[{usuarioId:'u1'}]},{columna:'EN_CURSO',asignados:[{usuarioId:'u2'}]},{columna:'COMPLETAS',asignados:[]}];assert.equal(mantencionesPendientes(xs,'u1').length,2);});
test('preferencia inválida y primera visita usan Mi día',()=>{assert.equal(leerPreferenciaMiDia(null),'mi-dia');assert.equal(leerPreferenciaMiDia('otra'),'mi-dia');assert.equal(leerPreferenciaMiDia('mapa'),'mapa');});
