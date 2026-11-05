import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_scanner/mobile_scanner.dart' show MobileScannerErrorCode;
import 'package:mobile_flutter/theme/app_theme.dart';
import 'package:mobile_flutter/widgets/codigo_manual.dart';

/// Pruebas de la interfaz del código escrito a mano: lo que ve el técnico
/// cuando la cámara no está (emulador, permiso denegado) y cuando la abre a
/// propósito sobre la cámara.
///
/// La cámara en sí no se puede levantar en un test, y por eso el formulario
/// y la pantalla sin cámara viven aparte de `QRScannerScreen`.
Widget _app(Widget hijo) => MaterialApp(
      theme: AppTheme.lightTheme,
      home: Scaffold(body: SingleChildScrollView(child: hijo)),
    );

void main() {
  group('motivoSinCamara', () {
    test('cada causa tiene su texto, sin códigos crudos', () {
      expect(
        motivoSinCamara(MobileScannerErrorCode.permissionDenied),
        'La app no tiene permiso para usar la cámara.',
      );
      expect(
        motivoSinCamara(MobileScannerErrorCode.unsupported),
        'Este dispositivo no puede escanear códigos QR.',
      );
      expect(
        motivoSinCamara(MobileScannerErrorCode.genericError),
        'No se pudo usar la cámara en este dispositivo.',
      );
      expect(motivoSinCamara(null), contains('No se pudo usar la cámara'));
    });
  });

  group('FormularioCodigoManual', () {
    testWidgets('confirma el código normalizado: sin espacios y en mayúsculas',
        (tester) async {
      String? confirmado;
      await tester.pumpWidget(_app(FormularioCodigoManual(
        autofocus: false,
        onConfirmar: (codigo) => confirmado = codigo,
      )));

      await tester.enterText(find.byType(TextField), '  eqp-demo pc6 ');
      await tester.tap(find.text('Usar este código'));
      await tester.pump();

      expect(confirmado, 'EQP-DEMOPC6');
    });

    testWidgets('el campo vacío no llama al servidor: avisa y se queda',
        (tester) async {
      var llamadas = 0;
      await tester.pumpWidget(_app(FormularioCodigoManual(
        autofocus: false,
        onConfirmar: (_) => llamadas++,
      )));

      await tester.tap(find.text('Usar este código'));
      await tester.pump();

      expect(llamadas, 0);
      expect(
        find.text('Escribe el código que está en la etiqueta del equipo.'),
        findsOneWidget,
      );

      // Y al escribir algo, el aviso se va y sí confirma.
      await tester.enterText(find.byType(TextField), 'EQP-1');
      await tester.tap(find.text('Usar este código'));
      await tester.pump();
      expect(llamadas, 1);
      expect(
        find.text('Escribe el código que está en la etiqueta del equipo.'),
        findsNothing,
      );
    });

    testWidgets('nombra el equipo que se está confirmando', (tester) async {
      await tester.pumpWidget(_app(FormularioCodigoManual(
        autofocus: false,
        equipoEsperado: 'Computador Dell',
        onConfirmar: (_) {},
      )));

      expect(find.text('Código del equipo (Computador Dell)'), findsOneWidget);
    });

    testWidgets('sin equipo esperado no inventa un nombre', (tester) async {
      await tester.pumpWidget(
        _app(FormularioCodigoManual(autofocus: false, onConfirmar: (_) {})),
      );

      expect(find.text('Código del equipo'), findsOneWidget);
    });

    testWidgets('el atajo de depuración rellena y confirma el código del equipo',
        (tester) async {
      // Los tests corren en modo debug, que es justo donde el atajo existe.
      String? confirmado;
      await tester.pumpWidget(_app(FormularioCodigoManual(
        autofocus: false,
        equipoEsperado: 'Computador',
        codigoEsperado: 'EQP-DEMO-PC6',
        onConfirmar: (codigo) => confirmado = codigo,
      )));

      expect(find.text('Usar el código del equipo'), findsOneWidget);
      await tester.tap(find.text('Usar el código del equipo'));
      await tester.pump();

      expect(confirmado, 'EQP-DEMO-PC6');
    });

    testWidgets('sin código del equipo no hay atajo que mostrar',
        (tester) async {
      await tester.pumpWidget(_app(FormularioCodigoManual(
        autofocus: false,
        equipoEsperado: 'Computador',
        onConfirmar: (_) {},
      )));

      expect(find.text('Usar el código del equipo'), findsNothing);
    });

    testWidgets('ocupado: no se puede confirmar mientras la pantalla trabaja',
        (tester) async {
      var llamadas = 0;
      await tester.pumpWidget(_app(FormularioCodigoManual(
        autofocus: false,
        ocupado: true,
        codigoEsperado: 'EQP-1',
        onConfirmar: (_) => llamadas++,
      )));

      final boton = tester.widget<ElevatedButton>(find.byType(ElevatedButton));
      expect(boton.onPressed, isNull);
      await tester.tap(find.text('Usar el código del equipo'));
      await tester.pump();
      expect(llamadas, 0);
    });

    testWidgets('el botón Cerrar solo aparece cuando hay a dónde volver',
        (tester) async {
      await tester.pumpWidget(
        _app(FormularioCodigoManual(autofocus: false, onConfirmar: (_) {})),
      );
      expect(find.text('Cerrar'), findsNothing);

      var cerrado = false;
      await tester.pumpWidget(_app(FormularioCodigoManual(
        autofocus: false,
        onCerrar: () => cerrado = true,
        onConfirmar: (_) {},
      )));
      await tester.tap(find.text('Cerrar'));
      expect(cerrado, isTrue);
    });
  });

  group('PantallaCodigoManual (la cámara no está disponible)', () {
    testWidgets('dice por qué no hay cámara y ofrece escribir el código',
        (tester) async {
      await tester.pumpWidget(_app(PantallaCodigoManual(
        errorCamara: MobileScannerErrorCode.permissionDenied,
        equipoEsperado: 'Computador',
        onConfirmar: (_) {},
      )));

      expect(
        find.textContaining('La app no tiene permiso para usar la cámara.'),
        findsOneWidget,
      );
      expect(
        find.textContaining('Escribe el código que está en la etiqueta'),
        findsOneWidget,
      );
      expect(find.byType(FormularioCodigoManual), findsOneWidget);
      expect(find.text('Usar este código'), findsOneWidget);
    });

    testWidgets('un fallo cualquiera de la cámara también cae acá',
        (tester) async {
      await tester.pumpWidget(_app(PantallaCodigoManual(
        errorCamara: MobileScannerErrorCode.genericError,
        onConfirmar: (_) {},
      )));

      expect(
        find.textContaining('No se pudo usar la cámara en este dispositivo.'),
        findsOneWidget,
      );
    });

    testWidgets('el código escrito llega normalizado a quien la abrió',
        (tester) async {
      String? confirmado;
      await tester.pumpWidget(_app(PantallaCodigoManual(
        errorCamara: MobileScannerErrorCode.permissionDenied,
        onConfirmar: (codigo) => confirmado = codigo,
      )));

      await tester.enterText(find.byType(TextField), 'eqp-demo-pc8');
      await tester.tap(find.text('Usar este código'));
      await tester.pump();

      expect(confirmado, 'EQP-DEMO-PC8');
    });
  });
}
