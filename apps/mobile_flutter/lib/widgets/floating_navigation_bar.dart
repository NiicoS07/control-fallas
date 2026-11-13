import 'dart:ui';

import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

class FloatingNavigationItem {
  final IconData icon;
  final IconData selectedIcon;
  final String label;
  final int badgeCount;

  const FloatingNavigationItem({
    required this.icon,
    required this.selectedIcon,
    required this.label,
    this.badgeCount = 0,
  });
}

class FloatingNavigationBar extends StatelessWidget {
  final List<FloatingNavigationItem> items;
  final int selectedIndex;
  final ValueChanged<int> onSelected;

  const FloatingNavigationBar({
    super.key,
    required this.items,
    required this.selectedIndex,
    required this.onSelected,
  });

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final palette = Theme.of(context).extension<AppColorPalette>() ??
        (dark ? AppTheme.darkPalette : AppTheme.lightPalette);
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    final duration = Duration(milliseconds: reduceMotion ? 0 : 180);
    final itemCount = items.length;
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(26, 0, 26, 22),
        child: LayoutBuilder(
          builder: (context, constraints) {
            final gap = 6.0;
            final unitWidth = (constraints.maxWidth - 20 - gap * (itemCount - 1)) / (itemCount + 1.2);
            return ClipRRect(
              borderRadius: BorderRadius.circular(30),
              child: BackdropFilter(
                filter: ImageFilter.blur(sigmaX: 14, sigmaY: 14),
                child: Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: dark
                        ? AppTheme.floatingNavigationDarkSurface
                        : AppTheme.floatingNavigationLightSurface,
                    borderRadius: BorderRadius.circular(30),
                    border: Border.all(
                      color: dark
                          ? AppTheme.floatingNavigationDarkBorder
                          : AppTheme.floatingNavigationLightBorder,
                    ),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      for (var index = 0; index < items.length; index++) ...[
                        if (index > 0) const SizedBox(width: 6),
                        _NavigationItemButton(
                          item: items[index],
                          index: index,
                          total: items.length,
                          selected: index == selectedIndex,
                          width: unitWidth * (index == selectedIndex ? 2.2 : 1),
                          duration: duration,
                          selectedBackground: palette.primary,
                          selectedForeground: palette.primaryForeground,
                          inactiveForeground: dark
                              ? AppTheme.floatingNavigationDarkInactive
                              : AppTheme.floatingNavigationLightInactive,
                          badgeColor: palette.destructive,
                          onTap: () => onSelected(index),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}

class _NavigationItemButton extends StatelessWidget {
  final FloatingNavigationItem item;
  final int index;
  final int total;
  final bool selected;
  final double width;
  final Duration duration;
  final Color selectedBackground;
  final Color selectedForeground;
  final Color inactiveForeground;
  final Color badgeColor;
  final VoidCallback onTap;

  const _NavigationItemButton({
    required this.item,
    required this.index,
    required this.total,
    required this.selected,
    required this.width,
    required this.duration,
    required this.selectedBackground,
    required this.selectedForeground,
    required this.inactiveForeground,
    required this.badgeColor,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final foreground = selected ? selectedForeground : inactiveForeground;
    final novelty = item.badgeCount > 0
        ? '${item.badgeCount > 9 ? '9+' : item.badgeCount} novedades'
        : '';
    return Semantics(
      button: true,
      selected: selected,
      label: 'Tab ${index + 1} de $total, ${item.label}${novelty.isEmpty ? '' : ', $novelty'}${selected ? ', seleccionado' : ''}',
      child: ExcludeSemantics(
        child: AnimatedContainer(
          duration: duration,
          curve: Curves.easeOutCubic,
          width: width,
          height: 48,
          decoration: BoxDecoration(
            color: selected ? selectedBackground : Colors.transparent,
            borderRadius: BorderRadius.circular(24),
          ),
          child: Material(
            color: Colors.transparent,
            child: InkWell(
              onTap: onTap,
              borderRadius: BorderRadius.circular(24),
              child: Stack(
                alignment: Alignment.center,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(selected ? item.selectedIcon : item.icon, size: 22, color: foreground),
                      if (selected) ...[
                        const SizedBox(width: 7),
                        Flexible(
                          child: Text(
                            item.label,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(color: foreground, fontSize: 13.5, fontWeight: FontWeight.w600),
                          ),
                        ),
                      ],
                    ],
                  ),
                  if (item.badgeCount > 0)
                    Positioned(
                      top: 5,
                      right: 5,
                      child: Container(
                        constraints: const BoxConstraints(minWidth: 8, minHeight: 8),
                        padding: item.badgeCount > 0 ? const EdgeInsets.symmetric(horizontal: 4, vertical: 1) : EdgeInsets.zero,
                        decoration: BoxDecoration(color: badgeColor, shape: BoxShape.circle),
                        child: item.badgeCount > 0
                            ? Text(item.badgeCount > 9 ? '9+' : '${item.badgeCount}', style: const TextStyle(color: Colors.white, fontSize: 9, fontWeight: FontWeight.w700))
                            : null,
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
