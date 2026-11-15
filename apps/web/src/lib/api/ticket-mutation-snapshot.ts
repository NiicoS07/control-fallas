import type { Prisma } from '@prisma/client';

// Only response hydration: the command's writes, events and legacy fields
// stay unchanged. Clients can apply the committed aggregates without waiting
// for their own realtime event or re-fetching the entire ticket list.
export function ticketMutationSnapshot(
  tx: Prisma.TransactionClient,
  tenantId: string,
  ticketId: number,
) {
  return tx.ticket.findUniqueOrThrow({
    where: { tenantId_id: { tenantId, id: ticketId } },
    include: {
      asignaciones: true,
      mantencionesDerivadas: true,
      categoriaMantencion: true,
      comentarios: { orderBy: { createdAt: 'desc' } },
      reaperturas: { orderBy: { fechaReapertura: 'asc' } },
      itemsEquipo: {
        include: {
          equipo: { include: { tipo: true, marca: true, modelo: true } },
          tipoFalla: true,
          fallasDerivadas: {
            select: { id: true, version: true, titulo: true, estado: true, fechaReporte: true },
            orderBy: { id: 'desc' },
          },
        },
      },
    },
  });
}
