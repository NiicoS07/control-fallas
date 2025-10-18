import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// util simple para slug opcional
function toSlug(s: string) {
  return s
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
}

// GET /api/catalogo/tipos
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const search = (searchParams.get("search") || "").trim();

  const tipos = await prisma.tipoEquipo.findMany({
    where: search ? { nombre: { contains: search, mode: "insensitive" } } : undefined,
    select: {
      id: true,
      nombre: true,
      slug: true,
      allowLaboratorio: true,
      allowAula: true,
      allowSinUbicacion: true,
      allowRolDocente: true,            
      maxPorLaboratorio: true,         
      maxPorAula: true,                 
    },
    orderBy: { nombre: "asc" },
  });

  return NextResponse.json(tipos);
}

function posIntOrNull(v: any) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// POST /api/catalogo/tipos
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const nombre = String(body?.nombre || "").trim();
  if (!nombre) return NextResponse.json({ error: "nombre requerido" }, { status: 400 });
  if (nombre.length > 20) return NextResponse.json({ error: "máximo 20 caracteres" }, { status: 400 });

  const tipo = await prisma.tipoEquipo.create({
    data: {
      nombre,
      slug: toSlug(nombre),
      allowLaboratorio: body?.allowLaboratorio ?? true,
      allowAula: body?.allowAula ?? false,
      allowSinUbicacion: body?.allowSinUbicacion ?? true,
      allowRolDocente: !!body?.allowRolDocente,                    
      maxPorLaboratorio: posIntOrNull(body?.maxPorLaboratorio),    
      maxPorAula: posIntOrNull(body?.maxPorAula),                  
    },
    select: { id: true, nombre: true },
  });

  return NextResponse.json(tipo);
}
