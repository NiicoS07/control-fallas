import { createScopeRefCounter, type ScopeRefCounter } from './scope-refcount';

export type ScopeJoinAction =
  | { type: 'store'; key: string; canonicalScope: string }
  | { type: 'unsubscribe'; key: string; canonicalScope: string }
  | { type: 'none' };

/**
 * Lleva el ciclo de vida de "qué scopes del worker tiene unidos este tab"
 * (refcount de demanda + el mapa `scopeKey -> canonicalScope` de lo que de
 * verdad quedó unido), separado de Socket.IO para poder probarlo sin un
 * socket real. `createSocketProvider` (`./providers/socket.ts`) delega aquí
 * cada decisión y solo se ocupa de la mecánica de emitir los frames que esta
 * clase le indica.
 *
 * La pieza delicada es `resolveSubscribeAck`: el ack de `scope.subscribe` es
 * asíncrono (hasta 5 s de timeout) y puede llegar después de que el único
 * interesado en ese scope ya se desmontó. Si para entonces `release()` ya
 * bajó el refcount a 0, nadie quiere este scope: en vez de guardarlo (una
 * entrada fantasma que dejaría la room unida en el worker sin que ningún
 * `release()` futuro la reclame hasta la próxima reconexión), la acción es
 * `unsubscribe` de inmediato.
 */
export interface ScopeJoinTracker {
  /** Un canal nuevo (0 -> 1 suscriptores) reclama este scope. */
  acquire(scopeKey: string): void;
  /**
   * Un canal se queda sin suscriptores. Si era la última referencia al
   * scope y ya estaba unido, devuelve `unsubscribe`. Si era la última
   * referencia pero el ack de `scope.subscribe` todavía no llegó, devuelve
   * `none` -- no hay nada que desuscribir todavía; la decisión la toma
   * `resolveSubscribeAck` cuando el ack llegue tarde.
   */
  release(scopeKey: string): ScopeJoinAction;
  /** Ya está unido (su `scope.subscribe` fue aceptado y sigue teniendo demanda). */
  isJoined(scopeKey: string): boolean;
  /**
   * Llega el ack de un `scope.subscribe` para `scopeKey`. `store` si todavía
   * hay demanda (el caso normal); `unsubscribe` si la demanda ya cayó a 0
   * mientras se esperaba el ack.
   */
  resolveSubscribeAck(scopeKey: string, canonicalScope: string): ScopeJoinAction;
  /** Olvida qué quedó unido, sin tocar la demanda (reconexión: `startResync`). */
  clearJoined(): void;
  /** Reset completo: unión y demanda (revocación de sesión, `disconnect()`). */
  clear(): void;
}

export function createScopeJoinTracker(refs: ScopeRefCounter = createScopeRefCounter()): ScopeJoinTracker {
  const joined = new Map<string, string>();
  return {
    acquire(scopeKey) {
      refs.acquire(scopeKey);
    },
    release(scopeKey) {
      const lastRef = refs.release(scopeKey);
      if (!lastRef) return { type: 'none' };
      const canonicalScope = joined.get(scopeKey);
      joined.delete(scopeKey);
      if (!canonicalScope) return { type: 'none' };
      return { type: 'unsubscribe', key: scopeKey, canonicalScope };
    },
    isJoined(scopeKey) {
      return joined.has(scopeKey);
    },
    resolveSubscribeAck(scopeKey, canonicalScope) {
      if (refs.count(scopeKey) > 0) {
        joined.set(scopeKey, canonicalScope);
        return { type: 'store', key: scopeKey, canonicalScope };
      }
      return { type: 'unsubscribe', key: scopeKey, canonicalScope };
    },
    clearJoined() {
      joined.clear();
    },
    clear() {
      joined.clear();
      refs.clear();
    },
  };
}
