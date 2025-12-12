-- 🚀 ÍNDICES ADICIONALES DE PERFORMANCE
-- Solo índices que NO vienen por defecto con Prisma

-- ========================================
-- EQUIPOS - Índices compuestos
-- ========================================

-- Índice compuesto para equipos activos en laboratorios
-- Usado en: /api/pisos, mapas de pisos
CREATE INDEX IF NOT EXISTS "idx_equipo_laboratorio_activo"
ON "Equipo"("laboratorioId", "estadoOperativo")
WHERE "estadoOperativo" = 'ACTIVO';

-- ========================================
-- TICKETS - Índices compuestos
-- ========================================

-- Índice compuesto para tickets recientes
-- Usado en: Lista de tickets en página de inicio
CREATE INDEX IF NOT EXISTS "idx_ticket_fecha_estado"
ON "Ticket"("fechaReporte" DESC, "estado");

-- ========================================
-- TICKET EQUIPO ITEMS - Crítico
-- ========================================

-- Índice compuesto para items de ticket
-- Este es CRÍTICO porque se usa en cada actualización de items
CREATE INDEX IF NOT EXISTS "idx_ticketitem_ticket_estado"
ON "TicketEquipoItem"("ticketId", "estado");

-- ========================================
-- HISTORIAL - Índices compuestos
-- ========================================

-- Índice compuesto para historial de equipos (ordenado por fecha)
-- Usado en: Auditoría, logs, vista de historial
CREATE INDEX IF NOT EXISTS "idx_historial_equipo_fecha"
ON "HistorialEquipo"("equipoId", "fecha" DESC);

-- Índice para acciones de historial
CREATE INDEX IF NOT EXISTS "idx_historial_accion"
ON "HistorialEquipo"("accion", "fecha" DESC);

-- ========================================
-- COMENTARIOS - Índices compuestos
-- ========================================

-- Índice compuesto para comentarios de ticket
CREATE INDEX IF NOT EXISTS "idx_comentario_ticket_fecha"
ON "ComentarioTicket"("ticketId", "createdAt" DESC);

-- ========================================
-- LABORATORIOS Y PISOS
-- ========================================

-- Índice para laboratorios por piso
CREATE INDEX IF NOT EXISTS "idx_laboratorio_piso"
ON "Laboratorio"("pisoId");

-- Índice para aulas por piso
CREATE INDEX IF NOT EXISTS "idx_aula_piso"
ON "Aula"("pisoId");

-- ========================================
-- VERIFICACIÓN
-- ========================================

-- Ver índices creados por este script
SELECT
    tablename,
    indexname,
    indexdef
FROM
    pg_indexes
WHERE
    schemaname = 'public'
    AND (
        indexname LIKE 'idx_equipo_laboratorio_%'
        OR indexname LIKE 'idx_ticket_fecha_%'
        OR indexname LIKE 'idx_ticketitem_%'
        OR indexname LIKE 'idx_historial_%'
        OR indexname LIKE 'idx_comentario_%'
        OR indexname LIKE 'idx_laboratorio_%'
        OR indexname LIKE 'idx_aula_%'
    )
ORDER BY
    tablename, indexname;
