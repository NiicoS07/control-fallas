import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

function n(v: string | null) {
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}

// GET /api/catalogo/marcas?tipoId=1&search=hp
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const tipoId = n(searchParams.get("tipoId"));
  const search = (searchParams.get("search") || "").trim();

  const where: any = {};
  if (search) where.nombre = { contains: search, mode: "insensitive" };

  // Si viene tipoId, listar marcas asociadas a ese tipo (por MarcaTipo o por Modelo con ese tipo)
  if (tipoId) {
    where.OR = [
      { tipos: { some: { tipoId } } },
      { modelos: { some: { tipoId } } },
    ];
  }

  const marcas = await prisma.marca.findMany({
    where,
    select: { id: true, nombre: true },
    orderBy: { nombre: "asc" },
  });

  return NextResponse.json(marcas);
}

// POST /api/catalogo/marcas  { nombre, tipoId }
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const nombre = String(body?.nombre || "").trim();
  const tipoId = Number(body?.tipoId) || null;

  if (!nombre) return NextResponse.json({ error: "nombre requerido" }, { status: 400 });
  if (nombre.length > 20) {
    return NextResponse.json({ error: "máximo 20 caracteres" }, { status: 400 });
  }
  if (!tipoId) return NextResponse.json({ error: "tipoId requerido" }, { status: 400 });

  const marca = await prisma.marca.upsert({
    where: { nombre },
    update: {},
    create: { nombre },
    select: { id: true, nombre: true },
  });

  // asegurar vínculo Marca <-> Tipo
  await prisma.marcaTipo.upsert({
    where: { marcaId_tipoId: { marcaId: marca.id, tipoId } },
    update: {},
    create: { marcaId: marca.id, tipoId },
  });

  return NextResponse.json(marca);
}
