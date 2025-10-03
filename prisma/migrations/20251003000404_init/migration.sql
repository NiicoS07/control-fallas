-- CreateTable
CREATE TABLE "Piso" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,

    CONSTRAINT "Piso_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Casilla" (
    "id" SERIAL NOT NULL,
    "numero" INTEGER,
    "tipo" TEXT NOT NULL,
    "estado" TEXT,
    "issues" TEXT,
    "sala" TEXT,
    "pisoId" INTEGER NOT NULL,

    CONSTRAINT "Casilla_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "Casilla" ADD CONSTRAINT "Casilla_pisoId_fkey" FOREIGN KEY ("pisoId") REFERENCES "Piso"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
