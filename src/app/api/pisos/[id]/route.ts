import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// ✅ Obtener un piso por ID
export async function GET(
  req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const piso = await prisma.piso.findUnique({
      where: { id: Number(params.id) },
      include: { laboratorios: true },
    });

    if (!piso) {
      return NextResponse.json({ error: "Piso no encontrado" }, { status: 404 });
    }

    return NextResponse.json(piso);
  } catch (error) {
    console.error("Error al obtener piso:", error);
    return NextResponse.json({ error: "Error al obtener piso" }, { status: 500 });
  }
}

// ✅ Actualizar piso
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  try {
    const pisoId = Number(params.id);
    const { layoutJson } = await req.json();

    if (!layoutJson) {
      return NextResponse.json({ error: "Falta layoutJson" }, { status: 400 });
    }

    // 🧹 Limpiar el laboratorio de otros pisos antes de guardar
    const labsEnNuevoLayout = new Set<number>();
    layoutJson.forEach((fila: any[]) => {
      fila.forEach((c) => {
        if (c.labId) labsEnNuevoLayout.add(c.labId);
      });
    });

    // Buscar otros pisos que contengan esos labs y limpiarlos
    const otrosPisos = await prisma.piso.findMany({
      where: { NOT: { id: pisoId } },
      select: { id: true, layoutJson: true },
    });

    for (const otro of otrosPisos) {
      if (otro.layoutJson) {
        const nuevoLayout = (otro.layoutJson as any[][]).map((fila) =>
          fila.map((c) =>
            labsEnNuevoLayout.has(c.labId)
              ? { ...c, labId: null, labNombre: null }
              : c
          )
        );
        await prisma.piso.update({
          where: { id: otro.id },
          data: { layoutJson: nuevoLayout },
        });
      }
    }

    // Guardar layout nuevo del piso actual
    const pisoActualizado = await prisma.piso.update({
      where: { id: pisoId },
      data: { layoutJson },
    });

    return NextResponse.json(pisoActualizado);
  } catch (error) {
    console.error("Error al actualizar piso:", error);
    return NextResponse.json(
      { error: "Error al actualizar piso" },
      { status: 500 }
    );
  }
}


// ✅ Eliminar piso
export async function DELETE(
  req: Request,
  { params }: { params: { id: string } }
) {
  try {
    await prisma.piso.delete({ where: { id: Number(params.id) } });
    return NextResponse.json({ message: "Piso eliminado correctamente" });
  } catch (error) {
    console.error("Error al eliminar piso:", error);
    return NextResponse.json({ error: "Error al eliminar piso" }, { status: 500 });
  }
}
