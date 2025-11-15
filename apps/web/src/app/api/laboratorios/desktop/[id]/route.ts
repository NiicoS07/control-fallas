import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decode } from 'next-auth/jwt';

// Configuración de headers CORS para Desktop app
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// OPTIONS - Manejar preflight requests
export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

// GET /api/laboratorios/desktop/:id
// Endpoint optimizado para Desktop app - retorna el laboratorio con layout completo y datos de equipos
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    // Verificar token JWT de Desktop
    const authHeader = req.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Token de autenticación requerido' },
        { status: 401, headers: corsHeaders }
      );
    }

    const token = authHeader.substring(7); // Remover "Bearer "

    // Verificar el token JWT
    const decoded = await decode({
      token: token,
      secret: process.env.NEXTAUTH_SECRET!,
    });

    if (!decoded) {
      return NextResponse.json(
        { error: 'Token inválido o expirado' },
        { status: 401, headers: corsHeaders }
      );
    }

    const resolvedParams = params instanceof Promise ? await params : params;
    const labId = Number(resolvedParams.id);

    if (!labId || isNaN(labId)) {
      return NextResponse.json(
        { error: 'ID de laboratorio inválido' },
        { status: 400, headers: corsHeaders }
      );
    }

    // Buscar el laboratorio con su layout
    const laboratorio = await prisma.laboratorio.findUnique({
      where: { id: labId },
      select: {
        id: true,
        nombre: true,
        numero: true,
        layoutJson: true,
        pisoId: true,
        piso: {
          select: {
            id: true,
            nombre: true,
          },
        },
      },
    });

    if (!laboratorio) {
      return NextResponse.json(
        { error: 'Laboratorio no encontrado' },
        { status: 404, headers: corsHeaders }
      );
    }

    // Si no hay layout, devolver el laboratorio sin equipos en el layout
    if (!laboratorio.layoutJson || !Array.isArray(laboratorio.layoutJson)) {
      return NextResponse.json({
        ...laboratorio,
        layoutJson: [],
      }, { headers: corsHeaders });
    }

    // Obtener todos los equipos del laboratorio (excluir DADO_BAJA)
    const equipos = await prisma.equipo.findMany({
      where: {
        laboratorioId: labId,
        estadoOperativo: {
          not: 'DADO_BAJA'
        }
      },
      select: {
        id: true,
        codigoQR: true,
        estadoOperativo: true,
        estadoTecnico: true,
        rol: true,
        tipo: { select: { nombre: true, icono: true } },
        marca: { select: { nombre: true } },
        modelo: { select: { nombre: true } },
        credencialDocente: {
          select: {
            id: true,
            username: true,
          },
        },
      },
    });

    // Crear un mapa de equipos por ID para búsqueda rápida
    const equiposMap = new Map(equipos.map((e) => [e.id, e]));

    // Enriquecer el layout con los datos completos de los equipos
    // Solo incluir equipos que existan en el mapa (es decir, que estén activos)
    const layoutEnriquecido = (laboratorio.layoutJson as any[][]).map((fila) =>
      fila.map((celda) => {
        if (celda && celda.equipoId) {
          // Si el equipo está en el mapa, incluirlo
          if (equiposMap.has(celda.equipoId)) {
            return {
              ...celda,
              equipo: equiposMap.get(celda.equipoId),
            };
          }
          // Si el equipo NO está en el mapa (fue dado de baja), limpiar la celda
          return {
            ...celda,
            equipoId: undefined,
            equipo: undefined,
          };
        }
        return celda;
      })
    );

    return NextResponse.json({
      ...laboratorio,
      layoutJson: layoutEnriquecido,
      equipos, // También enviamos la lista completa por si acaso
    }, { headers: corsHeaders });
  } catch (error) {
    console.error('Error en GET /api/laboratorios/desktop/[id]:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500, headers: corsHeaders }
    );
  }
}
