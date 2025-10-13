import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// ✅ Obtener un piso por ID
export async function GET(
  _req: Request,
  { params }: { params: { id: string } }
) {
  const id = Number(params.id);
  if (isNaN(id))
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });

  try {
    const piso = await prisma.piso.findUnique({
      where: { id },
      include: {
        laboratorios: {
          select: { id: true, nombre: true, numero: true, layoutJson: true },
        },
      },
    });

    if (!piso)
      return NextResponse.json({ error: "Piso no encontrado." }, { status: 404 });

    return NextResponse.json(piso);
  } catch (error) {
    console.error("Error al obtener piso:", error);
    return NextResponse.json(
      { error: "Error al obtener piso" },
      { status: 500 }
    );
  }
}

// ✅ Actualizar piso (admite actualizaciones parciales)
export async function PUT(
  req: Request,
  { params }: { params: { id: string } }
) {
  const id = Number(params.id);
  if (isNaN(id))
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });

  try {
    const body = await req.json();

    // 🔹 validación básica
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Cuerpo inválido." }, { status: 400 });
    }

    // 🔹 construir dinámicamente los campos a actualizar
    const data: any = {};

    if (body.nombre) data.nombre = body.nombre;
    if (body.descripcion !== undefined) data.descripcion = body.descripcion;
    if (body.numero !== undefined) data.numero = Number(body.numero);
    if (body.tipo !== undefined) {
      const tipoValido = ["LABORATORIO", "AULA"];
      if (!tipoValido.includes(body.tipo)) {
        return NextResponse.json(
          { error: "Tipo de piso inválido." },
          { status: 400 }
        );
      }
      data.tipo = body.tipo;
    }

    // 🔹 soportar layouts o datos en JSON
    if (body.layoutJson !== undefined) data.layoutJson = body.layoutJson;

    // 🔹 si no hay nada para actualizar, error
    if (Object.keys(data).length === 0) {
      return NextResponse.json(
        { error: "No se proporcionaron campos válidos para actualizar." },
        { status: 400 }
      );
    }

    const piso = await prisma.piso.update({
      where: { id },
      data,
    });

    return NextResponse.json(piso);
  } catch (error) {
    console.error("Error al actualizar piso:", error);
    return NextResponse.json(
      { error: "Error al actualizar piso" },
      { status: 500 }
    );
  }
}

// ✅ Eliminar un piso
export async function DELETE(
  _req: Request,
  { params }: { params: { id: string } }
) {
  const id = Number(params.id);
  if (isNaN(id))
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });

  try {
    await prisma.piso.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Error al eliminar piso:", error);
    return NextResponse.json(
      { error: "Error al eliminar piso" },
      { status: 500 }
    );
  }
}
