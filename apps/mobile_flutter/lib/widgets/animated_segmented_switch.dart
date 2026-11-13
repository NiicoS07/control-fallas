import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

class AnimatedSegment<T> {
  final T value;
  final String label;
  final String semanticsLabel;
  final int? count;
  final int newCount;

  const AnimatedSegment({
    required this.value,
    required this.label,
    required this.semanticsLabel,
    this.count,
    this.newCount = 0,
  });
}

class AnimatedSegmentedSwitch<T> extends StatelessWidget {
  final List<AnimatedSegment<T>> segments;
  final T selected;
  final ValueChanged<T> onChanged;
  final Color? trackColor;
  final Color? activeColor;
  final Color? activeTextColor;
  final Color? inactiveTextColor;
  final Color? countColor;
  final Color? countBackgroundColor;

  const AnimatedSegmentedSwitch({
    super.key,
    required this.segments,
    required this.selected,
    required this.onChanged,
    this.trackColor,
    this.activeColor,
    this.activeTextColor,
    this.inactiveTextColor,
    this.countColor,
    this.countBackgroundColor,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final primary = activeColor ?? theme.colorScheme.primary;
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    final duration = Duration(milliseconds: reduceMotion ? 0 : 200);
    final index = segments.indexWhere((segment) => segment.value == selected);
    final safeIndex = index < 0 ? 0 : index;

    return Semantics(
      container: true,
      child: LayoutBuilder(
        builder: (context, constraints) {
          final width = constraints.maxWidth / segments.length;
          return Container(
            height: 44,
            padding: const EdgeInsets.all(3),
            decoration: BoxDecoration(
              color: trackColor ?? theme.colorScheme.surfaceContainerHighest,
              borderRadius: BorderRadius.circular(24),
            ),
            child: Stack(
              children: [
                AnimatedPositioned(
                  duration: duration,
                  curve: Curves.easeOutCubic,
                  left: safeIndex * width,
                  top: 0,
                  bottom: 0,
                  width: width,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: primary,
                      borderRadius: BorderRadius.circular(22),
                    ),
                  ),
                ),
                Row(
                  children: [
                    for (var i = 0; i < segments.length; i++)
                      Expanded(
                        child: _SegmentOption<T>(
                          segment: segments[i],
                          selected: i == safeIndex,
                          duration: duration,
                          activeTextColor: activeTextColor,
                          inactiveTextColor: inactiveTextColor,
                          countColor: countColor,
                          countBackgroundColor: countBackgroundColor,
                          onTap: () {
                            if (segments[i].value == selected) return;
                            HapticFeedback.selectionClick();
                            onChanged(segments[i].value);
                          },
                        ),
                      ),
                  ],
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _SegmentOption<T> extends StatelessWidget {
  final AnimatedSegment<T> segment;
  final bool selected;
  final Duration duration;
  final Color? activeTextColor;
  final Color? inactiveTextColor;
  final Color? countColor;
  final Color? countBackgroundColor;
  final VoidCallback onTap;

  const _SegmentOption({
    required this.segment,
    required this.selected,
    required this.duration,
    this.activeTextColor,
    this.inactiveTextColor,
    this.countColor,
    this.countBackgroundColor,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final activeColor = activeTextColor ?? theme.colorScheme.onPrimary;
    final idleColor = inactiveTextColor ?? theme.colorScheme.onSurfaceVariant;
    return Semantics(
      button: true,
      selected: selected,
      label:
          '${segment.semanticsLabel}${segment.count == null ? '' : ', ${segment.count} abiertas'}${segment.newCount > 0 ? ', ${segment.newCount > 9 ? '9+' : segment.newCount} nuevas' : ''}${selected ? ', seleccionado' : ''}',
      child: ExcludeSemantics(
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            borderRadius: BorderRadius.circular(22),
            onTap: onTap,
            child: Stack(
              children: [
                Center(
                  child: AnimatedDefaultTextStyle(
                    duration: duration,
                    curve: Curves.easeOutCubic,
                    style: theme.textTheme.labelLarge!.copyWith(
                      color: selected ? activeColor : idleColor,
                      fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                      fontSize: 12,
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Flexible(
                          child: AnimatedSwitcher(
                            duration: duration,
                            child: Text(
                              segment.label,
                              key: ValueKey(
                                '${segment.value}-${segment.label}',
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ),
                        if (segment.count != null) ...[
                          const SizedBox(width: 4),
                          AnimatedContainer(
                            duration: duration,
                            padding: const EdgeInsets.symmetric(
                              horizontal: 6,
                              vertical: 2,
                            ),
                            decoration: BoxDecoration(
                              color: selected
                                  ? (countBackgroundColor ?? activeColor.withValues(alpha: 0.18))
                                  : (countBackgroundColor ?? theme.colorScheme.surface),
                              borderRadius: BorderRadius.circular(20),
                            ),
                            child: Text(
                              '${segment.count}',
                              style: TextStyle(
                                fontSize: 10,
                                color: countColor ?? (selected ? activeColor : idleColor),
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                if (segment.newCount > 0)
                  Positioned(
                    top: 2,
                    right: 5,
                    child: Container(
                      constraints: const BoxConstraints(
                        minWidth: 8,
                        minHeight: 8,
                      ),
                      padding: segment.newCount > 1
                          ? const EdgeInsets.symmetric(
                              horizontal: 4,
                              vertical: 1,
                            )
                          : EdgeInsets.zero,
                      decoration: BoxDecoration(
                        color: theme.colorScheme.tertiary,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: segment.newCount > 1
                          ? Text(
                              segment.newCount > 9
                                  ? '9+'
                                  : '${segment.newCount}',
                              style: TextStyle(
                                color: theme.colorScheme.onTertiary,
                                fontSize: 9,
                                fontWeight: FontWeight.w700,
                              ),
                            )
                          : const SizedBox(width: 8, height: 8),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
