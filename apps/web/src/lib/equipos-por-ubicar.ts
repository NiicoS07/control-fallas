import { derivarUbicacionEquipo, parsearLayoutMiniPlano } from "@/lib/miniplano";
export type MotivoUbicacion = "SIN_LABORATORIO" | "FUERA_DEL_PLANO";
export function motivoUbicacionEquipo(equipo: { id:number; estadoOperativo?:string|null; laboratorioId?:number|null }, layoutPorLaboratorio: Map<number,unknown>): MotivoUbicacion|null {
 if(equipo.estadoOperativo === "DADO_BAJA") return null;
 if(!equipo.laboratorioId) return "SIN_LABORATORIO";
 const layout=layoutPorLaboratorio.get(equipo.laboratorioId);
 if(!parsearLayoutMiniPlano(layout).length || !derivarUbicacionEquipo(layout,equipo.id)) return "FUERA_DEL_PLANO";
 return null;
}
export function filtrarEquiposPorUbicar<T extends { codigoQR?:string|null; motivo:MotivoUbicacion; laboratorioId?:number|null }>(items:T[], filtro:MotivoUbicacion|"TODOS", laboratorioId:string, busqueda:string):T[]{
 const q=busqueda.trim().toLocaleLowerCase(); return items.filter(x=>(filtro==="TODOS"||x.motivo===filtro)&&(!laboratorioId||String(x.laboratorioId??"")===laboratorioId)&&(!q||(x.codigoQR??"").toLocaleLowerCase().includes(q)));
}
