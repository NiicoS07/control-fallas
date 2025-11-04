import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decode } from 'next-auth/jwt';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const ticketId = parseInt(params.id);

    if (Number.isNaN(ticketId)) {
      return NextResponse.json(
        { error: 'ID de ticket invalido' },
        { status: 400, headers: corsHeaders }
      );
    }

    const authHeader = req.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Token de autenticacion requerido' },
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
        { error: 'Token invalido o expirado' },
        { status: 401, headers: corsHeaders }
      );
    }

    const body = await req.json();
    // Aceptar tanto 'mensaje' como 'content' para compatibilidad
    const mensaje = typeof body?.mensaje === 'string' ? body.mensaje.trim() :
                    typeof body?.content === 'string' ? body.content.trim() : '';

    if (!mensaje) {
      return NextResponse.json(
        { error: 'El comentario no puede estar vacio' },
        { status: 400, headers: corsHeaders }
      );
    }

    const autorId = typeof decoded.credencialDocenteId === 'string' ? decoded.credencialDocenteId :
                    typeof decoded.id === 'string' ? decoded.id :
                    String(decoded.id || 'desktop');
    const autorNombre = typeof decoded.username === 'string' ? decoded.username :
                       typeof decoded.name === 'string' ? decoded.name :
                       'Docente';

    const comentario = await prisma.comentarioTicket.create({
      data: {
        ticketId,
        autorId,
        autorNombre,
        autorTipo: 'DOCENTE',
        mensaje,
      },
    });

    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('equipos-updated', {
        type: 'ticket-comment',
        ticketId,
      });
    } catch (error) {
      console.warn('No se pudo notificar el comentario nuevo:', error);
    }

    return NextResponse.json(comentario, {
      status: 201,
      headers: corsHeaders,
    });
  } catch (error) {
    console.error('Error al crear comentario:', error);
    return NextResponse.json(
      { error: 'Error al crear el comentario' },
      { status: 500, headers: corsHeaders }
    );
  }
}
