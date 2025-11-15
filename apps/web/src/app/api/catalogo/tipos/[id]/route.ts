import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

function n(v: string | null) {
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}

// PUT /api/catalogo/tipos/:id
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const id = n(params.id);
  if (!id) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  const body = await req.json().catch(() => ({}));
  const data: any = {};

  if (typeof body?.nombre === "string") {
    const nombre = body.nombre.trim();
    if (!nombre) return NextResponse.json({ error: "nombre requerido" }, { status: 400 });
    if (nombre.length > 20) return NextResponse.json({ error: "máximo 20 caracteres" }, { status: 400 });
    data.nombre = nombre;
  }

  if (typeof body?.icono === "string") {
    data.icono = body.icono;
  }

  ["allowLaboratorio", "allowAula", "allowSinUbicacion", "allowRolDocente"].forEach((k) => {
    if (typeof body?.[k] === "boolean") data[k] = body[k];
  });

  if ("maxPorLaboratorio" in body) {
    const v = body.maxPorLaboratorio;
    data.maxPorLaboratorio = Number.isInteger(v) && v > 0 ? v : null;   // ✅ 1 = único, null = sin límite
  }
  if ("maxPorAula" in body) {
    const v = body.maxPorAula;
    data.maxPorAula = Number.isInteger(v) && v > 0 ? v : null;          // ✅
  }

  try {
    const out = await prisma.tipoEquipo.update({
      where: { id },
      data,
      select: {
        id: true,
        nombre: true,
        icono: true,
        allowLaboratorio: true,
        allowAula: true,
        allowSinUbicacion: true,
        allowRolDocente: true,
        maxPorLaboratorio: true,
        maxPorAula: true,
      },
    });
    return NextResponse.json(out);
  } catch {
    return NextResponse.json({ error: "no encontrado" }, { status: 404 });
  }
}


// DELETE /api/catalogo/tipos/:id
export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  const id = n(params.id);
  if (!id) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  // bloquear si tiene equipos, modelos o vínculos MarcaTipo
  const [equipos, modelos, vinculos] = await Promise.all([
    prisma.equipo.count({ where: { tipoId: id } }),
    prisma.modelo.count({ where: { tipoId: id } }),
    prisma.marcaTipo.count({ where: { tipoId: id } }),
  ]);

  if (equipos || modelos || vinculos) {
    return NextResponse.json(
      { error: "No se puede borrar: existen referencias (equipos/modelos/marcas)." },
      { status: 409 }
    );
  }

  try {
    await prisma.tipoEquipo.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "no encontrado" }, { status: 404 });
  }
}
