import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// GET /api/catalogo/all - Obtener todo el catálogo en una sola llamada
export async function GET() {
  try {
    // Cargar todos los tipos de equipo
    const tipos = await prisma.tipoEquipo.findMany({
      select: {
        id: true,
        nombre: true,
        icono: true,
        allowLaboratorio: true,
        allowAula: true,
        allowSinUbicacion: true,
        allowRolDocente: true,
        maxPorLaboratorio: true,
        maxPorAula: true,
      },
      orderBy: { nombre: "asc" },
    });

    // Cargar todas las marcas con sus vínculos a tipos
    const marcasTipos = await prisma.marcaTipo.findMany({
      select: {
        marcaId: true,
        tipoId: true,
        marca: {
          select: {
            id: true,
            nombre: true,
          },
        },
      },
      orderBy: {
        marca: {
          nombre: "asc",
        },
      },
    });

    // Cargar todos los modelos
    const modelos = await prisma.modelo.findMany({
      select: {
        id: true,
        nombre: true,
        marcaId: true,
        tipoId: true,
      },
      orderBy: { nombre: "asc" },
    });

    // Organizar marcas por tipo
    const marcasPorTipo: Record<number, Array<{ id: number; nombre: string }>> = {};
    marcasTipos.forEach((mt) => {
      if (!marcasPorTipo[mt.tipoId]) {
        marcasPorTipo[mt.tipoId] = [];
      }
      marcasPorTipo[mt.tipoId].push(mt.marca);
    });

    // Organizar modelos por marca y tipo
    const modelosPorMarcaTipo: Record<string, Array<{ id: number; nombre: string }>> = {};
    modelos.forEach((modelo) => {
      const key = `${modelo.marcaId}-${modelo.tipoId}`;
      if (!modelosPorMarcaTipo[key]) {
        modelosPorMarcaTipo[key] = [];
      }
      modelosPorMarcaTipo[key].push({
        id: modelo.id,
        nombre: modelo.nombre,
      });
    });

    return NextResponse.json({
      tipos,
      marcasPorTipo,
      modelosPorMarcaTipo,
    });
  } catch (error) {
    console.error("Error loading catalog:", error);
    return NextResponse.json(
      { error: "Error al cargar el catálogo" },
      { status: 500 }
    );
  }
}
