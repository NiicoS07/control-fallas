-- CreateTable
CREATE TABLE "Piso" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "nombre" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "Casilla" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "numero" INTEGER,
    "tipo" TEXT NOT NULL,
    "estado" TEXT,
    "issues" TEXT,
    "sala" TEXT,
    "pisoId" INTEGER NOT NULL,
    CONSTRAINT "Casilla_pisoId_fkey" FOREIGN KEY ("pisoId") REFERENCES "Piso" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
