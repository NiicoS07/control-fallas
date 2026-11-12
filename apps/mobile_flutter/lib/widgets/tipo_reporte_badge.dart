import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

/// Etiqueta neutra que distingue el tipo de ticket en las listas y
/// el detalle de tickets del soporte. El color de las tarjetas se reserva
/// para el estado, así que esta etiqueta es siempre neutra. También identifica
/// fallas de forma explícita en las listas de soporte.
class TipoReporteBadge extends StatelessWidget {
  final String? tipo;

  const TipoReporteBadge({super.key, required this.tipo});

  @override
  Widget build(BuildContext context) {
    if (tipo != 'SOLICITUD' && tipo != 'FALLA' && tipo != 'MANTENCION') {
      return const SizedBox.shrink();
    }
    final palette = context.palette;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: palette.secondary,
        borderRadius: BorderRadius.circular(6),
        border: Border.all(color: palette.border),
      ),
      child: Text(
        tipo == 'SOLICITUD'
            ? 'Solicitud'
            : tipo == 'MANTENCION'
                ? 'Mantención'
                : 'Falla',
        style: TextStyle(
          color: palette.mutedForeground,
          fontSize: 10,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}
