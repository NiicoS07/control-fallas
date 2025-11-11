import 'package:flutter/material.dart';

/// Helper functions for equipment estado colors and icons
/// Supports the double state system (estadoOperativo + estadoTecnico)

// ============================================
// ESTADO TECNICO (Technical Status)
// ============================================

Color getEstadoTecnicoColor(String estadoTecnico) {
  switch (estadoTecnico) {
    case 'OK':
      return Colors.green;
    case 'FALLA_REPORTADA':
      return Colors.red;
    case 'EN_REPARACION':
      return Colors.amber;
    case 'REPARADO':
      return Colors.teal;
    default:
      return Colors.grey;
  }
}

Color getEstadoTecnicoBackgroundColor(String estadoTecnico) {
  switch (estadoTecnico) {
    case 'OK':
      return const Color(0xFFf0fdf4); // green-50
    case 'FALLA_REPORTADA':
      return const Color(0xFFfef2f2); // red-50
    case 'EN_REPARACION':
      return const Color(0xFFfffbeb); // yellow-50
    case 'REPARADO':
      return const Color(0xFFccfbf1); // teal-50
    default:
      return const Color(0xFFf3f4f6); // gray-50
  }
}

Color getEstadoTecnicoBorderColor(String estadoTecnico) {
  switch (estadoTecnico) {
    case 'OK':
      return const Color(0xFF86efac); // green-300
    case 'FALLA_REPORTADA':
      return const Color(0xFFfca5a5); // red-300
    case 'EN_REPARACION':
      return const Color(0xFFfde047); // yellow-300
    case 'REPARADO':
      return const Color(0xFF5eead4); // teal-300
    default:
      return const Color(0xFFd1d5db); // gray-300
  }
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
  switch (estadoTecnico) {
    case 'OK':
      return 'OK';
    case 'FALLA_REPORTADA':
      return 'Falla Reportada';
    case 'EN_REPARACION':
      return 'En Reparación';
    case 'REPARADO':
      return 'Reparado';
    default:
      return estadoTecnico;
  }
}

// ============================================
// ESTADO OPERATIVO (Operational Status)
// ============================================

Color getEstadoOperativoColor(String estadoOperativo) {
  switch (estadoOperativo) {
    case 'ACTIVO':
      return Colors.blue;
    case 'INACTIVO':
      return Colors.grey;
    case 'DADO_BAJA':
      return Colors.grey[800]!;
    default:
      return Colors.grey;
  }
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
  switch (estadoOperativo) {
    case 'ACTIVO':
      return 'Activo';
    case 'INACTIVO':
      return 'Inactivo';
    case 'DADO_BAJA':
      return 'Dado de Baja';
    default:
      return estadoOperativo;
  }
}

// ============================================
// COMBINED ESTADO HELPERS
// ============================================

/// Get the primary status color (technicians care about technical status)
Color getPrimaryStatusColor(String estadoTecnico, String estadoOperativo) {
  // If equipment is out of service, show that prominently
  if (estadoOperativo == 'DADO_BAJA') {
    return getEstadoOperativoColor(estadoOperativo);
  }

  // Otherwise, show technical status
  return getEstadoTecnicoColor(estadoTecnico);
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
