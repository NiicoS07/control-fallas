/*
  Warnings:

  - You are about to drop the column `issues` on the `Casilla` table. All the data in the column will be lost.
  - You are about to drop the column `pisoId` on the `Casilla` table. All the data in the column will be lost.
  - You are about to drop the column `sala` on the `Casilla` table. All the data in the column will be lost.
  - You are about to drop the column `tipo` on the `Casilla` table. All the data in the column will be lost.
  - Added the required column `laboratorioId` to the `Casilla` table without a default value. This is not possible if the table is not empty.
  - Added the required column `updatedAt` to the `Piso` table without a default value. This is not possible if the table is not empty.

*/
-- DropForeignKey
ALTER TABLE "public"."Casilla" DROP CONSTRAINT "Casilla_pisoId_fkey";

-- AlterTable
ALTER TABLE "Casilla" DROP COLUMN "issues",
DROP COLUMN "pisoId",
DROP COLUMN "sala",
DROP COLUMN "tipo",
ADD COLUMN     "columna" INTEGER,
ADD COLUMN     "fila" INTEGER,
ADD COLUMN     "laboratorioId" INTEGER NOT NULL;

-- AlterTable
ALTER TABLE "Piso" ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "descripcion" TEXT,
ADD COLUMN     "layoutJson" JSONB,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL;

-- CreateTable
CREATE TABLE "Laboratorio" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "numero" TEXT,
    "pisoId" INTEGER NOT NULL,
    "layoutJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Laboratorio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Equipo" (
    "id" SERIAL NOT NULL,
    "codigoQR" TEXT,
    "tipo" TEXT NOT NULL,
    "marca" TEXT,
    "modelo" TEXT,
    "estado" TEXT,
    "descripcion" TEXT,
    "casillaId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Equipo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TipoPreset" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,

    CONSTRAINT "TipoPreset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Preset" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "tipoId" INTEGER NOT NULL,
    "estructura" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Preset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Equipo_codigoQR_key" ON "Equipo"("codigoQR");

-- CreateIndex
CREATE UNIQUE INDEX "Equipo_casillaId_key" ON "Equipo"("casillaId");

-- CreateIndex
CREATE UNIQUE INDEX "TipoPreset_nombre_key" ON "TipoPreset"("nombre");

-- AddForeignKey
ALTER TABLE "Laboratorio" ADD CONSTRAINT "Laboratorio_pisoId_fkey" FOREIGN KEY ("pisoId") REFERENCES "Piso"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Casilla" ADD CONSTRAINT "Casilla_laboratorioId_fkey" FOREIGN KEY ("laboratorioId") REFERENCES "Laboratorio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_casillaId_fkey" FOREIGN KEY ("casillaId") REFERENCES "Casilla"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Preset" ADD CONSTRAINT "Preset_tipoId_fkey" FOREIGN KEY ("tipoId") REFERENCES "TipoPreset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
