import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/widgets/async_action_button.dart';

Widget app(Widget child, {bool reduceMotion = false}) => MaterialApp(
  home: MediaQuery(
    data: MediaQueryData(disableAnimations: reduceMotion),
    child: Scaffold(body: Center(child: child)),
  ),
);

void main() {
  testWidgets(
    'deshabilita, conserva texto e impide doble envío hasta terminar',
    (tester) async {
      final pending = Completer<void>();
      var calls = 0;
      await tester.pumpWidget(
        app(
          AsyncActionButton(
            label: const Text('Guardar cambio'),
            onPressed: () async {
              calls++;
              await pending.future;
            },
          ),
        ),
      );
      // Dos eventos antes incluso del rebuild: también debe bloquearlos.
      await tester.tap(find.text('Guardar cambio'));
      await tester.tap(find.text('Guardar cambio'));
      await tester.pump();
      expect(calls, 1);
      expect(
        tester.widget<ElevatedButton>(find.byType(ElevatedButton)).onPressed,
        isNull,
      );
      expect(find.byType(CircularProgressIndicator), findsOneWidget);
      expect(find.text('Guardar cambio'), findsOneWidget);
      pending.complete();
      await tester.pumpAndSettle();
      expect(find.byType(CircularProgressIndicator), findsNothing);
      expect(
        tester.widget<ElevatedButton>(find.byType(ElevatedButton)).onPressed,
        isNotNull,
      );
    },
  );

  testWidgets(
    'restaura el botón si la acción falla y conserva el error del flujo',
    (tester) async {
      final pending = Completer<void>();
      String? error;
      await tester.pumpWidget(
        app(
          StatefulBuilder(
            builder: (context, setState) => Column(
              children: [
                AsyncActionButton(
                  label: const Text('Aplicar'),
                  onPressed: () async {
                    try {
                      await pending.future;
                    } catch (_) {
                      setState(
                        () => error =
                            'Otro soporte marcó este equipo; actualiza el detalle',
                      );
                    }
                  },
                ),
                if (error != null) Text(error!),
              ],
            ),
          ),
        ),
      );
      await tester.tap(find.text('Aplicar'));
      await tester.pump();
      pending.completeError(Exception('conflicto'));
      await tester.pumpAndSettle();
      expect(
        find.text('Otro soporte marcó este equipo; actualiza el detalle'),
        findsOneWidget,
      );
      expect(find.byType(CircularProgressIndicator), findsNothing);
      expect(
        tester.widget<ElevatedButton>(find.byType(ElevatedButton)).onPressed,
        isNotNull,
      );
    },
  );

  testWidgets('indicador usa el color de texto del botón para ser visible', (
    tester,
  ) async {
    final pending = Completer<void>();
    await tester.pumpWidget(
      app(
        AsyncActionButton(
          label: const Text('Guardar'),
          onPressed: () => pending.future,
          style: ElevatedButton.styleFrom(
            backgroundColor: Colors.blue,
            foregroundColor: Colors.white,
            disabledBackgroundColor: Colors.blue,
            disabledForegroundColor: Colors.white,
          ),
        ),
      ),
    );
    await tester.tap(find.text('Guardar'));
    await tester.pump();
    expect(
      tester
          .widget<CircularProgressIndicator>(
            find.byType(CircularProgressIndicator),
          )
          .color,
      Colors.white,
    );
    pending.complete();
    await tester.pumpAndSettle();
  });

  testWidgets('reduce-motion conserva un indicador estático dentro del botón', (
    tester,
  ) async {
    final pending = Completer<void>();
    await tester.pumpWidget(
      app(
        AsyncActionButton(
          label: const Text('Cerrar'),
          onPressed: () => pending.future,
        ),
        reduceMotion: true,
      ),
    );
    await tester.tap(find.text('Cerrar'));
    await tester.pump();
    expect(
      tester
          .widget<CircularProgressIndicator>(
            find.byType(CircularProgressIndicator),
          )
          .value,
      .75,
    );
    pending.complete();
    await tester.pumpAndSettle();
  });
}
