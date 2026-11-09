/** A lab credential can open an empty laboratory and never needs a teacher PC. */
export function laboratorioIdDeSesion(session: { laboratorioId?: number | null; laboratorio?: { id: number } | null }): number | null {
  const id = session.laboratorioId ?? session.laboratorio?.id;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null;
}
