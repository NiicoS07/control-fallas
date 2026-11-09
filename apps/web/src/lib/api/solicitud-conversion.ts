import type { Prisma } from "@prisma/client";
import { ApiError } from "./rest";

/** Una conversión termina definitivamente el trabajo del origen, aun si la
 * mantención se cancela o alguien altera el estado del origen por otra vía.
 * Llamar después de authorize: el tenant ajeno sigue respondiendo 404. */
export async function assertSolicitudNoConvertida(
  tx: Prisma.TransactionClient,
  ticket: { id: number; tenantId: string; tipo: string },
): Promise<void> {
  if (ticket.tipo !== "SOLICITUD") return;
  const derivada = await tx.ticket.findFirst({
    where: { tenantId: ticket.tenantId, solicitudOrigenId: ticket.id },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  if (derivada)
    throw new ApiError(
      409,
      "CONFLICT",
      `Esta solicitud se convirtió en la mantención #${derivada.id}`,
      {
        mantencionId: derivada.id,
        mantencionUrl: `/mantenciones/programadas/${derivada.id}`,
      },
    );
}
