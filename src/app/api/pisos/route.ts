import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";

// GET /api/pisos → lista todos los pisos
export async function GET() {
  const pisos = await prisma.piso.findMany({
    include: { casillas: true },
  });
  return NextResponse.json(pisos);
}

// POST /api/pisos → crea un nuevo piso
export async function POST(req: Request) {
  const data = await req.json();
  const piso = await prisma.piso.create({
    data: {
      nombre: data.nombre,
      casillas: {
        create: data.casillas.map((c: any) => ({
          numero: c.numero,
          tipo: c.tipo,
          estado: c.estado,
          sala: c.sala,
          issues: c.issues ? JSON.stringify(c.issues) : null,
        })),
      },
    },
  });
  return NextResponse.json(piso);
}
