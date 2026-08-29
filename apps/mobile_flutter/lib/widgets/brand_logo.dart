import 'package:flutter/material.dart';

/// Logo de la institución (ticket 8). Si hay [logoUrl] lo descarga vía
/// `Image.network` (el endpoint público de assets sirve cache headers
/// inmutables); si no hay logo, falla la descarga, o el snapshot todavía es
/// el genérico, cae al ícono de build_circle con el color de marca actual.
class BrandLogo extends StatelessWidget {
  final String? logoUrl;
  final double size;
  final Color fallbackColor;

  const BrandLogo({
    super.key,
    required this.logoUrl,
    required this.size,
    required this.fallbackColor,
  });

  @override
  Widget build(BuildContext context) {
    final url = logoUrl;
    if (url == null || url.isEmpty) {
      return Icon(Icons.build_circle, size: size, color: fallbackColor);
    }
    return Image.network(
      url,
      width: size,
      height: size,
      fit: BoxFit.contain,
      errorBuilder: (context, error, stackTrace) =>
          Icon(Icons.build_circle, size: size, color: fallbackColor),
      loadingBuilder: (context, child, progress) {
        if (progress == null) return child;
        return Icon(Icons.build_circle, size: size, color: fallbackColor);
      },
    );
  }
}
