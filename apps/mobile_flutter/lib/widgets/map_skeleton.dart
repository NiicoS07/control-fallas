import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// Placeholder geométrico para mapas, planos y sus listas relacionadas.
class MapSkeleton extends StatefulWidget {
  final int filas;
  final int columnas;
  final double densidad;
  final bool mostrarPisos;
  final bool mostrarCabecera;
  final bool mostrarListaTickets;

  const MapSkeleton({
    super.key,
    this.filas = 5,
    this.columnas = 9,
    this.densidad = 1,
    this.mostrarPisos = false,
    this.mostrarCabecera = false,
    this.mostrarListaTickets = false,
  });

  @override
  State<MapSkeleton> createState() => _MapSkeletonState();
}

class _MapSkeletonState extends State<MapSkeleton>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1200),
  )..repeat(reverse: true);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _controller.stop();
    } else if (!_controller.isAnimating) {
      _controller.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final disableAnimations = MediaQuery.disableAnimationsOf(context);
    final rows = widget.mostrarPisos ? 2 : 1;
    return AnimatedBuilder(
      animation: _controller,
      builder: (context, child) => Opacity(
        opacity: disableAnimations ? 0.78 : 0.55 + (_controller.value * 0.45),
        child: child,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (var floor = 0; floor < rows; floor++)
            Container(
              margin: EdgeInsets.all(12 * widget.densidad),
              padding: EdgeInsets.all(16 * widget.densidad),
              decoration: BoxDecoration(
                color: palette.card,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: palette.border),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (widget.mostrarCabecera || widget.mostrarPisos) ...[
                    _block(palette, width: 150 * widget.densidad, height: 18 * widget.densidad),
                    SizedBox(height: 12 * widget.densidad),
                  ],
                  LayoutBuilder(
                    builder: (context, constraints) {
                      final gap = 5 * widget.densidad;
                      final cell = ((constraints.maxWidth - (widget.columnas - 1) * gap) / widget.columnas)
                          .clamp(12.0, 48.0) * widget.densidad;
                      return Wrap(
                        spacing: gap,
                        runSpacing: gap,
                        children: List.generate(
                          widget.filas * widget.columnas,
                          (_) => _block(palette, width: cell, height: cell),
                        ),
                      );
                    },
                  ),
                  if (widget.mostrarListaTickets) ...[
                    SizedBox(height: 18 * widget.densidad),
                    for (var ticket = 0; ticket < 3; ticket++) ...[
                      _block(palette, height: 42 * widget.densidad),
                      SizedBox(height: 8 * widget.densidad),
                    ],
                  ],
                ],
              ),
            ),
        ],
      ),
    );
  }

  Widget _block(AppColorPalette palette, {double? width, required double height}) {
    return Container(
      width: width,
      height: height,
      decoration: BoxDecoration(
        color: palette.secondary,
        borderRadius: BorderRadius.circular(7),
      ),
    );
  }
}
