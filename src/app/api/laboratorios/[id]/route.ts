import { NextResponse } from "next/server";
import { PrismaClient, Prisma } from "@prisma/client";

const prisma = new PrismaClient();

export const dynamic = "force-dynamic";

// ✅ GET /api/pisos/[id]  → obtener un piso por id (SIN caché)
export async function GET(
  _req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const pisoId = Number(params.id);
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

    // 👇 Evitar caché
    return NextResponse.json(piso, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Error al obtener piso:", error);
    return NextResponse.json({ error: "Error al obtener piso" }, { status: 500 });
  }
}


// ✅ PUT /api/laboratorios/[id]  → actualizar laboratorio (nombre, numero, pisoId)
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  try {
    const body = await req.json();
    const { nombre, numero, pisoId } = body as {
      nombre?: string;
      numero?: string | null;
      pisoId?: number | null; // puede venir null, number o undefined
    };

    const data: any = {};
    if (nombre !== undefined) data.nombre = nombre;
    if (numero !== undefined) data.numero = numero;

    if (pisoId === null) {
      // desasignar piso
      data.pisoId = null;
    } else if (typeof pisoId === "number") {
      // (opcional) valida que exista el piso antes de asignar
      const pisoExiste = await prisma.piso.findUnique({ where: { id: pisoId } });
      if (!pisoExiste) {
        return NextResponse.json(
          { error: `El piso ${pisoId} no existe` },
          { status: 400 }
        );
      }
      // asignar piso
      data.pisoId = pisoId; // o data.piso = { connect: { id: pisoId } }
    }
    // si pisoId viene undefined, no tocamos la relación

    const labActualizado = await prisma.laboratorio.update({
      where: { id: Number(params.id) },
      data,
      include: { piso: { select: { id: true, nombre: true } } },
    });

    return NextResponse.json(labActualizado, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Error al actualizar laboratorio:", error);
    return NextResponse.json(
      { error: "Error al actualizar laboratorio" },
      { status: 500 }
    );
  }
}
