-- Registro interno de mantenciones (RF040/RF042). Solo agrega: ningún
-- modelo existente cambia de forma, así que corre sobre una base con datos.
-- `prisma migrate diff` también propone soltar
-- "EventDelivery_pushDeviceId_status_idx" y el default de
-- "PushDevice"."appVersion": eso es deriva previa entre el schema y las
-- migraciones ya versionadas, ajena a este ticket, y se dejó fuera a propósito.

-- CreateEnum
CREATE TYPE "ClaseMantencion" AS ENUM ('MANTENCION', 'REPARACION', 'MEJORA');

-- AlterEnum
ALTER TYPE "AggregateType" ADD VALUE 'MAINTENANCE';

-- AlterEnum
ALTER TYPE "DomainEventType" ADD VALUE 'MaintenanceChanged';

-- CreateTable
CREATE TABLE "CategoriaMantencion" (
    "tenantId" TEXT NOT NULL DEFAULT 'tenant_default',
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CategoriaMantencion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistroMantencion" (
    "tenantId" TEXT NOT NULL DEFAULT 'tenant_default',
    "id" SERIAL NOT NULL,
    "categoriaId" INTEGER NOT NULL,
    "laboratorioId" INTEGER NOT NULL,
    "equipoId" INTEGER,
    "clase" "ClaseMantencion" NOT NULL,
    "descripcion" TEXT NOT NULL,
    "fechaRealizacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "autorId" TEXT NOT NULL,
    "autorNombre" TEXT NOT NULL,
    "ticketId" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegistroMantencion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CategoriaMantencion_tenantId_activo_idx" ON "CategoriaMantencion"("tenantId", "activo");

-- CreateIndex
CREATE UNIQUE INDEX "CategoriaMantencion_tenantId_id_key" ON "CategoriaMantencion"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CategoriaMantencion_tenantId_nombre_key" ON "CategoriaMantencion"("tenantId", "nombre");

-- CreateIndex
CREATE INDEX "RegistroMantencion_tenantId_laboratorioId_idx" ON "RegistroMantencion"("tenantId", "laboratorioId");

-- CreateIndex
CREATE INDEX "RegistroMantencion_tenantId_equipoId_idx" ON "RegistroMantencion"("tenantId", "equipoId");

-- CreateIndex
CREATE INDEX "RegistroMantencion_tenantId_fechaRealizacion_idx" ON "RegistroMantencion"("tenantId", "fechaRealizacion");

-- CreateIndex
CREATE INDEX "RegistroMantencion_tenantId_categoriaId_idx" ON "RegistroMantencion"("tenantId", "categoriaId");

-- CreateIndex
CREATE INDEX "RegistroMantencion_tenantId_clase_idx" ON "RegistroMantencion"("tenantId", "clase");

-- CreateIndex
CREATE INDEX "RegistroMantencion_tenantId_autorId_idx" ON "RegistroMantencion"("tenantId", "autorId");

-- CreateIndex
CREATE INDEX "RegistroMantencion_tenantId_ticketId_idx" ON "RegistroMantencion"("tenantId", "ticketId");

-- CreateIndex
CREATE UNIQUE INDEX "RegistroMantencion_tenantId_id_key" ON "RegistroMantencion"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "CategoriaMantencion" ADD CONSTRAINT "CategoriaMantencion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistroMantencion" ADD CONSTRAINT "RegistroMantencion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistroMantencion" ADD CONSTRAINT "RegistroMantencion_tenantId_categoriaId_fkey" FOREIGN KEY ("tenantId", "categoriaId") REFERENCES "CategoriaMantencion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistroMantencion" ADD CONSTRAINT "RegistroMantencion_tenantId_laboratorioId_fkey" FOREIGN KEY ("tenantId", "laboratorioId") REFERENCES "Laboratorio"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistroMantencion" ADD CONSTRAINT "RegistroMantencion_tenantId_equipoId_fkey" FOREIGN KEY ("tenantId", "equipoId") REFERENCES "Equipo"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

