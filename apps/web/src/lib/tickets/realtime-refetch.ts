export type TipoRefetchTicket = 'completo' | 'comentarios';

/**
 * Decide qué pedir de nuevo ante un evento de tiempo real del detalle del
 * ticket. `changeKinds` puede venir anidado bajo `frame` (la forma que
 * entrega el provider `socket`, ver `providers/socket.ts`) o directo en la
 * raíz (la forma que publica `publicarTicketMutado` por `BroadcastChannel`).
 *
 * Si el único changeKind presente es `commented`, alcanza con los
 * comentarios (`GET /api/tickets/[id]/comentarios`). Cualquier otra cosa --
 * `status`, `assigned`, `closed`, `reopened`, `updated`, un valor
 * desconocido, o un evento sin `changeKinds` del todo (el `resync`/`dirtyAll`
 * que emite el provider ante un gap o una reconexión) -- pide el detalle
 * completo, como hacía el código antes de esta decisión.
 */
export function tipoRefetchParaEvento(data: unknown): TipoRefetchTicket {
  const envelope = data as
    | { changeKinds?: unknown; frame?: { changeKinds?: unknown } }
    | null
    | undefined;

  const changeKinds = Array.isArray(envelope?.changeKinds)
    ? envelope!.changeKinds
    : Array.isArray(envelope?.frame?.changeKinds)
      ? envelope!.frame!.changeKinds
      : null;

  if (!changeKinds || changeKinds.length === 0) return 'completo';
  return changeKinds.every((kind) => kind === 'commented') ? 'comentarios' : 'completo';
}
