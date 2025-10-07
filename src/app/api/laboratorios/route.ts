import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// ✅ GET: obtener laboratorios
export async function GET() {
  try {
    const labs = await prisma.laboratorio.findMany({
      include: {
        piso: { select: { id: true, nombre: true } },
      },
      orderBy: { id: "asc" },
    });
    return NextResponse.json(labs);
  } catch (error) {
    console.error("Error al obtener laboratorios:", error);
    return NextResponse.json(
      { error: "Error al obtener laboratorios" },
      { status: 500 }
    );
  }
}

// ✅ POST: crear laboratorio sin piso
export async function POST(req: Request) {
  try {
    const { nombre, numero } = await req.json();

    console.log("Body recibido:", { nombre, numero }); // 👈 agrega esto para verificar

    if (!nombre) {
      return NextResponse.json(
        { error: "El campo 'nombre' es obligatorio." },
        { status: 400 }
      );
    }

    const nuevoLab = await prisma.laboratorio.create({
      data: {
        nombre,
        numero: numero || null,
        pisoId: null, // ✅ sin asignar
      },
    });

    return NextResponse.json(nuevoLab, { status: 201 });
  } catch (error: any) {
    console.error("Error al crear laboratorio:", error);
    return NextResponse.json(
      { error: error.message || "Error al crear laboratorio" },
      { status: 500 }
    );
  }
}
