import '../tickets/estados.dart';
import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

export '../tickets/estados.dart';

String humanizarEstado(String? value) {
  final raw = (value ?? '').trim();
  if (raw.isEmpty) return 'Desconocido';
  const labels = <String, String>{
    'PENDIENTE': 'Pendiente',
    'EN_REVISION': 'En revisión',
    'REPARADO': 'Reparado',
    'CERRADO': 'Cerrado',
    'CANCELADO': 'Cancelado',
    'ACTIVO': 'Activo',
    'DISPONIBLE': 'Disponible',
    'INACTIVO': 'Inactivo',
    'DADO_BAJA': 'Dado de baja',
    'OK': 'Ok',
    'FALLA_REPORTADA': 'Falla reportada',
    'EN_REPARACION': 'En reparación',
    'APLICADO': 'Aplicado',
    'CON_FALLA': 'Con falla',
    'OMITIDO': 'Omitido',
    'BORRADOR': 'Borrador',
    'ABIERTA': 'Abierta',
    'CARGADA': 'Cargada',
  };
  final known = labels[raw.toUpperCase()];
  if (known != null) return known;
  final words = raw
      .toLowerCase()
      .replaceAll(RegExp(r'[_-]+'), ' ')
      .replaceAll(RegExp(r'\s+'), ' ');
  return words.isEmpty
      ? 'Desconocido'
      : '${words[0].toUpperCase()}${words.substring(1)}';
}

/// Etiqueta de estado del ticket, adaptada al flujo de solicitudes.
String humanizarEstadoTicket(String? estado, {String tipo = 'FALLA'}) {
  if ((estado ?? '').toUpperCase() == 'REPARADO' &&
      tipo.toUpperCase() == 'SOLICITUD') {
    return 'Completado';
  }
  return humanizarEstado(estado);
}


({List<T> abiertos, List<T> cerrados}) particionarTickets<T>(
  List<T> tickets,
  String Function(T) estado,
) {
  final cerrados = tickets
      .where((ticket) => esTicketCerrado(estado(ticket)))
      .toList();
  final abiertos = tickets
      .where((ticket) => !esTicketCerrado(estado(ticket)))
      .toList();
  return (abiertos: abiertos, cerrados: cerrados);
}

Color colorEstadoTicket(
  String estado,
  AppColorPalette palette, {
  String tipo = 'FALLA',
}) {
  final isDark = palette.background.computeLuminance() < 0.5;
  switch (estado.toUpperCase()) {
    case 'PENDIENTE':
      return isDark ? const Color(0xFFFBBF24) : const Color(0xFFB7791F);
    case 'EN_REVISION':
      return isDark ? const Color(0xFF60A5FA) : const Color(0xFF2563A6);
    case 'REPARADO':
      return isDark ? const Color(0xFF34D399) : const Color(0xFF16805D);
    case 'CERRADO':
      return isDark
          ? const Color(0xFFCBD5E1)
          : const Color(0xFF475569);
    case 'CANCELADO':
      return isDark ? const Color(0xFFF87171) : const Color(0xFFB43B43);
    case 'APLICADO':
      return isDark ? const Color(0xFF34D399) : const Color(0xFF16805D);
    case 'CON_FALLA':
      return isDark ? const Color(0xFFF87171) : const Color(0xFFB43B43);
    case 'OMITIDO':
      return isDark ? const Color(0xFFFBBF24) : const Color(0xFF946200);
    default:
      return palette.mutedForeground;
  }
}

Color fondoEstadoTicket(
  String estado,
  AppColorPalette palette, {
  double opacidad = 0.12,
}) {
  if (estado.toUpperCase() != 'CERRADO') {
    return colorEstadoTicket(estado, palette).withValues(alpha: opacidad);
  }
  return palette.background.computeLuminance() < 0.5
      ? const Color(0xFF1E293B)
      : const Color(0xFFF1F5F9);
}

