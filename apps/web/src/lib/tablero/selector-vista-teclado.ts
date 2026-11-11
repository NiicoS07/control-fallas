/**
 * El movimiento de foco del selector de vista del tablero (RF041 opción B),
 * patrón WAI-ARIA de `tabs` con `roving tabindex` y activación automática:
 * flecha derecha/izquierda mueve al siguiente/anterior (con vuelta), Home/End
 * van al primero/último. Lógica pura para poder probarla sin montar nada.
 */
export function indiceSiguienteTab(actual: number, key: string, total: number): number | null {
  if (total <= 0) return null;
  switch (key) {
    case 'ArrowRight':
      return (actual + 1) % total;
    case 'ArrowLeft':
      return (actual - 1 + total) % total;
    case 'Home':
      return 0;
    case 'End':
      return total - 1;
    default:
      return null;
  }
}
