import 'package:flutter/material.dart';

/// Mapea los nombres de iconos de Lucide React a Flutter Material Icons
/// Mantiene sincronía con apps/web/src/lib/iconos-tipos.ts
/// Total: 23 tipos de iconos disponibles
class IconMapper {
  static IconData getIconForTipo(String? iconKey) {
    if (iconKey == null || iconKey.isEmpty) {
      return Icons.computer; // Default
    }

    switch (iconKey) {
      case 'monitor-speaker':
        return Icons.desktop_windows; // Monitor con bocinas

      case 'monitor':
        return Icons.monitor; // Monitor simple

      case 'laptop':
        return Icons.laptop_chromebook; // Laptop

      case 'microscope':
        return Icons.biotech; // Microscopio (biotech es mejor que science)

      case 'printer':
        return Icons.print; // Impresora

      case 'presentation':
        return Icons.co_present; // Presentación

      case 'projector':
        return Icons.present_to_all; // Proyector

      case 'tablet':
        return Icons.tablet_android; // Tablet

      case 'smartphone':
        return Icons.phone_android; // Teléfono

      case 'keyboard':
        return Icons.keyboard; // Teclado

      case 'mouse':
        return Icons.mouse; // Mouse

      case 'webcam':
        return Icons.videocam; // Cámara web

      case 'camera':
        return Icons.photo_camera; // Cámara

      case 'headphones':
        return Icons.headphones; // Audífonos

      case 'speaker':
        return Icons.volume_up; // Bocina/Altavoz

      case 'cpu':
        return Icons.developer_board; // CPU/Procesador

      case 'hard-drive':
        return Icons.storage; // Disco duro

      case 'router':
        return Icons.router; // Router

      case 'wifi':
        return Icons.wifi; // WiFi

      case 'cable':
        return Icons.cable; // Cable

      case 'plug':
        return Icons.power; // Enchufe/Conector

      case 'server':
        return Icons.dns; // Servidor

      case 'database':
        return Icons.storage; // Base de datos

      default:
        return Icons.computer; // Fallback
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
