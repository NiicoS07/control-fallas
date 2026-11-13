import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/theme/app_theme.dart';
import 'package:mobile_flutter/widgets/animated_segmented_switch.dart';

void main() {
  testWidgets('animates selection and exposes the selected tab semantics', (
    tester,
  ) async {
    var selected = 'fallas';
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: StatefulBuilder(
          builder: (context, setState) => Scaffold(
            body: Center(
              child: SizedBox(
                width: 296,
                child: AnimatedSegmentedSwitch<String>(
                  segments: const [
                    AnimatedSegment(
                      value: 'fallas',
                      label: 'Fallas',
                      semanticsLabel: 'Fallas',
                      count: 3,
                    ),
                    AnimatedSegment(
                      value: 'solicitudes',
                      label: 'Solicitudes',
                      semanticsLabel: 'Solicitudes',
                      count: 1,
                    ),
                  ],
                  selected: selected,
                  onChanged: (value) => setState(() => selected = value),
                ),
              ),
            ),
          ),
        ),
      ),
    );

    expect(
      find.bySemanticsLabel('Fallas, 3 abiertas, seleccionado'),
      findsOneWidget,
    );
    await tester.tap(find.text('Solicitudes'));
    await tester.pump(const Duration(milliseconds: 100));
    expect(
      find.bySemanticsLabel('Solicitudes, 1 abiertas, seleccionado'),
      findsOneWidget,
    );
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });

  testWidgets('fits 320 dp when animations are disabled', (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(320, 700);
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.darkTheme,
        home: MediaQuery(
          data: const MediaQueryData(disableAnimations: true),
          child: Scaffold(
            body: Padding(
              padding: const EdgeInsets.all(12),
              child: AnimatedSegmentedSwitch<int>(
                segments: const [
                  AnimatedSegment(
                    value: 1,
                    label: 'Fallas',
                    semanticsLabel: 'Fallas',
                    count: 0,
                  ),
                  AnimatedSegment(
                    value: 2,
                    label: 'Solicitudes',
                    semanticsLabel: 'Solicitudes',
                    count: 0,
                  ),
                ],
                selected: 1,
                onChanged: (_) {},
              ),
            ),
          ),
        ),
      ),
    );
    expect(tester.takeException(), isNull);
    expect(find.text('Solicitudes'), findsOneWidget);
  });
}
