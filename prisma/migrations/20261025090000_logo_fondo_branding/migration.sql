-- AlterTable: fondo opcional detrás del logo (ticket fondo-logo-branding).
-- Apagado y blanco por defecto: instituciones ya publicadas no cambian de aspecto.
ALTER TABLE "tenant_brandings" ADD COLUMN "logoFondoActivo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "tenant_brandings" ADD COLUMN "logoFondoColor" TEXT NOT NULL DEFAULT '#FFFFFF';
