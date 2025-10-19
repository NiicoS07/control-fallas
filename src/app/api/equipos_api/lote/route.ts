import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { EstadoEquipo, RolEquipo } from "@prisma/client";
import { generarCodigoQR } from "@/lib/qr";

export async function POST(req: Request) {
  try {
    const data = await req.json();
    const { tipoId, marcaId, modeloId, cantidad, estado, rolDocente, ubicacion, generarQR } = data;

    if (!tipoId || !cantidad || cantidad < 1)
      return NextResponse.json({ error: "tipoId y cantidad requeridos" }, { status: 400 });

    // Traemos el tipo, con sus reglas
    const tipo = await prisma.tipoEquipo.findUnique({
      where: { id: Number(tipoId) },
      select: {
        id: true,
        allowLaboratorio: true,
        allowAula: true,
        allowRolDocente: true,
        maxPorLaboratorio: true,
        maxPorAula: true,
      },
    });
    if (!tipo) return NextResponse.json({ error: "Tipo no encontrado" }, { status: 404 });

    const lab = ubicacion?.laboratorioId ? Number(ubicacion.laboratorioId) : null;
    const aula = ubicacion?.aulaId ? Number(ubicacion.aulaId) : null;

    if (aula && !tipo.allowAula) return NextResponse.json({ error: "Este tipo no puede asignarse a aulas" }, { status: 400 });
    if (lab && !tipo.allowLaboratorio) return NextResponse.json({ error: "Este tipo no puede asignarse a laboratorios" }, { status: 400 });
    if (lab && aula) return NextResponse.json({ error: "laboratorioId y aulaId no pueden coexistir" }, { status: 400 });

    // 🔒 Reglas de cupo: si es único por ubicación y el lote > 1, bloquear si viene ubicación
    if (cantidad > 1 && lab && (tipo.maxPorLaboratorio ?? null) === 1) {
      return NextResponse.json(
        { error: "Este tipo permite máximo 1 por laboratorio. Registra de a 1 o deja sin ubicación en el lote." },
        { status: 400 }
      );
    }
    if (cantidad > 1 && aula && (tipo.maxPorAula ?? null) === 1) {
      return NextResponse.json(
        { error: "Este tipo permite máximo 1 por aula. Registra de a 1 o deja sin ubicación en el lote." },
        { status: 400 }
      );
    }

    // Ejecutamos en transacción para evitar carreras
    const result = await prisma.$transaction(async (tx) => {
      // Si hay ubicación y hay cupo limitado, validamos contra existentes
      if (lab && (tipo.maxPorLaboratorio ?? null)) {
        const existentesLab = await tx.equipo.count({ where: { tipoId: tipo.id, laboratorioId: lab } });
        if (existentesLab + cantidad > (tipo.maxPorLaboratorio as number)) {
          throw new Error("Cupo excedido en laboratorio: ya existe(n) equipo(s) de este tipo asignado(s).");
        }
      }
      if (aula && (tipo.maxPorAula ?? null)) {
        const existentesAula = await tx.equipo.count({ where: { tipoId: tipo.id, aulaId: aula } });
        if (existentesAula + cantidad > (tipo.maxPorAula as number)) {
          throw new Error("Cupo excedido en aula: ya existe(n) equipo(s) de este tipo asignado(s).");
        }
      }

      const lote = await tx.loteRegistro.create({
        data: { etiqueta: `L-${Date.now().toString(36).toUpperCase()}` },
      });

      const creados = [];
      for (let i = 0; i < cantidad; i++) {
        const rol: RolEquipo | null = tipo.allowRolDocente
          ? (rolDocente && i === 0 ? RolEquipo.DOCENTE : RolEquipo.ESTUDIANTE) // si el tipo lo permite
          : null; // si no, no marcamos rol

        const estadoFinal = estado ?? EstadoEquipo.INACTIVO;

        const equipo = await tx.equipo.create({
          data: {
            tipoId: tipo.id,
            marcaId: marcaId ?? null,
            modeloId: modeloId ?? null,
            estado: estadoFinal,
            rol,
            laboratorioId: lab ?? null,
            aulaId: aula ?? null,
            codigoQR: generarQR ? generarCodigoQR() : null,
            loteId: lote.id,
          },
        });
        creados.push(equipo);

        // Registrar en historial la creación del equipo
        try {
          await tx.historialEquipo.create({
            data: {
              equipoId: equipo.id,
              accion: "CREADO",
              detalle: `Equipo creado en lote ${lote.etiqueta} con estado ${estadoFinal}`,
              estadoNuevo: estadoFinal,
              laboratorioNuevoId: lab,
              aulaNuevoId: aula,
            },
          });
        } catch (historialError) {
          console.error("Error al registrar creación en historial:", historialError);
          // No fallar la operación si falla el historial
        }
      }

      return { lote, creados };
    });

    return NextResponse.json(result);
  } catch (err: any) {
    console.error("Error lote:", err);
    return NextResponse.json({ error: err.message || "Error al registrar lote" }, { status: 500 });
  }
}
