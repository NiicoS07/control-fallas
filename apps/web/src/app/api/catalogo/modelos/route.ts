import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

function n(v: string | null) {
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}

// GET /api/catalogo/modelos?marcaId=1&tipoId=2&search=...
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const marcaId = n(searchParams.get("marcaId"));
  const tipoId = n(searchParams.get("tipoId"));
  const search = (searchParams.get("search") || "").trim();

  if (!marcaId || !tipoId) {
    return NextResponse.json({ error: "marcaId y tipoId son requeridos" }, { status: 400 });
  }

  const modelos = await prisma.modelo.findMany({
    where: {
      marcaId,
      tipoId,
      ...(search ? { nombre: { contains: search, mode: "insensitive" } } : {}),
    },
    select: { id: true, nombre: true },
    orderBy: { nombre: "asc" },
  });

  return NextResponse.json(modelos);
}

// POST /api/catalogo/modelos  { nombre, marcaId, tipoId }
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const nombre = String(body?.nombre || "").trim();
  const marcaId = Number(body?.marcaId) || null;
  const tipoId = Number(body?.tipoId) || null;

  if (!nombre) return NextResponse.json({ error: "nombre requerido" }, { status: 400 });
  if (nombre.length > 50) {
    return NextResponse.json({ error: "máximo 50 caracteres" }, { status: 400 });
  }
  if (!marcaId || !tipoId) {
    return NextResponse.json({ error: "marcaId y tipoId requeridos" }, { status: 400 });
  }

  const modelo = await prisma.modelo.upsert({
    where: { nombre_marcaId_tipoId: { nombre, marcaId, tipoId } },
    update: {},
    create: { nombre, marcaId, tipoId },
    select: { id: true, nombre: true },
  });

  // asegurar vínculo MarcaTipo
  await prisma.marcaTipo.upsert({
    where: { marcaId_tipoId: { marcaId, tipoId } },
    update: {},
    create: { marcaId, tipoId },
  });

  return NextResponse.json(modelo);
}
