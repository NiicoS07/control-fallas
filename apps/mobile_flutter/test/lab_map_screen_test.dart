import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/screens/lab_map_screen.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/theme/app_theme.dart';
import 'package:mobile_flutter/widgets/mini_plano.dart';

class _LabApi extends ApiService {
  bool ticketsCalled = false;
  @override
  Future<Map<String, dynamic>> getLaboratorioById(int id) async => {
    'id': id,
    'nombre': 'Laboratorio 401',
    'layoutJson': [
      [
        {
          'id': 'slot-1',
          'x': 0,
          'y': 0,
          'type': 'ESTUDIANTE',
          'equipoId': 7,
          'equipo': {
            'id': 7,
            'tipo': {'nombre': 'Computador', 'icono': 'laptop'},
            'estadoOperativo': 'ACTIVO',
            'estadoTecnico': 'OK',
          },
        },
      ],
    ],
  };

  @override
  Future<List<dynamic>> getAssignedTickets() async {
    ticketsCalled = true;
    return [
    {
      'id': 81,
      'titulo': 'Equipo sin señal',
      'tipo': 'FALLA',
      'estado': 'PENDIENTE',
      'laboratorioId': 401,
      'itemsEquipo': [],
    },
    ];
  }
}

void main() {
  testWidgets('el detalle del laboratorio monta el plano y los tickets', (tester) async {
    final api = _LabApi();
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.lightTheme,
      home: LabMapScreen(laboratorioId: 401, apiService: api),
    ));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pump();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 250));

    expect(tester.takeException(), isNull);
    expect(api.ticketsCalled, isTrue);
    expect(find.text('Laboratorio 401'), findsOneWidget);
    expect(find.byType(MiniPlano), findsOneWidget);
    expect(find.byIcon(Icons.computer), findsOneWidget);
    await tester.tap(find.byIcon(Icons.computer));
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Computador'), findsOneWidget);
    Navigator.of(tester.element(find.text('Computador'))).pop();
    await tester.pump(const Duration(milliseconds: 300));
    await tester.scrollUntilVisible(
      find.text('Equipo sin señal'),
      260,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Tickets activos'), findsOneWidget);
    expect(find.text('Equipo sin señal'), findsOneWidget);
  });
}
