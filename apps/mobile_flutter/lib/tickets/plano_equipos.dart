/// Dónde está cada equipo dentro del plano de su laboratorio o aula.
///
/// El plano lo manda el servidor en `layoutJson` (`GET /laboratorios/{id}` y
/// `GET /aulas/{id}`): una grilla de filas con celdas que llevan `x`, `y`,
/// `type`, una `label` opcional y, si hay un equipo puesto ahí, `equipoId` +
/// `equipo`. Acá se reduce a lo único que el detalle de un ticket necesita:
/// la posición de un equipo, cómo nombrarla en español y en qué orden
/// recorrer la sala.
///
/// Sin Flutter a propósito: el widget del plano consume esto, igual que la
/// lista de equipos, y así la regla se prueba sola.
library;

import '../models/laboratorio_model.dart';

/// La posición de un equipo en el plano.
class PosicionEquipo {
  final int x;
  final int y;

  /// Etiqueta del puesto, si el plano la trae ("P-12", "Mesa 3"...).
  final String? etiqueta;

  const PosicionEquipo({required this.x, required this.y, this.etiqueta});

  /// Orden de lectura del plano: por fila y, dentro de la fila, de izquierda
  /// a derecha. Es el recorrido natural de la sala.
  int get orden => y * 1000 + x;

  /// Cómo se le dice al técnico. La etiqueta del puesto manda cuando existe
  /// (la puso quien armó el plano); si no, las coordenadas en lenguaje de
  /// sala, contando desde 1.
  String get descripcion {
    final propia = etiqueta?.trim();
    if (propia != null && propia.isNotEmpty) return propia;
    return 'Fila ${y + 1}, puesto ${x + 1}';
  }
}

/// Índice `equipoId -> posición` de un espacio, construido una vez por plano
/// cargado.
class PlanoEspacio {
  /// Celdas del plano, tal como vinieron (el widget las dibuja).
  final List<List<Slot>> layout;

  final Map<int, PosicionEquipo> _posiciones;

  const PlanoEspacio._(this.layout, this._posiciones);

  /// Un espacio del que todavía no se sabe nada (o que no tiene plano).
  static const PlanoEspacio vacio = PlanoEspacio._([], {});

  factory PlanoEspacio.desdeLayout(List<List<Slot>> layout) {
    final posiciones = <int, PosicionEquipo>{};
    for (final fila in layout) {
      for (final celda in fila) {
        final equipoId = celda.equipoId ?? celda.equipo?.id;
        if (equipoId == null) continue;
        // Un plano mal guardado podría repetir un equipo en dos celdas: gana
        // la primera en orden de lectura, nunca se revienta.
        posiciones.putIfAbsent(
          equipoId,
          () => PosicionEquipo(x: celda.x, y: celda.y, etiqueta: celda.label),
        );
      }
    }
    return PlanoEspacio._(layout, posiciones);
  }

  /// `true` cuando hay una grilla que dibujar.
  bool get tienePlano => layout.any((fila) => fila.isNotEmpty);

  /// `true` cuando el plano existe pero ningún equipo de él está ubicado.
  bool get sinEquiposUbicados => _posiciones.isEmpty;

  PosicionEquipo? posicionDe(int equipoId) => _posiciones[equipoId];

  /// La posición de un equipo en el orden de recorrido, o `null` si no está
  /// ubicado: `ClaveOrdenEquipo` manda esos al final de su grupo.
  int? ordenDe(int equipoId) => _posiciones[equipoId]?.orden;

  /// Cuántos de estos equipos están ubicados en el plano. La pantalla lo usa
  /// para decidir si el bloque "Dónde están" tiene algo que mostrar.
  int ubicadosEntre(Iterable<int> equipoIds) =>
      equipoIds.where(_posiciones.containsKey).length;
}
