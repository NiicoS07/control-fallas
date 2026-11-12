import { NextRequest } from "next/server";
import { jsonError, jsonSuccess, toApiError } from "@/lib/api/rest";
import { authorize, requireTenant } from "@/lib/auth/authorize";
import { authenticateRequest } from "@/lib/auth/session";
import { motivoUbicacionEquipo } from "@/lib/equipos-por-ubicar";
import { prisma } from "@/lib/prisma";
export const dynamic="force-dynamic";
export async function GET(req:NextRequest){try{
 const principal=await authenticateRequest(req); const tenantId=requireTenant(principal); authorize(principal,"SUPPORT_OR_ADMIN",{tenantId});
 const [equipos,laboratorios]=await Promise.all([
  prisma.equipo.findMany({where:{tenantId,estadoOperativo:{not:"DADO_BAJA"}},select:{id:true,codigoQR:true,estadoOperativo:true,laboratorioId:true,tipo:{select:{nombre:true}},marca:{select:{nombre:true}},modelo:{select:{nombre:true}}},orderBy:{codigoQR:"asc"}}),
  prisma.laboratorio.findMany({where:{tenantId},select:{id:true,nombre:true,numero:true,layoutJson:true},orderBy:{nombre:"asc"}})
 ]);
 const labs=new Map(laboratorios.map(l=>[l.id,l])); const layouts=new Map(laboratorios.map(l=>[l.id,l.layoutJson]));
 const items=equipos.flatMap(e=>{const motivo=motivoUbicacionEquipo(e,layouts); if(!motivo)return[]; const laboratorio=e.laboratorioId?labs.get(e.laboratorioId):undefined; return [{...e,laboratorio:laboratorio?{id:laboratorio.id,nombre:laboratorio.nombre,numero:laboratorio.numero}:null,motivo}];});
 return jsonSuccess({equipos:items,total:items.length,laboratorios:laboratorios.map(({id,nombre,numero})=>({id,nombre,numero}))});
}catch(error){return jsonError(toApiError(error));}}
