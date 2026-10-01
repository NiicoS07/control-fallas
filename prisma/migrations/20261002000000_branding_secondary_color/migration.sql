-- AlterTable: color de botones secundarios del branding por institución.
-- Se rellena con el color primario existente para que el aspecto no cambie.
ALTER TABLE "tenant_brandings" ADD COLUMN "secondaryColor" TEXT;
UPDATE "tenant_brandings" SET "secondaryColor" = "primaryColor";
ALTER TABLE "tenant_brandings" ALTER COLUMN "secondaryColor" SET NOT NULL;
