-- Columna real para distinguir los avisos de sistema de los mensajes humanos
-- del chat de tickets. Antes se reconocian por el texto (`esComentarioDeSistema`
-- en apps/web/src/lib/tickets/chat.ts); esa heuristica se replica aqui una sola
-- vez para marcar lo ya guardado, y queda de respaldo en el cliente si el campo
-- no viene.
ALTER TABLE "ComentarioTicket" ADD COLUMN "esSistema" BOOLEAN NOT NULL DEFAULT false;

UPDATE "ComentarioTicket"
SET "esSistema" = true
WHERE
  lower(trim(mensaje)) LIKE '[cancelacion]%'
  OR lower(trim(mensaje)) LIKE '[cancelación]%'
  OR lower(trim(mensaje)) LIKE '[edicion]%'
  OR lower(trim(mensaje)) LIKE '[edición]%'
  OR lower(trim(mensaje)) LIKE '[reapertura]%'
  OR lower(trim(mensaje)) LIKE '[cierre]%'
  OR trim(mensaje) ~* '\stom[oó] este ticket\.$'
  OR trim(mensaje) ~* '\sliber[oó] este ticket\.$';
