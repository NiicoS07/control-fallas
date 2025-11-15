import 'package:flutter/material.dart';

/// Mapea los nombres de iconos de Lucide React a Flutter Icons
/// Mantiene sincronía con apps/web/src/lib/iconos-tipos.ts
class IconMapper {
  static IconData getIconForTipo(String? iconKey) {
    if (iconKey == null || iconKey.isEmpty) {
      return Icons.monitor; // Default
    }

    switch (iconKey) {
      case 'monitor-speaker':
      case 'monitor':
        return Icons.monitor;

      case 'laptop':
        return Icons.laptop;

      case 'microscope':
        return Icons.science; // Flutter no tiene microscopio directo

      case 'printer':
        return Icons.print;

      case 'presentation':
      case 'projector':
        return Icons.present_to_all;

      case 'tablet':
        return Icons.tablet;

      case 'smartphone':
        return Icons.smartphone;

      case 'keyboard':
        return Icons.keyboard;

      case 'mouse':
        return Icons.mouse;

      case 'webcam':
      case 'camera':
        return Icons.videocam;

      case 'headphones':
        return Icons.headphones;

      case 'speaker':
        return Icons.speaker;

      case 'cpu':
        return Icons.memory;

      case 'hard-drive':
        return Icons.storage;

      case 'router':
      case 'wifi':
        return Icons.router;

      case 'cable':
      case 'plug':
        return Icons.cable;

      case 'server':
        return Icons.dns;

      case 'database':
        return Icons.database_outlined;

      default:
        return Icons.monitor; // Fallback
    }
  }

  /// Obtiene un icono con tamaño específico
  static Icon getIcon(String? iconKey, {double size = 24.0, Color? color}) {
    return Icon(
      getIconForTipo(iconKey),
      size: size,
      color: color,
    );
  }
}
