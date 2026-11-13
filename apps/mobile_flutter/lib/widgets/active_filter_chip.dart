import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

class ActiveFilterChip extends StatelessWidget {
  final String label;
  final VoidCallback onRemove;

  const ActiveFilterChip({super.key, required this.label, required this.onRemove});

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return InputChip(
      label: Text(label, style: TextStyle(color: palette.foreground, fontSize: 12)),
      deleteIcon: Icon(Icons.close, size: 15, color: palette.mutedForeground),
      onDeleted: onRemove,
      visualDensity: VisualDensity.compact,
      backgroundColor: palette.secondary,
      side: BorderSide(color: palette.border),
      shape: const StadiumBorder(),
    );
  }
}
