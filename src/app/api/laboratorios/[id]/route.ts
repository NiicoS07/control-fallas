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


// ✅ PUT: actualizar laboratorio
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  try {
    const body = await req.json();
    const { nombre, numero, pisoId } = body;

    const labActualizado = await prisma.laboratorio.update({
      where: { id: Number(params.id) },
      data: {
        nombre,
        numero,
        pisoId: pisoId ?? null, // 👈 permite null si se desasigna
      },
    });

    return NextResponse.json(labActualizado);
  } catch (error) {
    console.error("Error al actualizar laboratorio:", error);
    return NextResponse.json({ error: "Error al actualizar laboratorio" }, { status: 500 });
  }
}

// ✅ Eliminar laboratorio
export async function DELETE(
  req: Request,
  { params }: { params: { id: string } }
) {
  try {
    await prisma.laboratorio.delete({ where: { id: Number(params.id) } });
    return NextResponse.json({
      message: "Laboratorio eliminado correctamente",
    });
  } catch (error) {
    console.error("Error al eliminar laboratorio:", error);
    return NextResponse.json(
      { error: "Error al eliminar laboratorio" },
      { status: 500 }
    );
  }
}

// ✅ POST: crear nuevo laboratorio
export async function POST(req: Request) {
  try {
    const { nombre, numero } = await req.json();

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
        pisoId: null, // 👈 sin piso asignado al crear
      },
    });

    return NextResponse.json(nuevoLab, { status: 201 });
  } catch (error) {
    console.error("Error al crear laboratorio:", error);
    return NextResponse.json(
      { error: "Error al crear laboratorio" },
      { status: 500 }
    );
  }
}
