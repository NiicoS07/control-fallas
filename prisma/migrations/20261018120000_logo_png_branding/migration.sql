-- Variante PNG del logo del branding (para PDF/RF045 y correos/RF046).
-- Aditiva: columna nullable + FK opcional hacia el mismo asset content-addressed
-- que ya usa logoAssetId. Sin fila existente que requiera backfill: tenants sin
-- la variante simplemente siguen con logoPngAssetId null (comportamiento actual).
ALTER TABLE "tenant_brandings" ADD COLUMN "logoPngAssetId" TEXT;

ALTER TABLE "tenant_brandings" ADD CONSTRAINT "tenant_brandings_tenantId_logoPngAssetId_fkey" FOREIGN KEY ("tenantId", "logoPngAssetId") REFERENCES "tenant_branding_assets"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
