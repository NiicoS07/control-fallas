import 'package:flutter/material.dart';
import '../models/laboratorio_model.dart';
import '../theme/app_theme.dart';
import '../utils/icon_mapper.dart';

/// El plano de un laboratorio o aula, dibujado desde `layoutJson`.
///
/// Salió de `lab_map_screen.dart`, que era el único lugar que lo dibujaba:
/// ahora lo comparten esa pantalla (plano completo, con su leyenda y su hoja
/// de detalle) y el bloque "Dónde están" del detalle de un ticket, que
/// resalta solo los equipos del ticket y avisa al tocarlos. Las dos ven la
/// misma grilla, así que un equipo está en el mismo puesto en las dos.
class LabMapView extends StatelessWidget {
  /// Las filas de celdas tal como vinieron del servidor.
  final List<List<Slot>> layout;

  /// Equipos a resaltar, con el color que les corresponde (el del estado en
  /// el ticket). Vacío en la pantalla del plano completo, donde el color sale
  /// del estado técnico de cada equipo.
  final Map<int, Color> resaltados;

  /// El equipo seleccionado ahora mismo: borde grueso y, si está entre los
  /// resaltados, el color de su estado.
  final int? seleccionado;

  /// Qué hacer al tocar una celda con equipo.
  final void Function(Slot celda)? onTapCelda;

  /// Cuando hay equipos resaltados, el resto del plano se dibuja apagado para
  /// que los del ticket salten a la vista.
  final bool atenuarElResto;

  /// `true` encoge el plano hasta que quepa a lo ancho (bloque dentro de una
  /// pantalla que ya scrollea); `false` lo deja a tamaño natural y lo
  /// envuelve en scroll (pantalla del plano completo).
  final bool escalarParaCaber;

  final double cellSize;

  const LabMapView({
    super.key,
    required this.layout,
    this.resaltados = const {},
    this.seleccionado,
    this.onTapCelda,
    this.atenuarElResto = false,
    this.escalarParaCaber = false,
    this.cellSize = 50.0,
  });

  static const double _cellSpacing = 8.0;

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final celdas = <Slot>[];
    for (final fila in layout) {
      celdas.addAll(fila);
    }
    if (celdas.isEmpty) {
      return Text(
        'No hay layout disponible',
        style: TextStyle(color: palette.mutedForeground, fontSize: 14),
      );
    }

    int maxX = 0;
    int maxY = 0;
    for (final celda in celdas) {
      if (celda.x > maxX) maxX = celda.x;
      if (celda.y > maxY) maxY = celda.y;
    }

    final porPosicion = <String, Slot>{};
    for (final celda in celdas) {
      porPosicion['${celda.x},${celda.y}'] = celda;
    }

    final hijos = <Widget>[];
    for (int y = 0; y <= maxY; y++) {
      for (int x = 0; x <= maxX; x++) {
        final celda = porPosicion['$x,$y'];
        hijos.add(
          Positioned(
            left: x * (cellSize + _cellSpacing),
            top: y * (cellSize + _cellSpacing),
            child: celda != null
                ? _buildCelda(celda, palette)
                : _buildVacia(palette),
          ),
        );
      }
    }

    final grilla = SizedBox(
      width: (maxX + 1) * (cellSize + _cellSpacing) + _cellSpacing,
      height: (maxY + 1) * (cellSize + _cellSpacing) + _cellSpacing,
      child: Stack(clipBehavior: Clip.none, children: hijos),
    );

