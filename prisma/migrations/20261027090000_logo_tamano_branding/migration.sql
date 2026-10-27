-- AlterTable: padding, redondeo y tamaño por superficie del logo (ticket
-- branding-logo-botones). Defaults que reproducen exactamente el aspecto
-- actual en la web (padding 6px == p-1.5, redondeo 30% == 12px de
-- rounded-xl, alto 32px == h-8): instituciones ya publicadas no cambian.
-- El default del escritorio (48px) es la única excepción a propósito: antes
-- fijo en 72px, ocupaba casi todo el alto del encabezado.
ALTER TABLE "tenant_brandings" ADD COLUMN "logoPadding" INTEGER NOT NULL DEFAULT 6;
ALTER TABLE "tenant_brandings" ADD COLUMN "logoRadiusPercent" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "tenant_brandings" ADD COLUMN "logoSizeWeb" INTEGER NOT NULL DEFAULT 32;
ALTER TABLE "tenant_brandings" ADD COLUMN "logoSizeDesktop" INTEGER NOT NULL DEFAULT 48;
