import 'dart:async';
import 'package:flutter/material.dart';

enum ActionButtonVariant { elevated, outlined, filled }

/// Mantiene el texto visible y bloquea el segundo toque hasta terminar.
/// El llamador conserva la validación y los mensajes de error del flujo.
class AsyncActionButton extends StatefulWidget {
  final FutureOr<void> Function()? onPressed;
  final Widget label;
  final Widget? icon;
  final ButtonStyle? style;
  final ActionButtonVariant variant;
  final bool busy;

  const AsyncActionButton({
    super.key,
    required this.onPressed,
    required this.label,
    this.icon,
    this.style,
    this.variant = ActionButtonVariant.elevated,
    this.busy = false,
  });

  @override
  State<AsyncActionButton> createState() => _AsyncActionButtonState();
}

class _AsyncActionButtonState extends State<AsyncActionButton> {
  bool _running = false;

  Future<void> _run() async {
    if (_running || widget.busy || widget.onPressed == null) return;
    setState(() => _running = true);
    try {
      await widget.onPressed!();
    } finally {
      if (mounted) setState(() => _running = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final busy = _running || widget.busy;
    final reducedMotion =
        MediaQuery.disableAnimationsOf(context) ||
        MediaQuery.accessibleNavigationOf(context);
    final leading = busy
        ? SizedBox.square(
            dimension: 16,
            child: Builder(
              builder: (buttonContext) => CircularProgressIndicator(
                color: DefaultTextStyle.of(buttonContext).style.color,
                strokeWidth: 2,
                value: reducedMotion ? .75 : null,
                semanticsLabel: 'En curso',
              ),
            ),
          )
        : widget.icon;
    final content = Row(
      mainAxisSize: MainAxisSize.min,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        if (leading != null) ...[leading, const SizedBox(width: 8)],
        Flexible(child: widget.label),
      ],
    );
    final onPressed = busy || widget.onPressed == null ? null : _run;
    return Semantics(
      liveRegion: busy,
      child: switch (widget.variant) {
        ActionButtonVariant.elevated => ElevatedButton(
          onPressed: onPressed,
          style: widget.style,
          child: content,
        ),
        ActionButtonVariant.outlined => OutlinedButton(
          onPressed: onPressed,
          style: widget.style,
          child: content,
        ),
        ActionButtonVariant.filled => FilledButton(
          onPressed: onPressed,
          style: widget.style,
          child: content,
        ),
      },
    );
  }
}
