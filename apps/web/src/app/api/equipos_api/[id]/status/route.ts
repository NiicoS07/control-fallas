import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decode } from 'next-auth/jwt';
import {
  validarCambioEstadoOperativo,
  ErrorValidacionEquipo
} from '@/lib/validaciones-equipo';
import { EstadoOperativo, EstadoTecnico } from '@prisma/client';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'PATCH, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// OPTIONS handler for CORS preflight
export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

// PATCH /api/equipos_api/[id]/status - Actualizar estado operativo o técnico del equipo
export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    // Verificar token JWT
    const authHeader = req.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Token de autenticación requerido' },
        { status: 401, headers: corsHeaders }
      );
    }

    const token = authHeader.substring(7);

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

    const equipoId = parseInt(params.id);
    const body = await req.json();
    const { estadoOperativo, estadoTecnico } = body;

    if (!estadoOperativo && !estadoTecnico) {
      return NextResponse.json(
        { error: 'Debe especificar estadoOperativo o estadoTecnico' },
        { status: 400, headers: corsHeaders }
      );
    }

    // Buscar el equipo actual
    const equipoActual = await prisma.equipo.findUnique({
      where: { id: equipoId },
    });

    if (!equipoActual) {
      return NextResponse.json(
        { error: 'Equipo no encontrado' },
        { status: 404, headers: corsHeaders }
      );
    }

    const nombreUsuario = typeof decoded.name === 'string' ? decoded.name :
                         typeof decoded.username === 'string' ? decoded.username :
                         'técnico';

    // Preparar datos de actualización
    const dataToUpdate: {
      estadoOperativo?: EstadoOperativo;
      estadoTecnico?: EstadoTecnico;
    } = {};

    // Validar y actualizar estado operativo si se proporciona
    if (estadoOperativo) {
      try {
        validarCambioEstadoOperativo(
          equipoActual.estadoOperativo,
          estadoOperativo,
          equipoActual.estadoTecnico
        );
        dataToUpdate.estadoOperativo = estadoOperativo;
      } catch (error) {
        if (error instanceof ErrorValidacionEquipo) {
          return NextResponse.json(
            { error: error.message },
            { status: 400, headers: corsHeaders }
          );
        }
        throw error;
      }
    }

    // Actualizar estado técnico si se proporciona
    if (estadoTecnico) {
      dataToUpdate.estadoTecnico = estadoTecnico;
    }

    // Actualizar el equipo
    const equipoActualizado = await prisma.equipo.update({
      where: { id: equipoId },
      data: dataToUpdate,
    });

    // Crear entrada en el historial del equipo
    if (estadoOperativo && equipoActual.estadoOperativo !== estadoOperativo) {
      await prisma.historialEquipo.create({
        data: {
          equipoId,
          accion: 'CAMBIO_ESTADO_OPERATIVO',
          detalle: `Estado operativo cambiado de ${equipoActual.estadoOperativo} a ${estadoOperativo} por ${nombreUsuario}`,
          responsable: nombreUsuario,
          estadoOperativoAnterior: equipoActual.estadoOperativo,
          estadoOperativoNuevo: estadoOperativo,
        },
      });
    }

    if (estadoTecnico && equipoActual.estadoTecnico !== estadoTecnico) {
      await prisma.historialEquipo.create({
        data: {
          equipoId,
          accion: 'CAMBIO_ESTADO_TECNICO',
          detalle: `Estado técnico cambiado de ${equipoActual.estadoTecnico} a ${estadoTecnico} por ${nombreUsuario}`,
          responsable: nombreUsuario,
          estadoTecnicoAnterior: equipoActual.estadoTecnico,
          estadoTecnicoNuevo: estadoTecnico,
        },
      });
    }

    // Emitir evento de actualización para sincronización en tiempo real
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('equipos-updated', {
        type: 'equipment-status-changed',
        equipoId,
        estadoOperativoAnterior: equipoActual.estadoOperativo,
        estadoOperativoNuevo: estadoOperativo || equipoActual.estadoOperativo,
        estadoTecnicoAnterior: equipoActual.estadoTecnico,
        estadoTecnicoNuevo: estadoTecnico || equipoActual.estadoTecnico,
      });
      console.log('📢 Evento publicado: equipment-status-changed', equipoId);
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    return NextResponse.json(
      {
        success: true,
        equipo: equipoActualizado,
      },
      { headers: corsHeaders }
    );
  } catch (error) {
    console.error('Error al actualizar estado del equipo:', error);
    return NextResponse.json(
      { error: 'Error al actualizar estado del equipo' },
      { status: 500, headers: corsHeaders }
    );
  }
}
