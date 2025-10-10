import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

export const dynamic = "force-dynamic";

// ✅ Obtener todos los pisos (SIN caché)
export async function GET() {
  try {
    const pisos = await prisma.piso.findMany({
      include: {
        laboratorios: {
          select: { id: true, nombre: true, numero: true, layoutJson: true },
        },
      },
      orderBy: { id: "asc" },
    });

    // 👇 Evitar caché
    return NextResponse.json(pisos, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Error al obtener pisos:", error);
    return NextResponse.json({ error: "Error al obtener pisos" }, { status: 500 });
  }
}

// ✅ Crear nuevo piso
export async function POST(req: Request) {
  try {
    const { nombre, descripcion } = await req.json();

    if (!nombre) {
      return NextResponse.json(
        { error: "El campo 'nombre' es obligatorio." },
        { status: 400 }
      );
    }

    const nuevoPiso = await prisma.piso.create({
      data: { nombre, descripcion },
    });

    return NextResponse.json(nuevoPiso, { status: 201 });
  } catch (error) {
    console.error("Error al crear piso:", error);
    return NextResponse.json({ error: "Error al crear piso" }, { status: 500 });
  }
}
