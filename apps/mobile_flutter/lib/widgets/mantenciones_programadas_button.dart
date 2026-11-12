import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

class MantencionesProgramadasButton extends StatelessWidget {
  final int? pendientes;
  final VoidCallback onPressed;

  const MantencionesProgramadasButton({
    super.key,
    required this.onPressed,
    this.pendientes,
  });

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final icon = Icon(
      Icons.event_note_outlined,
      color: palette.mutedForeground,
    );
    return Semantics(
      button: true,
      label: 'Mantenciones programadas',
      child: IconButton(
        tooltip: 'Mantenciones programadas',
        onPressed: onPressed,
        icon: pendientes != null && pendientes! > 0
            ? Badge(label: Text('$pendientes'), child: icon)
            : icon,
      ),
    );
  }
}
