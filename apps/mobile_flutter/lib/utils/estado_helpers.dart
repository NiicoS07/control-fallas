import 'package:flutter/material.dart';
import '../theme/app_theme.dart';
import 'estado_presentacion.dart';

/// Helper functions for equipment estado colors and icons
/// Supports the double state system (estadoOperativo + estadoTecnico)

// ============================================
// ESTADO TECNICO (Technical Status)
// ============================================

Color getEstadoTecnicoColor(String estadoTecnico, AppColorPalette palette) {
  switch (estadoTecnico) {
    case 'OK':
      return palette.chart2; // Green/Teal
    case 'FALLA_REPORTADA':
      return palette.destructive; // Red
    case 'EN_REPARACION':
      return palette.chart4; // Orange
    case 'REPARADO':
      return const Color(0xFF16805D); // Verde medio, distinguible de otros estados
    default:
      return palette.mutedForeground;
  }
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
  switch (estadoOperativo) {
    case 'ACTIVO':
      return palette.chart2; // Green/Teal
    case 'INACTIVO':
      return palette.mutedForeground;
    case 'DADO_BAJA':
      return palette.destructive;
    default:
      return palette.mutedForeground;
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
