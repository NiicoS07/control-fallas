// Guarda de "época" para descartar resultados de operaciones de red que
// seguían en vuelo cuando el usuario cambió de servidor. Cada operación que
// toca sesión/branding/socket captura la época vigente antes de esperar una
// respuesta; si la época cambió al volver, el resultado es de un servidor
// que ya no es el actual y se descarta.

export interface RequestEpochGuard {
  current(): number;
  next(): number;
  isStale(captured: number): boolean;
}

export function createRequestEpochGuard(): RequestEpochGuard {
  let epoch = 0;
  return {
    current: () => epoch,
    next: () => (epoch += 1),
    isStale: (captured: number) => captured !== epoch,
  };
}
