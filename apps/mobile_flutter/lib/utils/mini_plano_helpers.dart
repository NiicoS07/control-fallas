import '../models/laboratorio_model.dart';

/// Ubicación legible de un equipo en la grilla. Las filas y columnas cuentan
/// desde uno e incluyen huecos y pasillos, igual que el editor del plano.
class MiniPlanoPosicion {
  final int fila;
  final int posicion;
  const MiniPlanoPosicion(this.fila, this.posicion);

  String get descripcion => 'Fila $fila, posición $posicion';
}

MiniPlanoPosicion? derivarPosicionMiniPlano(
  List<List<Slot>> layout,
  int equipoId,
) {
  for (final row in layout) {
    for (final slot in row) {
      if ((slot.equipoId ?? slot.equipo?.id) == equipoId) {
        return MiniPlanoPosicion(slot.y + 1, slot.x + 1);
      }
    }
  }
  return null;
}

/// Tickets FALLA son los únicos que pueden pintar celdas rojas.
Set<int> equiposMarcadosMiniPlano({
  required Iterable<int> ids,
  required String tipo,
}) => ids.toSet();

bool esFallaMiniPlano(String tipo) => tipo.toUpperCase() == 'FALLA';
