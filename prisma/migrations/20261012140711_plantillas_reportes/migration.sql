-- Plantillas de reporte por institución (RF045). Solo agrega: ningún modelo
-- existente cambia de forma. `prisma migrate diff` también propone soltar
-- "EventDelivery_pushDeviceId_status_idx" y el default de
-- "PushDevice"."appVersion": eso es deriva previa entre el schema y las
-- migraciones ya versionadas, ajena a este ticket (ver la misma nota en
-- 20261011120000_registro_mantenciones), y se dejó fuera a propósito.

-- CreateEnum
CREATE TYPE "TipoReportePlantilla" AS ENUM ('TICKETS', 'HISTORIAL_EQUIPOS');

-- CreateEnum
CREATE TYPE "OrientacionReportePdf" AS ENUM ('VERTICAL', 'HORIZONTAL');

-- CreateTable
CREATE TABLE "tenant_report_templates" (
    "tenantId" TEXT NOT NULL,
    "tipo" "TipoReportePlantilla" NOT NULL,
    "titulo" TEXT NOT NULL,
    "encabezadoTexto" TEXT,
    "pieTexto" TEXT,
    "mostrarLogo" BOOLEAN NOT NULL DEFAULT true,
    "columnas" TEXT[],
    "orientacion" "OrientacionReportePdf" NOT NULL DEFAULT 'VERTICAL',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_report_templates_pkey" PRIMARY KEY ("tenantId","tipo")
);

-- AddForeignKey
ALTER TABLE "tenant_report_templates" ADD CONSTRAINT "tenant_report_templates_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
