import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'fake_shared_preferences_async.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/screens/lab_map_screen.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/theme/app_theme.dart';
import 'package:mobile_flutter/widgets/mini_plano.dart';

class _LabApi extends ApiService {
  bool ticketsCalled = false;
  int labCalls = 0;
  String estadoTecnico = 'OK';
  @override
  Future<Map<String, dynamic>> getLaboratorioById(int id) async {
    labCalls++;
    return {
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
            'estadoTecnico': estadoTecnico,
          },
        },
      ],
    ],
    };
  }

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
  setUpAll(() { RealtimeService.instance; });
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
  });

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
  testWidgets('el laboratorio refleja todas las transiciones recibidas en vivo', (tester) async {
    final api = _LabApi();
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.lightTheme,
      home: LabMapScreen(laboratorioId: 401, apiService: api),
    ));
    await tester.pumpAndSettle();
    var version = 1;
    for (final estado in ['FALLA_REPORTADA', 'EN_REPARACION', 'REPARADO', 'OK']) {
      api.estadoTecnico = estado;
      final previousCalls = api.labCalls;
      await tester.runAsync(() => RealtimeService.instance.ingestEvent({
        'schemaVersion': 1,
        'eventId': 'lab-status-$version',
        'type': 'EquipmentChanged',
        'aggregate': {'type': 'equipment', 'id': '7', 'version': version++},
        'changeKinds': ['status'],
        'queryKeys': ['tenant:lab-test:equipment:detail:7', 'tenant:lab-test:lab:401:layout'],
        'occurredAt': '2026-11-14T12:00:00Z',
      }, source: 'socket'));
      await tester.pumpAndSettle();
      expect(api.labCalls, greaterThan(previousCalls));
      final plano = tester.widget<MiniPlano>(find.byType(MiniPlano));
      expect(plano.layout.single.single.equipo?.estadoTecnico, estado);
      expect(tester.takeException(), isNull);
    }
    await tester.pumpWidget(const SizedBox());
  });

}
