/**
 * Cuenta cuántos canales activos (distintas queryKeys suscritas) reclaman
 * cada scope del worker (`tenant:{tenantId}:{scopeType}[:{resourceId}]`).
 *
 * Varias queryKeys distintas pueden resolver al mismo scope -- por ejemplo
 * `tenant:X:equipment:list` y `tenant:X:map:global` comparten el scope `map`
 * (ver `inferScope` en `./providers/socket.ts`) -- así que soltar una no debe
 * emitir `scope.unsubscribe` mientras la otra siga activa. El dueño de este
 * contador decide cuándo llamar `acquire`/`release` (al activarse o vaciarse
 * un canal); este módulo no sabe nada de canales ni de Socket.IO.
 */
export interface ScopeRefCounter {
  /** Suma una referencia. Devuelve `true` si el scope pasó de 0 a 1 (recién activo). */
  acquire(scopeKey: string): boolean;
  /** Resta una referencia. Devuelve `true` si el scope llegó a 0 (ya nadie lo necesita). */
  release(scopeKey: string): boolean;
  /** Conteo actual (0 si nunca se adquirió o ya se liberó por completo). */
  count(scopeKey: string): number;
  /** Vacía todo el conteo, sin emitir nada: para un reset completo (p.ej. sesión revocada). */
  clear(): void;
}

export function createScopeRefCounter(): ScopeRefCounter {
  const counts = new Map<string, number>();
  return {
    acquire(scopeKey: string): boolean {
      const next = (counts.get(scopeKey) ?? 0) + 1;
      counts.set(scopeKey, next);
      return next === 1;
    },
    release(scopeKey: string): boolean {
      const current = counts.get(scopeKey) ?? 0;
      if (current <= 1) {
        counts.delete(scopeKey);
        return current === 1;
      }
      counts.set(scopeKey, current - 1);
      return false;
    },
    count(scopeKey: string): number {
      return counts.get(scopeKey) ?? 0;
    },
    clear(): void {
      counts.clear();
    },
  };
}