    if (!escalarParaCaber) return grilla;
    // Un plano chico se queda a tamaño natural; uno grande se encoge hasta
    // caber, para no meter un scroll horizontal dentro del detalle.
    return Align(
      alignment: Alignment.topLeft,
      child: FittedBox(
        fit: BoxFit.scaleDown,
        alignment: Alignment.topLeft,
        child: grilla,
      ),
    );
  }

  /// Un hueco de la grilla (no hay celda guardada en esa posición). Sale de
  /// la paleta y no de un gris fijo: el plano ahora también se dibuja dentro
  /// del detalle de un ticket, en claro y en oscuro.
  Widget _buildVacia(AppColorPalette palette) {
    return Container(
      width: cellSize,
      height: cellSize,
      decoration: BoxDecoration(
        color: palette.muted.withValues(alpha: 0.25),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: palette.border.withValues(alpha: 0.5), width: 1),
      ),
    );
  }

  Widget _buildCelda(Slot slot, AppColorPalette palette) {
    final resaltado = slot.equipoId != null ? resaltados[slot.equipoId] : null;
    final esSeleccionado =
        seleccionado != null && slot.equipoId == seleccionado;
    final apagado = atenuarElResto && resaltado == null;

    // Blocked/Empty/Pasillo
    if (slot.type == SlotType.bloqueado) {
      return Container(
        width: cellSize,
        height: cellSize,
        decoration: BoxDecoration(
          color: palette.muted.withValues(alpha: 0.25),
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: palette.border.withValues(alpha: 0.5), width: 1),
        ),
        child: Center(
          child: Icon(
            Icons.block,
            size: 14,
            color: palette.mutedForeground.withValues(alpha: 0.5),
          ),
        ),
      );
    }

    if (slot.type == SlotType.pasillo || slot.type == SlotType.vacio) {
      return SizedBox(width: cellSize, height: cellSize);
    }

    // Equipment / Student / Teacher / Proyector
    final hasEquipment = slot.equipo != null;
    final isTeacher = slot.type == SlotType.docente;
    final isProyector = slot.type == SlotType.proyector;

    Color slotColor = palette.card;
    Color borderColor = palette.border;
    Color iconColor = palette.mutedForeground;
    IconData icon = Icons.desktop_windows;

    if (isProyector && !hasEquipment) {
      // Proyector without equipment - purple pastel
      slotColor = const Color(0xFFE9D5FF); // purple-200 - pastel
      borderColor = const Color(0xFF9333EA); // purple-600 - oscuro para contraste
      iconColor = const Color(0xFFA855F7); // purple-500 - más suave
      icon = Icons.present_to_all; // Ícono de proyector/presentación
    } else if (hasEquipment) {
      final equipo = slot.equipo!;

      // Determine color based on status - matching desktop colors adapted for dark mode
      Color bgColor;
      Color borderColorValue;
      Color iconColorValue;

      // Priority: estadoOperativo DADO_BAJA > estadoTecnico - Colores pastel
      if (equipo.estadoOperativo == 'DADO_BAJA') {
        bgColor = const Color(0xFFE5E7EB); // gray-200 - pastel
        borderColorValue = const Color(0xFF6B7280); // gray-500 - oscuro para contraste
        iconColorValue = const Color(0xFF9CA3AF); // gray-400 - más suave
      } else if (equipo.estadoTecnico == 'FALLA_REPORTADA') {
        bgColor = const Color(0xFFFECDD3); // red-200 - pastel
        borderColorValue = const Color(0xFFDC2626); // red-600 - oscuro para contraste
        iconColorValue = const Color(0xFFEF4444); // red-500 - más suave
      } else if (equipo.estadoTecnico == 'EN_REPARACION') {
        bgColor = const Color(0xFFFED7AA); // amber-200 - pastel
        borderColorValue = const Color(0xFFD97706); // amber-600 - oscuro para contraste
        iconColorValue = const Color(0xFFF59E0B); // amber-500 - más suave
      } else if (equipo.estadoTecnico == 'REPARADO') {
        bgColor = const Color(0xFF99F6E4); // teal-200 - pastel
        borderColorValue = const Color(0xFF0D9488); // teal-600 - oscuro para contraste
        iconColorValue = const Color(0xFF14B8A6); // teal-500 - más suave
      } else {
        // Default: Active (OK)
        bgColor = const Color(0xFFBBF7D0); // green-200 - pastel
        borderColorValue = const Color(0xFF16A34A); // green-600 - oscuro para contraste
        iconColorValue = const Color(0xFF22C55E); // green-500 - más suave
      }

      borderColor = borderColorValue;
      iconColor = iconColorValue;
      slotColor = bgColor;

      // Icon from mapper
      icon = IconMapper.getIconForTipo(equipo.iconoTipo);
    } else if (isTeacher) {
      slotColor = const Color(0xFFBFDBFE); // blue-200 - pastel
      borderColor = const Color(0xFF2563EB); // blue-600 - oscuro para contraste
      iconColor = const Color(0xFF3B82F6); // blue-500 - más suave
      icon = Icons.person_outline;
    }

    // El color de un equipo del ticket lo manda el ticket, no el estado
    // técnico que venía en el plano cacheado: es el dato fresco y es el que
    // el técnico está mirando en la lista.
    if (resaltado != null) {
      slotColor = resaltado.withValues(alpha: 0.30);
      borderColor = resaltado;
      iconColor = resaltado;
    } else if (apagado) {
      slotColor = palette.muted.withValues(alpha: 0.2);
      borderColor = palette.border.withValues(alpha: 0.5);
      iconColor = palette.mutedForeground.withValues(alpha: 0.35);
    }

    final puedeTocar = hasEquipment || slot.equipoId != null;

    return GestureDetector(
      onTap: puedeTocar && onTapCelda != null ? () => onTapCelda!(slot) : null,
      child: Container(
        width: cellSize,
        height: cellSize,
        decoration: BoxDecoration(
          color: slotColor,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(
            color: esSeleccionado ? palette.primary : borderColor,
            width: esSeleccionado
                ? 3
                : resaltado != null
                    ? 2
                    : 1,
          ),
        ),
        child: Stack(
          children: [
            Center(
              child: Icon(
                icon,
                color: iconColor,
                size: cellSize < 40 ? 15 : 18,
              ),
            ),
            // Badge for teacher (blue with person icon) - only if has equipment with rol DOCENTE
            if (hasEquipment &&
                slot.equipo!.rol == 'DOCENTE' &&
                !esSeleccionado &&
                resaltado == null)
              Positioned(
                top: 1,
                right: 1,
                child: Container(
                  padding: const EdgeInsets.all(1.5),
                  decoration: BoxDecoration(
                    color: const Color(0xFF3B82F6), // Blue-500
                    shape: BoxShape.circle,
                  ),
                  child: Icon(Icons.person, size: 8, color: Colors.white),
                ),
              ),
            // Badge for equipment with issues (warning triangle)
            if (hasEquipment &&
                resaltado == null &&
                !apagado &&
                (slot.equipo!.estadoTecnico == 'FALLA_REPORTADA' ||
                    slot.equipo!.estadoTecnico == 'EN_REPARACION' ||
                    slot.equipo!.estadoOperativo == 'DADO_BAJA') &&
                !esSeleccionado)
              Positioned(
                top: 1,
                right: 1,
                child: Container(
                  padding: const EdgeInsets.all(1.5),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    shape: BoxShape.circle,
                  ),
                  child: Icon(
                    Icons.warning_rounded,
                    size: 8,
                    color: const Color(0xFFDC2626), // Red-600
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
