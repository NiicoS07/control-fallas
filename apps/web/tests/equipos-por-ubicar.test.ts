import assert from "node:assert/strict";
import { describe,it } from "node:test";
import { filtrarEquiposPorUbicar,motivoUbicacionEquipo } from "../src/lib/equipos-por-ubicar";
const layout=[[{type:"ESTUDIANTE",equipoId:2}]];
describe("equipos por ubicar",()=>{
 it("clasifica equipos sin laboratorio y fuera del plano; ignora bajas",()=>{
  const layouts=new Map([[4,layout]]);
  assert.equal(motivoUbicacionEquipo({id:1},layouts),"SIN_LABORATORIO");
  assert.equal(motivoUbicacionEquipo({id:3,laboratorioId:4},layouts),"FUERA_DEL_PLANO");
  assert.equal(motivoUbicacionEquipo({id:2,laboratorioId:4},layouts),null);
  assert.equal(motivoUbicacionEquipo({id:5,estadoOperativo:"DADO_BAJA"},layouts),null);
 });
 it("aplica filtros de motivo, laboratorio y código",()=>{
  const items=[{id:1,codigoQR:"pc-01",motivo:"SIN_LABORATORIO" as const,laboratorioId:null},{id:2,codigoQR:"pc-02",motivo:"FUERA_DEL_PLANO" as const,laboratorioId:4}];
  assert.equal(filtrarEquiposPorUbicar(items,"TODOS","","pc").length,2);
  assert.equal(filtrarEquiposPorUbicar(items,"FUERA_DEL_PLANO",""," ").length,1);
  assert.equal(filtrarEquiposPorUbicar(items,"TODOS","4","")[0].id,2);
  assert.equal(filtrarEquiposPorUbicar(items,"TODOS","","01")[0].id,1);
 });
});
