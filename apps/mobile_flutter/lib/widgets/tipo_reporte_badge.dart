import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

/// Etiqueta neutra que distingue una SOLICITUD de una FALLA en las listas y
/// el detalle de tickets del soporte. El color de las tarjetas se reserva
/// para el estado, así que esta etiqueta es siempre gris: esquinas
/// redondeadas, sin sombra dura de color. No se dibuja para una FALLA (es el
/// tipo implícito de siempre, ya se distingue por el resto de la tarjeta).
class TipoReporteBadge extends StatelessWidget {
  final String? tipo;

  const TipoReporteBadge({super.key, required this.tipo});

  @override
  Widget build(BuildContext context) {
    if (tipo != 'SOLICITUD') return const SizedBox.shrink();
    final palette = context.palette;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: palette.secondary,
        borderRadius: BorderRadius.circular(6),
        border: Border.all(color: palette.border),
      ),
      child: Text(
        'Solicitud',
        style: TextStyle(color: palette.mutedForeground, fontSize: 10, fontWeight: FontWeight.w700),
      ),
    );
  }
}
