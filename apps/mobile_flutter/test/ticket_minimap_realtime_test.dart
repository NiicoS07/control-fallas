import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:mobile_flutter/models/laboratorio_model.dart';
import 'package:mobile_flutter/models/ticket_model.dart';
import 'package:mobile_flutter/models/user_model.dart' as auth_model;
import 'package:mobile_flutter/providers/auth_provider.dart';
import 'package:mobile_flutter/screens/ticket_detail_screen.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/espacio_plano_service.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:mobile_flutter/theme/app_theme.dart';
import 'package:mobile_flutter/tickets/plano_equipos.dart';
import 'package:mobile_flutter/utils/estado_presentacion.dart';
import 'package:mobile_flutter/widgets/mini_plano.dart';
import 'fake_shared_preferences_async.dart';

class _Api extends ApiService {
  String technical = 'FALLA_REPORTADA';
  int detailCalls = 0;
  Map<String, dynamic> row() => {
    'id': 1, 'titulo': 'Sin señal', 'estado': 'EN_REVISION', 'tipo': 'FALLA',
    'asignadoA': 'support', 'laboratorioId': 1, 'version': 2,
    'itemsEquipo': [{
      'id': 10, 'equipoId': 10,
      'estado': technical == 'REPARADO' ? 'REPARADO' : technical == 'EN_REPARACION' ? 'EN_REVISION' : 'PENDIENTE',
      'equipo': {
        'id': 10, 'tipo': {'nombre': 'PC'}, 'codigoQR': 'PC-10',
        'estadoOperativo': 'ACTIVO', 'estadoTecnico': technical,
      },
    }],
  };
  @override
  Future<List<dynamic>> getAssignedTickets() async => [row()];
  @override
  Future<Map<String, dynamic>> getTicketById(String ticketId) async {
    final detail = row();
    (detail['itemsEquipo'] as List).single['equipo']['version'] = ++detailCalls;
    return detail;
  }
  @override
  Future<Map<String, dynamic>> getCurrentUser() async => {'id': 'support'};
}

class _Auth extends AuthProvider {
  @override
  auth_model.User? get user => auth_model.User(
    id: 'support', email: 'support@example.test', nombre: 'Soporte', apellido: 'Uno', rol: 'SOPORTE_TECNICO',
  );
}

void main() {
  setUpAll(() { RealtimeService.instance; });
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
  });
  tearDown(() { EspacioPlanoService.instance.limpiar(); });

  testWidgets('EquipmentChanged repinta el minimapa del ticket sin reload manual', (tester) async {
    final api = _Api();
    final plano = PlanoEspacio.desdeLayout(parseLayoutJson([[
      {
        'id': 'cell', 'x': 0, 'y': 0, 'type': 'ESTUDIANTE', 'equipoId': 10,
        'equipo': {'id': 10, 'estadoOperativo': 'ACTIVO', 'estadoTecnico': 'FALLA_REPORTADA'},
      },
    ]]));
    EspacioPlanoService.instance.sembrarParaPruebas(plano, laboratorioId: 1);
    await tester.pumpWidget(ChangeNotifierProvider<AuthProvider>(
      create: (_) => _Auth(),
      child: MaterialApp(
        theme: AppTheme.lightTheme,
        home: TicketDetailScreen(ticket: Ticket.fromJson(api.row()), apiService: api),
      ),
    ));
    await tester.pumpAndSettle();
    var version = 1;
    for (final state in ['EN_REPARACION', 'REPARADO', 'OK']) {
      api.technical = state;
      await tester.runAsync(() => RealtimeService.instance.ingestEvent({
        'schemaVersion': 1, 'eventId': 'minimap-$version', 'type': 'EquipmentChanged',
        'aggregate': {'type': 'EQUIPMENT', 'id': '10', 'version': version++},
        'changeKinds': ['status'], 'queryKeys': ['tenant:T:equipment:detail:10'],
        'occurredAt': '2026-11-14T12:00:00Z',
      }, source: 'socket'));
      await tester.pumpAndSettle();
      final mini = tester.widget<MiniPlano>(find.byType(MiniPlano));
      expect(mini.estadosVivos[10]?.tecnico, state);
      expect(find.descendant(of: find.byType(MiniPlano), matching: find.byWidgetPredicate((widget) =>
        widget is Material && widget.color == fondoEstadoEquipo(state, AppTheme.lightPalette))), findsWidgets);
      expect(plano.layout.first.first.equipo!.estadoTecnico, 'FALLA_REPORTADA');
      expect(tester.takeException(), isNull);
    }
    await tester.pumpWidget(const SizedBox());
  });
}
