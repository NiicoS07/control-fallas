import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

export const dynamic = "force-dynamic";

// GET /api/pisos/[id]  → obtener un piso (sin caché)
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const pisoId = Number(params.id);
  if (!Number.isFinite(pisoId)) {
    return NextResponse.json({ error: "ID inválido" }, { status: 400 });
  }

  try {
    const piso = await prisma.piso.findUnique({
      where: { id: pisoId },
      include: {
        laboratorios: {
          select: { id: true, nombre: true, numero: true, layoutJson: true },
        },
      },
    });

    if (!piso) {
      return NextResponse.json({ error: "Piso no encontrado" }, { status: 404 });
    }

    return NextResponse.json(piso, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("GET piso error:", err);
    return NextResponse.json({ error: "Error al obtener piso" }, { status: 500 });
  }
}

// PUT /api/pisos/[id]  → actualizar nombre/descripcion/layoutJson
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const pisoId = Number(params.id);
  if (!Number.isFinite(pisoId)) {
    return NextResponse.json({ error: "ID inválido" }, { status: 400 });
  }

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    // cuerpo vacío también es válido si no cambias nada, pero devolvemos 400
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const data: any = {};
  if (body.nombre !== undefined) data.nombre = String(body.nombre);
  if (body.descripcion !== undefined) {
    const d = String(body.descripcion).trim();
    data.descripcion = d.length ? d : null; // guarda null si viene vacío
  }
  if (body.layoutJson !== undefined) data.layoutJson = body.layoutJson;

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "Nada para actualizar" }, { status: 400 });
  }

  try {
    // Verifica existencia (para devolver 404 en vez de 500)
    const existente = await prisma.piso.findUnique({ where: { id: pisoId } });
    if (!existente) {
      return NextResponse.json({ error: "Piso no encontrado" }, { status: 404 });
    }

    const pisoActualizado = await prisma.piso.update({
      where: { id: pisoId },
      data,
      include: {
        laboratorios: {
          select: { id: true, nombre: true, numero: true, layoutJson: true },
        },
      },
    });

    return NextResponse.json(pisoActualizado);
  } catch (err) {
    console.error("PUT piso error:", err);
    return NextResponse.json({ error: "Error al actualizar piso" }, { status: 500 });
  }
}

// DELETE /api/pisos/[id]
export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const pisoId = Number(params.id);
  if (!Number.isFinite(pisoId)) {
    return NextResponse.json({ error: "ID inválido" }, { status: 400 });
  }

  try {
    await prisma.piso.delete({ where: { id: pisoId } });
    return NextResponse.json({ message: "Piso eliminado" });
  } catch (err: any) {
    // Prisma lanza P2025 si no existe
    if (err?.code === "P2025") {
      return NextResponse.json({ error: "Piso no encontrado" }, { status: 404 });
    }
    console.error("DELETE piso error:", err);
    return NextResponse.json({ error: "Error al eliminar piso" }, { status: 500 });
  }
}
