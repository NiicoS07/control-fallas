import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

function n(v: string | null) {
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}

// PUT /api/catalogo/modelos/:id  { nombre }
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const id = n(params.id);
  if (!id) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  const body = await req.json().catch(() => ({}));
  const nombre = String(body?.nombre || "").trim();
  if (!nombre) return NextResponse.json({ error: "nombre requerido" }, { status: 400 });
  if (nombre.length > 50) {
    return NextResponse.json({ error: "máximo 50 caracteres" }, { status: 400 });
  }

  // evitar duplicados dentro de la misma (marcaId, tipoId)
  const current = await prisma.modelo.findUnique({ where: { id }, select: { marcaId: true, tipoId: true } });
  if (!current) return NextResponse.json({ error: "no encontrado" }, { status: 404 });

  const dup = await prisma.modelo.findFirst({
    where: { nombre, marcaId: current.marcaId, tipoId: current.tipoId, NOT: { id } },
    select: { id: true },
  });
  if (dup) {
    return NextResponse.json({ error: "ya existe un modelo con ese nombre en esta marca/tipo" }, { status: 409 });
  }

  const out = await prisma.modelo.update({
    where: { id },
    data: { nombre },
    select: { id: true, nombre: true },
  });
  return NextResponse.json(out);
}

// DELETE /api/catalogo/modelos/:id
export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  const id = n(params.id);
  if (!id) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  const usados = await prisma.equipo.count({ where: { modeloId: id } });
  if (usados) {
    return NextResponse.json(
      { error: "No se puede borrar: hay equipos asociados." },
      { status: 409 }
    );
  }

  try {
    await prisma.modelo.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "no encontrado" }, { status: 404 });
  }
}
