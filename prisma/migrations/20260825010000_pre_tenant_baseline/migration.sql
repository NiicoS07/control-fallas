-- Squashed pre-tenancy baseline for the cold-reset development environment.
-- The former 2025 migrations only described an obsolete Casilla prototype and
-- could not reproduce the Prisma schema that existed before ticket 00.

-- CreateEnum
CREATE TYPE "TipoPisoEnum" AS ENUM ('LABORATORIO', 'AULA');

-- CreateEnum
CREATE TYPE "EstadoOperativo" AS ENUM ('ACTIVO', 'INACTIVO', 'DADO_BAJA');

-- CreateEnum
CREATE TYPE "EstadoTecnico" AS ENUM ('OK', 'FALLA_REPORTADA', 'EN_REPARACION', 'REPARADO');

-- CreateEnum
CREATE TYPE "RolEquipo" AS ENUM ('ESTUDIANTE', 'DOCENTE');

-- CreateEnum
CREATE TYPE "RolUsuario" AS ENUM ('ADMIN', 'SOPORTE_TECNICO');

-- CreateEnum
CREATE TYPE "EstadoTicket" AS ENUM ('PENDIENTE', 'EN_REVISION', 'REPARADO', 'CERRADO', 'CANCELADO');

-- CreateTable
CREATE TABLE "Usuario" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "rol" "RolUsuario" NOT NULL,
    "nombre" TEXT NOT NULL,
    "apellido" TEXT,
    "rut" TEXT NOT NULL,
    "telefono" TEXT NOT NULL,
    "emailVerificado" BOOLEAN NOT NULL DEFAULT false,
    "tokenVerificacion" TEXT,
    "tokenExpiracion" TIMESTAMP(3),
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "ultimoAcceso" TIMESTAMP(3),
    "creadoPor" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tokenResetPass" TEXT,
    "tokenResetExpira" TIMESTAMP(3),

    CONSTRAINT "Usuario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerAccountId" TEXT NOT NULL,
    "refresh_token" TEXT,
    "access_token" TEXT,
    "expires_at" INTEGER,
    "token_type" TEXT,
    "scope" TEXT,
    "id_token" TEXT,
    "session_state" TEXT,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "sessionToken" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expires" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CredencialDocente" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "descripcion" TEXT,
    "creadoPor" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CredencialDocente_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Piso" (
    "id" SERIAL NOT NULL,
    "numero" INTEGER NOT NULL,
    "tipo" "TipoPisoEnum" NOT NULL,
    "nombre" TEXT NOT NULL,
    "layoutJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Piso_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Laboratorio" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "numero" TEXT,
    "pisoId" INTEGER,
    "layoutJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Laboratorio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Aula" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "numero" TEXT,
    "pisoId" INTEGER,
    "layoutJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Aula_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TipoEquipo" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "slug" TEXT,
    "icono" TEXT NOT NULL DEFAULT 'monitor-speaker',
    "allowLaboratorio" BOOLEAN NOT NULL DEFAULT true,
    "allowAula" BOOLEAN NOT NULL DEFAULT false,
    "allowSinUbicacion" BOOLEAN NOT NULL DEFAULT true,
    "allowRolDocente" BOOLEAN NOT NULL DEFAULT false,
    "maxPorLaboratorio" INTEGER,
    "maxPorAula" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TipoEquipo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Marca" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Marca_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarcaTipo" (
    "id" SERIAL NOT NULL,
    "marcaId" INTEGER NOT NULL,
    "tipoId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarcaTipo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Modelo" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "marcaId" INTEGER NOT NULL,
    "tipoId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Modelo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoteRegistro" (
    "id" SERIAL NOT NULL,
    "etiqueta" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoteRegistro_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Equipo" (
    "id" SERIAL NOT NULL,
    "codigoQR" TEXT,
    "qrImpreso" BOOLEAN NOT NULL DEFAULT false,
    "qrImpresoFecha" TIMESTAMP(3),
    "tipoId" INTEGER NOT NULL,
    "rol" "RolEquipo",
    "marcaId" INTEGER,
    "modeloId" INTEGER,
    "estadoOperativo" "EstadoOperativo" NOT NULL DEFAULT 'ACTIVO',
    "estadoTecnico" "EstadoTecnico" NOT NULL DEFAULT 'OK',
    "descripcion" TEXT,
    "laboratorioId" INTEGER,
    "aulaId" INTEGER,
    "credencialDocenteId" TEXT,
    "motivoBaja" TEXT,
    "fechaBaja" TIMESTAMP(3),
    "dadoDeBajaPor" TEXT,
    "loteId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Equipo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistorialEquipo" (
    "id" SERIAL NOT NULL,
    "equipoId" INTEGER NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accion" TEXT NOT NULL,
    "detalle" TEXT,
    "responsable" TEXT,
    "laboratorioAnteriorId" INTEGER,
    "aulaAnteriorId" INTEGER,
    "laboratorioNuevoId" INTEGER,
    "aulaNuevoId" INTEGER,
    "estadoOperativoAnterior" "EstadoOperativo",
    "estadoOperativoNuevo" "EstadoOperativo",
    "estadoTecnicoAnterior" "EstadoTecnico",
    "estadoTecnicoNuevo" "EstadoTecnico",

    CONSTRAINT "HistorialEquipo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TipoFalla" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TipoFalla_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ticket" (
    "id" SERIAL NOT NULL,
    "titulo" TEXT NOT NULL,
    "descripcion" TEXT,
    "estado" "EstadoTicket" NOT NULL DEFAULT 'PENDIENTE',
    "reportadoPor" TEXT,
    "reportadoPorNombre" TEXT,
    "laboratorioId" INTEGER,
    "aulaId" INTEGER,
    "asignadoA" TEXT,
    "asignadoANombre" TEXT,
    "fechaReporte" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fechaActualizacion" TIMESTAMP(3) NOT NULL,
    "fechaCierre" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Ticket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketEquipoItem" (
    "id" SERIAL NOT NULL,
    "ticketId" INTEGER NOT NULL,
    "equipoId" INTEGER NOT NULL,
    "tipoFallaId" INTEGER,
    "descripcionFalla" TEXT NOT NULL,
    "descripcionFallaOriginal" TEXT,
    "estado" "EstadoTicket" NOT NULL DEFAULT 'PENDIENTE',
    "notasTecnico" TEXT,
    "notasTecnicoOriginal" TEXT,
    "fechaResolucion" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TicketEquipoItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ComentarioTicket" (
    "id" SERIAL NOT NULL,
    "ticketId" INTEGER NOT NULL,
    "autorId" TEXT NOT NULL,
    "autorNombre" TEXT NOT NULL,
    "autorTipo" TEXT NOT NULL,
    "mensaje" TEXT NOT NULL,
    "leido" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'sent',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ComentarioTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketReapertura" (
    "id" SERIAL NOT NULL,
    "ticketId" INTEGER NOT NULL,
    "reabiertoPor" TEXT,
    "reabiertoPorNombre" TEXT,
    "reabiertoPorTipo" TEXT,
    "motivo" TEXT NOT NULL,
    "equiposReabiertos" INTEGER[],
    "descripcionesFallas" JSONB,
    "notasTecnicasAnteriores" JSONB,
    "fechaReapertura" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketReapertura_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" SERIAL NOT NULL,
    "accion" TEXT NOT NULL,
    "entidad" TEXT NOT NULL,
    "entidadId" TEXT,
    "usuarioId" TEXT,
    "usuarioNombre" TEXT,
    "usuarioTipo" TEXT,
    "descripcion" TEXT NOT NULL,
    "metadata" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Usuario_email_key" ON "Usuario"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Usuario_rut_key" ON "Usuario"("rut");

-- CreateIndex
CREATE UNIQUE INDEX "Usuario_tokenVerificacion_key" ON "Usuario"("tokenVerificacion");

-- CreateIndex
CREATE UNIQUE INDEX "Usuario_tokenResetPass_key" ON "Usuario"("tokenResetPass");

-- CreateIndex
CREATE INDEX "Usuario_email_idx" ON "Usuario"("email");

-- CreateIndex
CREATE INDEX "Usuario_rol_idx" ON "Usuario"("rol");

-- CreateIndex
CREATE INDEX "Usuario_rut_idx" ON "Usuario"("rut");

-- CreateIndex
CREATE UNIQUE INDEX "Account_provider_providerAccountId_key" ON "Account"("provider", "providerAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "Session_sessionToken_key" ON "Session"("sessionToken");

-- CreateIndex
CREATE UNIQUE INDEX "CredencialDocente_username_key" ON "CredencialDocente"("username");

-- CreateIndex
CREATE INDEX "CredencialDocente_username_idx" ON "CredencialDocente"("username");

-- CreateIndex
CREATE INDEX "CredencialDocente_activo_idx" ON "CredencialDocente"("activo");

-- CreateIndex
CREATE UNIQUE INDEX "TipoEquipo_nombre_key" ON "TipoEquipo"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "TipoEquipo_slug_key" ON "TipoEquipo"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Marca_nombre_key" ON "Marca"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "MarcaTipo_marcaId_tipoId_key" ON "MarcaTipo"("marcaId", "tipoId");

-- CreateIndex
CREATE UNIQUE INDEX "Modelo_nombre_marcaId_tipoId_key" ON "Modelo"("nombre", "marcaId", "tipoId");

-- CreateIndex
CREATE UNIQUE INDEX "LoteRegistro_etiqueta_key" ON "LoteRegistro"("etiqueta");

-- CreateIndex
CREATE UNIQUE INDEX "Equipo_codigoQR_key" ON "Equipo"("codigoQR");

-- CreateIndex
CREATE INDEX "Equipo_tipoId_idx" ON "Equipo"("tipoId");

-- CreateIndex
CREATE INDEX "Equipo_marcaId_idx" ON "Equipo"("marcaId");

-- CreateIndex
CREATE INDEX "Equipo_modeloId_idx" ON "Equipo"("modeloId");

-- CreateIndex
CREATE INDEX "Equipo_laboratorioId_idx" ON "Equipo"("laboratorioId");

-- CreateIndex
CREATE INDEX "Equipo_aulaId_idx" ON "Equipo"("aulaId");

-- CreateIndex
CREATE INDEX "Equipo_qrImpreso_idx" ON "Equipo"("qrImpreso");

-- CreateIndex
CREATE INDEX "Equipo_credencialDocenteId_idx" ON "Equipo"("credencialDocenteId");

-- CreateIndex
CREATE INDEX "Equipo_estadoOperativo_idx" ON "Equipo"("estadoOperativo");

-- CreateIndex
CREATE INDEX "Equipo_estadoTecnico_idx" ON "Equipo"("estadoTecnico");

-- CreateIndex
CREATE INDEX "HistorialEquipo_equipoId_idx" ON "HistorialEquipo"("equipoId");

-- CreateIndex
CREATE INDEX "HistorialEquipo_fecha_idx" ON "HistorialEquipo"("fecha");

-- CreateIndex
CREATE UNIQUE INDEX "TipoFalla_nombre_key" ON "TipoFalla"("nombre");

-- CreateIndex
CREATE INDEX "TipoFalla_activo_idx" ON "TipoFalla"("activo");

-- CreateIndex
CREATE INDEX "Ticket_estado_idx" ON "Ticket"("estado");

-- CreateIndex
CREATE INDEX "Ticket_reportadoPor_idx" ON "Ticket"("reportadoPor");

-- CreateIndex
CREATE INDEX "Ticket_asignadoA_idx" ON "Ticket"("asignadoA");

-- CreateIndex
CREATE INDEX "Ticket_fechaReporte_idx" ON "Ticket"("fechaReporte");

-- CreateIndex
CREATE INDEX "Ticket_laboratorioId_idx" ON "Ticket"("laboratorioId");

-- CreateIndex
CREATE INDEX "Ticket_aulaId_idx" ON "Ticket"("aulaId");

-- CreateIndex
CREATE INDEX "TicketEquipoItem_ticketId_idx" ON "TicketEquipoItem"("ticketId");

-- CreateIndex
CREATE INDEX "TicketEquipoItem_equipoId_idx" ON "TicketEquipoItem"("equipoId");

-- CreateIndex
CREATE INDEX "TicketEquipoItem_estado_idx" ON "TicketEquipoItem"("estado");

-- CreateIndex
CREATE INDEX "ComentarioTicket_ticketId_idx" ON "ComentarioTicket"("ticketId");

-- CreateIndex
CREATE INDEX "ComentarioTicket_autorId_idx" ON "ComentarioTicket"("autorId");

-- CreateIndex
CREATE INDEX "ComentarioTicket_createdAt_idx" ON "ComentarioTicket"("createdAt");

-- CreateIndex
CREATE INDEX "TicketReapertura_ticketId_idx" ON "TicketReapertura"("ticketId");

-- CreateIndex
CREATE INDEX "TicketReapertura_fechaReapertura_idx" ON "TicketReapertura"("fechaReapertura");

-- CreateIndex
CREATE INDEX "AuditLog_accion_idx" ON "AuditLog"("accion");

-- CreateIndex
CREATE INDEX "AuditLog_entidad_idx" ON "AuditLog"("entidad");

-- CreateIndex
CREATE INDEX "AuditLog_usuarioId_idx" ON "AuditLog"("usuarioId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_entidad_entidadId_idx" ON "AuditLog"("entidad", "entidadId");

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Laboratorio" ADD CONSTRAINT "Laboratorio_pisoId_fkey" FOREIGN KEY ("pisoId") REFERENCES "Piso"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Aula" ADD CONSTRAINT "Aula_pisoId_fkey" FOREIGN KEY ("pisoId") REFERENCES "Piso"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarcaTipo" ADD CONSTRAINT "MarcaTipo_marcaId_fkey" FOREIGN KEY ("marcaId") REFERENCES "Marca"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarcaTipo" ADD CONSTRAINT "MarcaTipo_tipoId_fkey" FOREIGN KEY ("tipoId") REFERENCES "TipoEquipo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Modelo" ADD CONSTRAINT "Modelo_marcaId_fkey" FOREIGN KEY ("marcaId") REFERENCES "Marca"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Modelo" ADD CONSTRAINT "Modelo_tipoId_fkey" FOREIGN KEY ("tipoId") REFERENCES "TipoEquipo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_tipoId_fkey" FOREIGN KEY ("tipoId") REFERENCES "TipoEquipo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_marcaId_fkey" FOREIGN KEY ("marcaId") REFERENCES "Marca"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_modeloId_fkey" FOREIGN KEY ("modeloId") REFERENCES "Modelo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_laboratorioId_fkey" FOREIGN KEY ("laboratorioId") REFERENCES "Laboratorio"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_aulaId_fkey" FOREIGN KEY ("aulaId") REFERENCES "Aula"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_credencialDocenteId_fkey" FOREIGN KEY ("credencialDocenteId") REFERENCES "CredencialDocente"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_loteId_fkey" FOREIGN KEY ("loteId") REFERENCES "LoteRegistro"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistorialEquipo" ADD CONSTRAINT "HistorialEquipo_equipoId_fkey" FOREIGN KEY ("equipoId") REFERENCES "Equipo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketEquipoItem" ADD CONSTRAINT "TicketEquipoItem_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketEquipoItem" ADD CONSTRAINT "TicketEquipoItem_equipoId_fkey" FOREIGN KEY ("equipoId") REFERENCES "Equipo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketEquipoItem" ADD CONSTRAINT "TicketEquipoItem_tipoFallaId_fkey" FOREIGN KEY ("tipoFallaId") REFERENCES "TipoFalla"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComentarioTicket" ADD CONSTRAINT "ComentarioTicket_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketReapertura" ADD CONSTRAINT "TicketReapertura_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

