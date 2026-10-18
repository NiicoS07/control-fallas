-- Plantillas de correo por tenant (RF046). Solo agrega: ningun modelo
-- existente cambia de forma. `prisma migrate diff` tambien propone soltar
-- "EventDelivery_pushDeviceId_status_idx" y el default de
-- "PushDevice"."appVersion": esa es la misma deriva previa entre el schema y
-- las migraciones ya versionadas senalada en 20261011120000_registro_mantenciones,
-- ajena a este ticket, y se deja fuera a proposito.

-- AlterTable
ALTER TABLE "AuthMailDelivery" ADD COLUMN     "mailContentSnapshot" JSONB;

-- CreateTable
CREATE TABLE "tenant_mail_templates" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "template" "AuthMailTemplate" NOT NULL,
    "subject" TEXT NOT NULL,
    "greeting" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "buttonText" TEXT NOT NULL,
    "footer" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_mail_templates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tenant_mail_templates_tenantId_template_key" ON "tenant_mail_templates"("tenantId", "template");

-- AddForeignKey
ALTER TABLE "tenant_mail_templates" ADD CONSTRAINT "tenant_mail_templates_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
