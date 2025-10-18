import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { EstadoEquipo, RolEquipo } from "@prisma/client";

function toNum(v: any) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// PUT /api/equipos_api/:id
// Body acepta: { descripcion?, estado?, rol?(null o enum), tipoId?, marcaId?, modeloId?, laboratorioId?, aulaId? }
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const id = toNum(params.id);
  if (!id) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  const b = await req.json().catch(() => ({}));
  const data: any = {};

  if ("descripcion" in b) data.descripcion = b.descripcion ?? null;

  if (b?.estado && Object.values(EstadoEquipo).includes(b.estado as EstadoEquipo)) {
    data.estado = b.estado as EstadoEquipo;
  }

  if ("rol" in b) {
    if (b.rol === null) data.rol = null;
    else if (Object.values(RolEquipo).includes(b.rol as RolEquipo)) {
      data.rol = b.rol as RolEquipo;
    }
  }

  if (b?.tipoId) data.tipoId = toNum(b.tipoId);
  if ("marcaId" in b) data.marcaId = b.marcaId ? toNum(b.marcaId) : null;
  if ("modeloId" in b) data.modeloId = b.modeloId ? toNum(b.modeloId) : null;

  if ("laboratorioId" in b || "aulaId" in b) {
    const lab = "laboratorioId" in b ? toNum(b.laboratorioId) : undefined;
    const aula = "aulaId" in b ? toNum(b.aulaId) : undefined;
    if (lab && aula) {
      return NextResponse.json(
        { error: "laboratorioId y aulaId no pueden estar presentes a la vez" },
        { status: 400 }
      );
    }
    if ("laboratorioId" in b) data.laboratorioId = lab ?? null;
    if ("aulaId" in b) data.aulaId = aula ?? null;
  }

  try {
    const out = await prisma.equipo.update({ where: { id }, data });
    return NextResponse.json(out);
  } catch {
    return NextResponse.json({ error: "no encontrado" }, { status: 404 });
  }
}

// DELETE /api/equipos_api/:id
export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  const id = toNum(params.id);
  if (!id) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  try {
    await prisma.equipo.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "no encontrado" }, { status: 404 });
  }
}
