import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';

/// Envuelve la app con un contador de fps oculto.
///
/// Mantén pulsado ~0,5 s el rincón superior derecho para mostrarlo u
/// ocultarlo. Mientras está visible mantiene un punto girando para que la app
/// pida fotogramas de forma continua; así la lectura refleja la frecuencia
/// real de la pantalla (60/120) y no la de una pantalla en reposo.
class FpsOverlay extends StatefulWidget {
  const FpsOverlay({super.key, required this.child});

  final Widget child;

  @override
  State<FpsOverlay> createState() => _FpsOverlayState();
}

class _FpsOverlayState extends State<FpsOverlay>
    with SingleTickerProviderStateMixin {
  late final AnimationController _spin = AnimationController(
    vsync: this,
    duration: const Duration(seconds: 1),
  );

  final ValueNotifier<int> _fps = ValueNotifier<int>(0);
  int _frames = 0;
  Stopwatch? _window;
  bool _visible = false;

  @override
  void dispose() {
    _stop();
    _spin.dispose();
    _fps.dispose();
    super.dispose();
  }

  void _onTimings(List<FrameTiming> timings) {
    final window = _window;
    if (window == null) return;
    _frames += timings.length;
    if (window.elapsedMilliseconds >= 1000) {
      _fps.value = (_frames * 1000 / window.elapsedMilliseconds).round();
      _frames = 0;
      window.reset();
    }
  }

  void _start() {
    _frames = 0;
    _window = Stopwatch()..start();
    SchedulerBinding.instance.addTimingsCallback(_onTimings);
    _spin.repeat();
  }

  void _stop() {
    SchedulerBinding.instance.removeTimingsCallback(_onTimings);
    _window?.stop();
    _window = null;
    _spin.stop();
  }

  void _toggle() {
    setState(() => _visible = !_visible);
    _visible ? _start() : _stop();
  }

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.of(context).padding.top;
    return Stack(
      textDirection: TextDirection.ltr,
      children: [
        Positioned.fill(child: widget.child),
        Positioned(
          top: 0,
          right: 0,
          width: 56,
          height: top + 40,
          child: GestureDetector(
            behavior: HitTestBehavior.translucent,
            onLongPress: _toggle,
          ),
        ),
        if (_visible)
          Positioned(
            top: top + 4,
            left: 8,
            child: IgnorePointer(
              child: Directionality(
                textDirection: TextDirection.ltr,
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0xCC000000),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      RotationTransition(
                        turns: _spin,
                        child: const Icon(
                          Icons.circle,
                          size: 8,
                          color: Color(0xFF9CC3F5),
                        ),
                      ),
                      const SizedBox(width: 6),
                      ValueListenableBuilder<int>(
                        valueListenable: _fps,
                        builder: (_, fps, __) => Text(
                          '$fps fps',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            decoration: TextDecoration.none,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}
