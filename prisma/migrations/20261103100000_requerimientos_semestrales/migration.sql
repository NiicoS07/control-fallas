-- Requerimientos semestrales: campañas, respuestas por espacio y líneas.
-- Solo agrega: ningún modelo existente cambia de forma, así que corre sobre
-- una base con datos. `prisma migrate diff` también propone soltar
-- "EventDelivery_pushDeviceId_status_idx" y el default de
-- "PushDevice"."appVersion": eso es deriva previa entre el schema y las
-- migraciones ya versionadas, ajena a este ticket, y se dejó fuera a propósito
-- (igual que en 20261011120000_registro_mantenciones).

-- CreateEnum
CREATE TYPE "EstadoCampanaRequerimientos" AS ENUM ('BORRADOR', 'ABIERTA', 'CERRADA');

-- CreateEnum
CREATE TYPE "EstadoRespuestaRequerimientos" AS ENUM ('PENDIENTE', 'CARGADA');

-- CreateEnum
CREATE TYPE "TipoRequerimiento" AS ENUM ('SOFTWARE', 'HARDWARE', 'OTRO');

-- CreateEnum
CREATE TYPE "PrioridadRequerimiento" AS ENUM ('BAJA', 'MEDIA', 'ALTA');

-- AlterEnum
ALTER TYPE "AggregateType" ADD VALUE 'REQUIREMENT';

-- AlterEnum
ALTER TYPE "DomainEventType" ADD VALUE 'RequirementChanged';

-- CreateTable
CREATE TABLE "CampanaRequerimientos" (
    "tenantId" TEXT NOT NULL DEFAULT 'tenant_default',
    "id" SERIAL NOT NULL,
    "periodo" TEXT NOT NULL,
    "estado" "EstadoCampanaRequerimientos" NOT NULL DEFAULT 'BORRADOR',
    "fechaApertura" TIMESTAMP(3) NOT NULL,
    "fechaLimite" TIMESTAMP(3) NOT NULL,
    "fechaCierre" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CampanaRequerimientos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RespuestaRequerimientos" (
    "tenantId" TEXT NOT NULL DEFAULT 'tenant_default',
    "id" SERIAL NOT NULL,
    "campanaId" INTEGER NOT NULL,
    "laboratorioId" INTEGER,
    "aulaId" INTEGER,
    "estado" "EstadoRespuestaRequerimientos" NOT NULL DEFAULT 'PENDIENTE',
    "cargadaPor" TEXT,
    "cargadaPorNombre" TEXT,
    "cargadaEn" TIMESTAMP(3),
    "observaciones" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RespuestaRequerimientos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LineaRequerimiento" (
    "tenantId" TEXT NOT NULL DEFAULT 'tenant_default',
    "id" SERIAL NOT NULL,
    "respuestaId" INTEGER NOT NULL,
    "tipo" "TipoRequerimiento" NOT NULL,
    "descripcion" TEXT NOT NULL,
    "versionPedida" TEXT,
    "cantidad" INTEGER NOT NULL DEFAULT 1,
    "prioridad" "PrioridadRequerimiento" NOT NULL DEFAULT 'MEDIA',
    "orden" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LineaRequerimiento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CampanaRequerimientos_tenantId_estado_idx" ON "CampanaRequerimientos"("tenantId", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "CampanaRequerimientos_tenantId_id_key" ON "CampanaRequerimientos"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CampanaRequerimientos_tenantId_periodo_key" ON "CampanaRequerimientos"("tenantId", "periodo");

-- CreateIndex
CREATE INDEX "RespuestaRequerimientos_tenantId_campanaId_estado_idx" ON "RespuestaRequerimientos"("tenantId", "campanaId", "estado");

-- CreateIndex
CREATE INDEX "RespuestaRequerimientos_tenantId_laboratorioId_idx" ON "RespuestaRequerimientos"("tenantId", "laboratorioId");

-- CreateIndex
CREATE INDEX "RespuestaRequerimientos_tenantId_aulaId_idx" ON "RespuestaRequerimientos"("tenantId", "aulaId");

-- CreateIndex
CREATE UNIQUE INDEX "RespuestaRequerimientos_tenantId_id_key" ON "RespuestaRequerimientos"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RespuestaRequerimientos_tenantId_campanaId_laboratorioId_key" ON "RespuestaRequerimientos"("tenantId", "campanaId", "laboratorioId");

-- CreateIndex
CREATE UNIQUE INDEX "RespuestaRequerimientos_tenantId_campanaId_aulaId_key" ON "RespuestaRequerimientos"("tenantId", "campanaId", "aulaId");

-- CreateIndex
CREATE INDEX "LineaRequerimiento_tenantId_respuestaId_idx" ON "LineaRequerimiento"("tenantId", "respuestaId");

-- CreateIndex
CREATE INDEX "LineaRequerimiento_tenantId_tipo_idx" ON "LineaRequerimiento"("tenantId", "tipo");

-- CreateIndex
CREATE UNIQUE INDEX "LineaRequerimiento_tenantId_id_key" ON "LineaRequerimiento"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "CampanaRequerimientos" ADD CONSTRAINT "CampanaRequerimientos_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RespuestaRequerimientos" ADD CONSTRAINT "RespuestaRequerimientos_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RespuestaRequerimientos" ADD CONSTRAINT "RespuestaRequerimientos_tenantId_campanaId_fkey" FOREIGN KEY ("tenantId", "campanaId") REFERENCES "CampanaRequerimientos"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RespuestaRequerimientos" ADD CONSTRAINT "RespuestaRequerimientos_tenantId_laboratorioId_fkey" FOREIGN KEY ("tenantId", "laboratorioId") REFERENCES "Laboratorio"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RespuestaRequerimientos" ADD CONSTRAINT "RespuestaRequerimientos_tenantId_aulaId_fkey" FOREIGN KEY ("tenantId", "aulaId") REFERENCES "Aula"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LineaRequerimiento" ADD CONSTRAINT "LineaRequerimiento_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LineaRequerimiento" ADD CONSTRAINT "LineaRequerimiento_tenantId_respuestaId_fkey" FOREIGN KEY ("tenantId", "respuestaId") REFERENCES "RespuestaRequerimientos"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- El espacio de una respuesta es un laboratorio O un aula, nunca los dos ni
-- ninguno. Prisma no sabe expresar la exclusividad, así que va como CHECK: sin
-- esto una fila con las dos columnas en NULL se escaparía de las dos uniques
-- parciales y duplicaría la respuesta de la campaña.
ALTER TABLE "RespuestaRequerimientos" ADD CONSTRAINT "RespuestaRequerimientos_un_solo_espacio"
  CHECK (("laboratorioId" IS NOT NULL AND "aulaId" IS NULL) OR ("laboratorioId" IS NULL AND "aulaId" IS NOT NULL));

-- Una cantidad pedida es siempre al menos 1, y la fecha límite es posterior a
-- la apertura: dos invariantes que la API ya valida y que acá quedan además
-- garantizadas contra cualquier escritura directa.
ALTER TABLE "LineaRequerimiento" ADD CONSTRAINT "LineaRequerimiento_cantidad_positiva"
  CHECK ("cantidad" >= 1);

ALTER TABLE "CampanaRequerimientos" ADD CONSTRAINT "CampanaRequerimientos_limite_posterior_apertura"
  CHECK ("fechaLimite" > "fechaApertura");
