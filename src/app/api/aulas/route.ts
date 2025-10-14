import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
export const dynamic = "force-dynamic";

// ✅ GET: obtener todas las aulas
export async function GET() {
  try {
    const aulas = await prisma.aula.findMany({
      include: { piso: { select: { id: true, nombre: true } } },
      orderBy: { id: "asc" },
    });
    return NextResponse.json(aulas, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Error al obtener aulas:", error);
    return NextResponse.json(
      { error: "Error al obtener aulas" },
      { status: 500 }
    );
  }
}

// ✅ POST: crear aula sin piso asignado
export async function POST(req: Request) {
  try {
    const { nombre, numero } = await req.json();

    if (!nombre) {
      return NextResponse.json(
        { error: "El campo 'nombre' es obligatorio." },
        { status: 400 }
      );
    }

    const nuevaAula = await prisma.aula.create({
      data: {
        nombre,
        numero: numero || null,
        pisoId: null,
      },
    });

    return NextResponse.json(nuevaAula, { status: 201 });
  } catch (error: any) {
    console.error("Error al crear aula:", error);
    return NextResponse.json(
      { error: error.message || "Error al crear aula" },
      { status: 500 }
    );
  }
}
