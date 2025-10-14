import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
export const dynamic = "force-dynamic";

// ✅ PUT /api/aulas/[id] → actualizar aula
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  try {
    const body = await req.json();
    const { nombre, numero, pisoId } = body as {
      nombre?: string;
      numero?: string | null;
      pisoId?: number | null;
    };

    const data: any = {};
    if (nombre !== undefined) data.nombre = nombre;
    if (numero !== undefined) data.numero = numero;

    if (pisoId === null) {
      data.pisoId = null;
    } else if (typeof pisoId === "number") {
      const pisoExiste = await prisma.piso.findUnique({ where: { id: pisoId } });
      if (!pisoExiste) {
        return NextResponse.json(
          { error: `El piso ${pisoId} no existe` },
          { status: 400 }
        );
      }
      data.pisoId = pisoId;
    }

    const aulaActualizada = await prisma.aula.update({
      where: { id: Number(params.id) },
      data,
      include: { piso: { select: { id: true, nombre: true } } },
    });

    return NextResponse.json(aulaActualizada, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Error al actualizar aula:", error);
    return NextResponse.json(
      { error: "Error al actualizar aula" },
      { status: 500 }
    );
  }
}

// ✅ DELETE /api/aulas/[id]
export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  try {
    await prisma.aula.delete({
      where: { id: Number(params.id) },
    });

    return NextResponse.json({ message: "Aula eliminada" }, { status: 200 });
  } catch (error) {
    console.error("Error al eliminar aula:", error);
    return NextResponse.json(
      { error: "Error al eliminar aula" },
      { status: 500 }
    );
  }
}
