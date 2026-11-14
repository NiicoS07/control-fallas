CREATE TABLE "user_sessions" (
  "sessionId" TEXT NOT NULL,
  "tenantId" TEXT,
  "principalKind" "PrincipalKind" NOT NULL,
  "principalId" TEXT NOT NULL,
  "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ultimaActividadEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "venceEn" TIMESTAMP(3) NOT NULL,
  "etiquetaDispositivo" TEXT NOT NULL,
  "reemplazadaPor" TEXT,
  "revocadaEn" TIMESTAMP(3),
  CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("sessionId")
);
CREATE INDEX "user_sessions_principal_idx" ON "user_sessions"("principalKind", "principalId", "tenantId", "revocadaEn", "venceEn");
CREATE INDEX "user_sessions_expiry_idx" ON "user_sessions"("venceEn");
