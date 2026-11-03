/**
 * Client-safe query-key builders for the socket realtime provider.
 *
 * This is the *only* place that owns the literal `tenant:{tenantId}:...`
 * channel string format. `apps/web/src/lib/api/realtime-events.ts` (the
 * server-side outbox emitter) imports `queryKeys` from here so client hooks
 * never need to import that file — it pulls in `@prisma/client` and
 * `@control-fallas/realtime-server`, which are not safe to bundle into the
 * browser.
 */
export const queryKeys = {
  ticketsList: (tenantId: string) => `tenant:${tenantId}:tickets:list`,
  ticketDetail: (tenantId: string, id: string | number) => `tenant:${tenantId}:tickets:detail:${id}`,
  ticketsMine: (tenantId: string, credentialId: string) =>
    credentialId ? `tenant:${tenantId}:tickets:mine:${credentialId}` : '',
  ticketsAssigned: (tenantId: string, userId: string) =>
    userId ? `tenant:${tenantId}:tickets:assigned:${userId}` : '',
  equipmentList: (tenantId: string) => `tenant:${tenantId}:equipment:list`,
  equipmentDetail: (tenantId: string, id: string | number) => `tenant:${tenantId}:equipment:detail:${id}`,
  equipmentMine: (tenantId: string, credentialId: string) =>
    credentialId ? `tenant:${tenantId}:equipment:mine:${credentialId}` : '',
  mapGlobal: (tenantId: string) => `tenant:${tenantId}:map:global`,
  labLayout: (tenantId: string, id: string | number) => `tenant:${tenantId}:lab:${id}:layout`,
  classroomLayout: (tenantId: string, id: string | number) => `tenant:${tenantId}:classroom:${id}:layout`,
  floorLayout: (tenantId: string, id: string | number) => `tenant:${tenantId}:floor:${id}:layout`,
  adminUsers: (tenantId: string) => `tenant:${tenantId}:admin:users`,
  adminCredentials: (tenantId: string) => `tenant:${tenantId}:admin:credentials`,
  // Las mantenciones viajan bajo el dominio `admin:` a propósito: el provider
  // de socket no le infiere un scope de la familia `subscribe` (ver
  // `inferScope`), así que llegan por las salas automáticas de rol que el
  // worker une en el handshake, sin agregar un scopeType nuevo al contrato.
  maintenanceList: (tenantId: string) => `tenant:${tenantId}:admin:maintenance:list`,
  maintenanceSummary: (tenantId: string) => `tenant:${tenantId}:admin:maintenance:summary`,
  maintenanceCategories: (tenantId: string) => `tenant:${tenantId}:admin:maintenance:categories`,
  maintenanceByEquipment: (tenantId: string, equipoId: string | number) =>
    `tenant:${tenantId}:admin:maintenance:equipment:${equipoId}`,
  // Los requerimientos semestrales viajan bajo `admin:` por el mismo motivo
  // que las mantenciones: el público es admin y soporte, que ya están en las
  // salas automáticas de rol, así que no hace falta un `scopeType` nuevo en el
  // contrato ni un cambio en el worker. El docente no entra a ninguna de esas
  // dos salas, que es justamente lo que el módulo necesita.
  requirementCampaigns: (tenantId: string) => `tenant:${tenantId}:admin:requirements:campaigns`,
  requirementCampaign: (tenantId: string, campanaId: string | number) =>
    `tenant:${tenantId}:admin:requirements:campaign:${campanaId}`,
  requirementConsolidated: (tenantId: string, campanaId: string | number) =>
    `tenant:${tenantId}:admin:requirements:campaign:${campanaId}:consolidated`,
};
