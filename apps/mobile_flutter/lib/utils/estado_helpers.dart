import 'package:flutter/material.dart';
import '../theme/app_theme.dart';
import 'estado_presentacion.dart';

/// Helper functions for equipment estado colors and icons
/// Supports the double state system (estadoOperativo + estadoTecnico)

// ============================================
// ESTADO TECNICO (Technical Status)
// ============================================

Color getEstadoTecnicoColor(String estadoTecnico, AppColorPalette palette) {
  return colorEstadoEquipo(estadoTecnico, palette);
}

Color getEstadoTecnicoBackgroundColor(String estadoTecnico, AppColorPalette palette) {
  return getEstadoTecnicoColor(estadoTecnico, palette).withOpacity(0.1);
}

Color getEstadoTecnicoBorderColor(String estadoTecnico, AppColorPalette palette) {
  return getEstadoTecnicoColor(estadoTecnico, palette).withOpacity(0.3);
}

IconData getEstadoTecnicoIcon(String estadoTecnico) {
  switch (estadoTecnico) {
    case 'OK':
      return Icons.check_circle;
    case 'FALLA_REPORTADA':
      return Icons.warning;
    case 'EN_REPARACION':
      return Icons.build;
    case 'REPARADO':
      return Icons.verified;
    default:
      return Icons.help;
  }
}

String getEstadoTecnicoLabel(String estadoTecnico) {
  return humanizarEstado(estadoTecnico);
}

// ============================================
// ESTADO OPERATIVO (Operational Status)
// ============================================

Color getEstadoOperativoColor(String estadoOperativo, AppColorPalette palette) {
  return colorEstadoEquipo(estadoOperativo, palette);
}

IconData getEstadoOperativoIcon(String estadoOperativo) {
  switch (estadoOperativo) {
    case 'ACTIVO':
      return Icons.power_settings_new;
    case 'INACTIVO':
      return Icons.power_off;
    case 'DADO_BAJA':
      return Icons.block;
    default:
      return Icons.help;
  }
}

String getEstadoOperativoLabel(String estadoOperativo) {
  return humanizarEstado(estadoOperativo);
}

// ============================================
// COMBINED ESTADO HELPERS
// ============================================

/// Get the primary status color (technicians care about technical status)
Color getPrimaryStatusColor(String estadoTecnico, String estadoOperativo, AppColorPalette palette) {
  // If equipment is out of service, show that prominently
  if (estadoOperativo == 'DADO_BAJA') {
    return getEstadoOperativoColor(estadoOperativo, palette);
  }

  // Otherwise, show technical status
  return getEstadoTecnicoColor(estadoTecnico, palette);
}

/// Get the primary status icon (technicians care about technical status)
IconData getPrimaryStatusIcon(String estadoTecnico, String estadoOperativo) {
  // If equipment is out of service, show that prominently
  if (estadoOperativo == 'DADO_BAJA') {
    return getEstadoOperativoIcon(estadoOperativo);
  }

  // Otherwise, show technical status
  return getEstadoTecnicoIcon(estadoTecnico);
}

/// Determine if equipment should be visually grayed out
bool isEquipmentGrayedOut(String estadoOperativo) {
  return estadoOperativo == 'DADO_BAJA';
}

/// Get opacity for equipment based on operational status
double getEquipmentOpacity(String estadoOperativo) {
  return estadoOperativo == 'DADO_BAJA' ? 0.4 : 1.0;
}

/// El color del espacio describe sus equipos; los tickets abiertos se cuentan
/// aparte. Reparado sigue abierto, pero no significa que el equipo tenga falla.
String estadoDelEspacio({
  required Iterable<String> estadosTecnicos,
  required Iterable<String> estadosOperativos,
  bool tieneFallaAbierta = false,
}) {
  final tecnicos = estadosTecnicos.toSet();
  for (final estado in ['FALLA_REPORTADA', 'EN_REPARACION', 'REPARADO']) {
    if (tecnicos.contains(estado)) return estado;
  }
  if (tecnicos.isEmpty && tieneFallaAbierta) return 'FALLA_REPORTADA';
  if (estadosOperativos.contains('DADO_BAJA')) return 'DADO_BAJA';
  if (estadosOperativos.contains('INACTIVO')) return 'INACTIVO';
  return 'ACTIVO';
}
