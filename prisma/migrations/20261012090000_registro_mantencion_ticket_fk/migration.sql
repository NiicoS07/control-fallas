-- Migración aditiva: ahora que RF039 (Ticket) y el registro de mantenciones
-- (RF040) conviven, `RegistroMantencion.ticketId` gana su FK. `SetNull`
-- porque borrar el ticket no debe borrar el registro: el trabajo ya se hizo
-- y queda anotado, sólo pierde el enlace al reporte.
-- AddForeignKey
ALTER TABLE "RegistroMantencion" ADD CONSTRAINT "RegistroMantencion_tenantId_ticketId_fkey" FOREIGN KEY ("tenantId", "ticketId") REFERENCES "Ticket"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;
