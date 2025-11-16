import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';
import { prisma } from '@/lib/prisma';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

// GET /api/auditoria - Obtener logs de auditoría
export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    // Solo administradores pueden ver la auditoría
    if (!session || !session.user || (session.user as any).rol !== 'ADMIN') {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 403, headers: corsHeaders }
      );
    }

    const { searchParams } = new URL(req.url);

    // Parámetros de paginación
    const pagina = parseInt(searchParams.get('pagina') || '1');
    const limite = parseInt(searchParams.get('limite') || '50');
    const skip = (pagina - 1) * limite;

    // Parámetros de filtro
    const filtroAccion = searchParams.get('accion');
    const filtroEntidad = searchParams.get('entidad');
    const filtroUsuario = searchParams.get('usuario');
    const filtroFechaInicio = searchParams.get('fechaInicio');
    const filtroFechaFin = searchParams.get('fechaFin');

    // Construir filtros WHERE
    const where: any = {};

    if (filtroAccion) {
      where.accion = {
        contains: filtroAccion,
        mode: 'insensitive',
      };
    }

    if (filtroEntidad) {
      where.entidad = {
        contains: filtroEntidad,
        mode: 'insensitive',
      };
    }

    if (filtroUsuario) {
      where.usuarioNombre = {
        contains: filtroUsuario,
        mode: 'insensitive',
      };
    }

    if (filtroFechaInicio || filtroFechaFin) {
      where.createdAt = {};
      if (filtroFechaInicio) {
        where.createdAt.gte = new Date(filtroFechaInicio);
      }
      if (filtroFechaFin) {
        const fechaFin = new Date(filtroFechaFin);
        fechaFin.setHours(23, 59, 59, 999);
        where.createdAt.lte = fechaFin;
      }
    }

    // Obtener logs con paginación
    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limite,
      }),
      prisma.auditLog.count({ where }),
    ]);

    const totalPaginas = Math.ceil(total / limite);

    return NextResponse.json(
      {
        logs,
        total,
        pagina,
        limite,
        totalPaginas,
      },
      { headers: corsHeaders }
    );
  } catch (error) {
    console.error('Error al obtener logs de auditoría:', error);
    return NextResponse.json(
      { error: 'Error al obtener los registros de auditoría' },
      { status: 500, headers: corsHeaders }
    );
  }
}

// POST /api/auditoria - Crear un registro de auditoría
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      accion,
      entidad,
      entidadId,
      usuarioId,
      usuarioNombre,
      usuarioTipo,
      descripcion,
      metadata,
    } = body;

    // Validación básica
    if (!accion || !entidad || !descripcion) {
      return NextResponse.json(
        { error: 'Faltan campos requeridos: accion, entidad, descripcion' },
        { status: 400, headers: corsHeaders }
      );
    }

    // Obtener IP y User-Agent del request
    const ipAddress = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || null;
    const userAgent = req.headers.get('user-agent') || null;

    // Crear registro de auditoría
    const auditLog = await prisma.auditLog.create({
      data: {
        accion,
        entidad,
        entidadId: entidadId ? String(entidadId) : null,
        usuarioId: usuarioId ? String(usuarioId) : null,
        usuarioNombre,
        usuarioTipo,
        descripcion,
        metadata: metadata || null,
        ipAddress,
        userAgent,
      },
    });

    return NextResponse.json(auditLog, { headers: corsHeaders });
  } catch (error) {
    console.error('Error al crear registro de auditoría:', error);
    return NextResponse.json(
      { error: 'Error al crear el registro de auditoría' },
      { status: 500, headers: corsHeaders }
    );
  }
}
