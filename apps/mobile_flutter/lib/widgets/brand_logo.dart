import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:http/http.dart' as http;

/// Descarga los bytes del logo. Se puede reemplazar en pruebas.
typedef LogoBytesLoader = Future<Uint8List> Function(String url);

Future<Uint8List> _defaultLoader(String url) async {
  final response = await http.get(Uri.parse(url));
  if (response.statusCode != 200) {
    throw http.ClientException('Logo HTTP ${response.statusCode}', Uri.parse(url));
  }
  return response.bodyBytes;
}

/// Logo de la institución (ticket 8). Si hay [logoUrl] descarga los bytes y
/// decide el formato por contenido: el endpoint público de assets no tiene
/// extensión en la URL y el logo puede ser PNG, WebP o SVG (ya saneado por el
/// backend; `flutter_svg` además no ejecuta scripts). Si no hay logo, falla la
/// descarga o el formato no se puede dibujar, cae al ícono de build_circle con
/// el color de marca actual.
class BrandLogo extends StatefulWidget {
  final String? logoUrl;
  final double size;
  final Color fallbackColor;
  final LogoBytesLoader? loader;

  const BrandLogo({
    super.key,
    required this.logoUrl,
    required this.size,
    required this.fallbackColor,
    this.loader,
  });

  /// True si [bytes] empieza (tras BOM, espacios, prólogo XML y comentarios)
  /// con `<svg`. Los assets son inmutables por URL, así que se cachean.
  static bool looksLikeSvg(Uint8List bytes) {
    final head = String.fromCharCodes(
      bytes.length > 2048 ? bytes.sublist(0, 2048) : bytes,
    );
    final stripped = head
        .replaceFirst('ï»¿', '')
        .replaceFirst(RegExp(r'^\s+'), '')
        .replaceFirst(RegExp(r'^<\?xml[^>]*\?>\s*', caseSensitive: false), '')
        .replaceFirst(RegExp(r'^(?:<!--[\s\S]*?-->\s*)+'), '');
    return RegExp(r'^<svg[\s>]').hasMatch(stripped);
  }

  @override
  State<BrandLogo> createState() => _BrandLogoState();
}

class _BrandLogoState extends State<BrandLogo> {
  static final Map<String, Uint8List> _cache = {};

  Future<Uint8List>? _future;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(BrandLogo oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.logoUrl != widget.logoUrl) _load();
  }

  void _load() {
    final url = widget.logoUrl;
    if (url == null || url.isEmpty) {
      _future = null;
      return;
    }
    final cached = _cache[url];
    if (cached != null) {
      _future = Future.value(cached);
      return;
    }
    _future = (widget.loader ?? _defaultLoader)(url).then((bytes) {
      _cache[url] = bytes;
      return bytes;
    });
  }

  Widget _fallback() =>
      Icon(Icons.build_circle, size: widget.size, color: widget.fallbackColor);

  @override
  Widget build(BuildContext context) {
    final future = _future;
    if (future == null) return _fallback();
    return FutureBuilder<Uint8List>(
      future: future,
      builder: (context, snapshot) {
        if (snapshot.hasError || !snapshot.hasData) return _fallback();
        final bytes = snapshot.data!;
        if (BrandLogo.looksLikeSvg(bytes)) {
          return SvgPicture.memory(
            bytes,
            width: widget.size,
            height: widget.size,
            fit: BoxFit.contain,
            placeholderBuilder: (_) => _fallback(),
          );
        }
        return Image.memory(
          bytes,
          width: widget.size,
          height: widget.size,
          fit: BoxFit.contain,
          errorBuilder: (context, error, stackTrace) => _fallback(),
        );
      },
    );
  }
}
