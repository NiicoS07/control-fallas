import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

class SearchFilterRow extends StatelessWidget {
  final TextEditingController? controller;
  final String hintText;
  final String query;
  final ValueChanged<String>? onQueryChanged;
  final int activeFilterCount;
  final VoidCallback onFiltersTap;
  final Key? filterButtonKey;

  const SearchFilterRow({
    super.key,
    this.controller,
    this.hintText = 'Buscar...',
    this.query = '',
    this.onQueryChanged,
    this.activeFilterCount = 0,
    required this.onFiltersTap,
    this.filterButtonKey,
  });

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Row(
      children: [
        Expanded(
          child: SizedBox(
            height: 48,
            child: TextField(
              controller: controller,
              style: TextStyle(color: palette.foreground),
              decoration: InputDecoration(
                hintText: hintText,
                hintStyle: TextStyle(color: palette.mutedForeground),
                prefixIcon: Icon(Icons.search, color: palette.mutedForeground),
                suffixIcon: query.isNotEmpty
                    ? IconButton(
                        tooltip: 'Limpiar búsqueda',
                        icon: Icon(Icons.clear, color: palette.mutedForeground),
                        onPressed: () {
                          controller?.clear();
                          onQueryChanged?.call('');
                        },
                      )
                    : null,
                filled: true,
                fillColor: palette.secondary,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(14),
                  borderSide: BorderSide.none,
                ),
                contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              ),
              onChanged: onQueryChanged,
            ),
          ),
        ),
        const SizedBox(width: 10),
        SizedBox(
          width: 48,
          height: 48,
          child: Semantics(
            button: true,
            label: activeFilterCount > 0
                ? 'Filtros, $activeFilterCount activos'
                : 'Filtros',
            child: OutlinedButton(
              key: filterButtonKey,
              onPressed: onFiltersTap,
              style: OutlinedButton.styleFrom(
                padding: EdgeInsets.zero,
                backgroundColor: palette.secondary,
                foregroundColor: palette.foreground,
                side: BorderSide(color: palette.border),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              ),
              child: Stack(
                clipBehavior: Clip.none,
                children: [
                  const Icon(Icons.tune, size: 21),
                  if (activeFilterCount > 0)
                    Positioned(
                      right: -8,
                      top: -8,
                      child: Container(
                        constraints: const BoxConstraints(minWidth: 17, minHeight: 17),
                        padding: const EdgeInsets.symmetric(horizontal: 4),
                        decoration: BoxDecoration(color: palette.primary, shape: BoxShape.circle),
                        alignment: Alignment.center,
                        child: Text('$activeFilterCount', style: TextStyle(color: palette.primaryForeground, fontSize: 10, fontWeight: FontWeight.w700)),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}