/// Color único para las etiquetas de estado de equipos y ubicaciones.
Color colorEstadoEquipo(String estado, AppColorPalette palette) {
  switch (estado.toUpperCase()) {
    case 'OK':
    case 'ACTIVO':
    case 'DISPONIBLE':
      return _esOscuro(palette)
          ? const Color(0xFFBBF7D0)
          : const Color(0xFF15803D);
    case 'FALLA_REPORTADA':
      return _esOscuro(palette)
          ? const Color(0xFFFECACA)
          : const Color(0xFF991B1B);
    case 'EN_REPARACION':
      return _esOscuro(palette)
          ? const Color(0xFFFEF08A)
          : const Color(0xFF854D0E);
    case 'REPARADO':
      return _esOscuro(palette)
          ? const Color(0xFF99F6E4)
          : const Color(0xFF115E59);
    case 'INACTIVO':
      return _esOscuro(palette)
          ? const Color(0xFFBFDBFE)
          : const Color(0xFF1D4ED8);
    case 'DADO_BAJA':
      return palette.mutedForeground;
    default:
      return palette.mutedForeground;
  }
}

Color colorIndicadorEstadoEquipo(String estado, AppColorPalette palette) {
  switch (estado.toUpperCase()) {
    case 'OK':
    case 'ACTIVO':
    case 'DISPONIBLE':
      return const Color(0xFF22C55E);
    case 'FALLA_REPORTADA':
      return const Color(0xFFEF4444);
    case 'EN_REPARACION':
      return const Color(0xFFEAB308);
    case 'REPARADO':
      return const Color(0xFF14B8A6);
    case 'INACTIVO':
      return const Color(0xFF3B82F6);
    default:
      return palette.mutedForeground;
  }
}

Color fondoEstadoEquipo(String estado, AppColorPalette palette) {
  final lower = estado.toUpperCase();
  final color = switch (lower) {
    'OK' || 'ACTIVO' || 'DISPONIBLE' => const Color(0xFF22C55E),
    'FALLA_REPORTADA' => const Color(0xFFEF4444),
    'EN_REPARACION' => const Color(0xFFEAB308),
    'REPARADO' => const Color(0xFF14B8A6),
    'INACTIVO' => const Color(0xFF3B82F6),
    _ => palette.secondary,
  };
  return color.withValues(alpha: _esOscuro(palette) ? .2 : .16);
}

Color bordeEstadoEquipo(String estado, AppColorPalette palette) {
  final lower = estado.toUpperCase();
  if (_esOscuro(palette)) {
    final color = switch (lower) {
      'OK' || 'ACTIVO' || 'DISPONIBLE' => const Color(0xFF4ADE80),
      'FALLA_REPORTADA' => const Color(0xFFF87171),
      'EN_REPARACION' => const Color(0xFFFACC15),
      'REPARADO' => const Color(0xFF2DD4BF),
      'INACTIVO' => const Color(0xFF60A5FA),
      _ => palette.border,
    };
    return color.withValues(alpha: .6);
  }
  return switch (lower) {
    'OK' || 'ACTIVO' || 'DISPONIBLE' => const Color(0xFF86EFAC),
    'FALLA_REPORTADA' => const Color(0xFFFCA5A5),
    'EN_REPARACION' => const Color(0xFFFDE047),
    'REPARADO' => const Color(0xFF5EEAD4),
    'INACTIVO' => const Color(0xFF93C5FD),
    _ => palette.border,
  };
}

bool _esOscuro(AppColorPalette palette) =>
    palette.background.computeLuminance() < .5;

/// Estados técnicos vivos que pueden superponerse a un plano cacheado.
typedef EstadoVivoEquipo = ({String tecnico, String operativo});

String estadoVisualEquipo(String tecnico, String operativo) {
  if (operativo == 'DADO_BAJA') return 'DADO_BAJA';
  if (tecnico == 'OK' && operativo != 'ACTIVO') return 'INACTIVO';
  return tecnico;
}
