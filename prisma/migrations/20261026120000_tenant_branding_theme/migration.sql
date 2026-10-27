-- AlterTable: personalización por elemento del tema (ticket tema-base).
-- Nullable y sin default: una institución sin fila "theme" sigue derivando
-- todo de primaryColor/accentColor/secondaryColor, igual que hoy.
ALTER TABLE "tenant_brandings" ADD COLUMN "theme" JSONB;
