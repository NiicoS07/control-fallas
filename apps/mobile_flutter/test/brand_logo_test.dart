import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/widgets/brand_logo.dart';

Uint8List _bytes(String s) => Uint8List.fromList(utf8.encode(s));

const _svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4" fill="#1D3A6B"/></svg>';

// PNG 1x1 válido.
final _png = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
);

Widget _host(BrandLogo logo) => MaterialApp(home: Scaffold(body: Center(child: logo)));

void main() {
  test('looksLikeSvg detecta SVG con prólogo XML y comentarios', () {
    expect(BrandLogo.looksLikeSvg(_bytes(_svg)), isTrue);
    expect(
      BrandLogo.looksLikeSvg(_bytes('<?xml version="1.0"?>\n<!-- x -->\n$_svg')),
      isTrue,
    );
    expect(BrandLogo.looksLikeSvg(_bytes('<html></html>')), isFalse);
    expect(BrandLogo.looksLikeSvg(Uint8List.fromList(_png)), isFalse);
  });

  testWidgets('dibuja un SVG con SvgPicture', (tester) async {
    await tester.pumpWidget(_host(BrandLogo(
      logoUrl: 'http://test/svg-1',
      size: 32,
      fallbackColor: Colors.red,
      loader: (_) async => _bytes(_svg),
    )));
    await tester.pump();
    await tester.pump();
    expect(find.byType(SvgPicture), findsOneWidget);
    expect(find.byType(ControlFallasSymbol), findsNothing);
  });

  testWidgets('dibuja un PNG con Image.memory', (tester) async {
    await tester.pumpWidget(_host(BrandLogo(
      logoUrl: 'http://test/png-1',
      size: 32,
      fallbackColor: Colors.red,
      loader: (_) async => Uint8List.fromList(_png),
    )));
    await tester.pump();
    await tester.pump();
    expect(find.byType(Image), findsOneWidget);
    expect(find.byType(SvgPicture), findsNothing);
  });

  testWidgets('cae al símbolo de marca sin URL o si la descarga falla', (tester) async {
    await tester.pumpWidget(_host(const BrandLogo(
      logoUrl: null,
      size: 32,
      fallbackColor: Colors.red,
    )));
    expect(find.byType(ControlFallasSymbol), findsOneWidget);

    await tester.pumpWidget(_host(BrandLogo(
      logoUrl: 'http://test/falla',
      size: 32,
      fallbackColor: Colors.red,
      loader: (_) async => throw Exception('sin red'),
    )));
    await tester.pump();
    await tester.pump();
    expect(find.byType(ControlFallasSymbol), findsOneWidget);
  });
}
