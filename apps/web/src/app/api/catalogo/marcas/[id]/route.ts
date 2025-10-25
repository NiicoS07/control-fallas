import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

function n(v: string | null) {
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}

// PUT /api/catalogo/marcas/:id  { nombre? }
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const id = n(params.id);
  if (!id) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  const body = await req.json().catch(() => ({}));
  const data: any = {};

  if (typeof body?.nombre === "string") {
    const nombre = body.nombre.trim();
    if (!nombre) return NextResponse.json({ error: "nombre requerido" }, { status: 400 });
    if (nombre.length > 20) {
      return NextResponse.json({ error: "máximo 20 caracteres" }, { status: 400 });
    }
    data.nombre = nombre;
  }

  try {
    const out = await prisma.marca.update({
      where: { id },
      data,
      select: { id: true, nombre: true },
    });
    return NextResponse.json(out);
  } catch {
    return NextResponse.json({ error: "no encontrado" }, { status: 404 });
  }
}

// DELETE /api/catalogo/marcas/:id
export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  const id = n(params.id);
  if (!id) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  // bloquear si hay modelos/equipos
  const [equipos, modelos] = await Promise.all([
    prisma.equipo.count({ where: { marcaId: id } }),
    prisma.modelo.count({ where: { marcaId: id } }),
  ]);

  if (equipos || modelos) {
    return NextResponse.json(
      { error: "No se puede borrar: hay equipos o modelos asociados." },
      { status: 409 }
    );
  }

  // eliminar vínculos MarcaTipo residuales
  await prisma.marcaTipo.deleteMany({ where: { marcaId: id } });

  try {
    await prisma.marca.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "no encontrado" }, { status: 404 });
  }
}
