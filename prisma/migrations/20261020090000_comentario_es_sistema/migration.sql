-- Columna real para distinguir los avisos de sistema de los mensajes humanos
-- del chat de tickets. Antes se reconocian por el texto (`esComentarioDeSistema`
-- en apps/web/src/lib/tickets/chat.ts); esa heuristica se replica aqui una sola
-- vez para marcar lo ya guardado, y queda de respaldo en el cliente si el campo
-- no viene.
ALTER TABLE "ComentarioTicket" ADD COLUMN "esSistema" BOOLEAN NOT NULL DEFAULT false;

-- `trim()` sin argumentos solo quita espacios, no tabs ni saltos de linea;
-- `String.prototype.trim()` en JS si los quita. `regexp_replace` con la clase
-- `\s` replica eso, para que un mensaje historico con un '\n' o '\t' antes del
-- prefijo clasifique igual que la heuristica TS (hallazgo 1 de la revision fria).
UPDATE "ComentarioTicket"
SET "esSistema" = true
WHERE
  lower(regexp_replace(mensaje, '^\s+|\s+$', '', 'g')) LIKE '[cancelacion]%'
  OR lower(regexp_replace(mensaje, '^\s+|\s+$', '', 'g')) LIKE '[cancelación]%'
  OR lower(regexp_replace(mensaje, '^\s+|\s+$', '', 'g')) LIKE '[edicion]%'
  OR lower(regexp_replace(mensaje, '^\s+|\s+$', '', 'g')) LIKE '[edición]%'
  OR lower(regexp_replace(mensaje, '^\s+|\s+$', '', 'g')) LIKE '[reapertura]%'
  OR lower(regexp_replace(mensaje, '^\s+|\s+$', '', 'g')) LIKE '[cierre]%'
  OR regexp_replace(mensaje, '^\s+|\s+$', '', 'g') ~* '\stom[oó] este ticket\.$'
  OR regexp_replace(mensaje, '^\s+|\s+$', '', 'g') ~* '\sliber[oó] este ticket\.$';
