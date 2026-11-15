import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/models/ticket_model.dart';
import 'package:mobile_flutter/providers/tickets_provider.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'fake_shared_preferences_async.dart';
import 'ticket_mutation_cache_test.dart' as fixture;

// Exact projection of GET /tickets at 0e454e4: equipo.version is absent.
Map<String, dynamic> legacyListRow() => {
  ...fixture.row(version: 5),
  'itemsEquipo': [
    {
      'id': 11,
      'equipoId': 5,
      'version': 1,
      'estado': 'EN_REVISION',
      'equipo': {
        'id': 5,
        'codigoQR': 'EQ-5',
        'descripcion': null,
        'estadoOperativo': 'ACTIVO',
        'estadoTecnico': 'EN_REPARACION',
        'tipo': {'id': 1, 'nombre': 'PC'},
        'marca': null,
        'modelo': null,
      },
      'tipoFalla': null,
    },
  ],
};

class LegacyListApi extends ApiService {
  final list = Completer<List<dynamic>>();
  final detail = Completer<Map<String, dynamic>>();
  int detailCalls = 0;
  @override
  Future<List<dynamic>> getAssignedTickets() => list.future;
  @override
  Future<Map<String, dynamic>> getTicketById(String id) {
    detailCalls++;
    return detail.future;
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
  });
  for (final detailFirst in [false, true]) {
    test(
      'lista real sin versión no retrocede equipo: detalle ${detailFirst ? 'primero' : 'último'}',
      () async {
        final api = LegacyListApi();
        final provider = TicketsProvider(apiService: api);
        addTearDown(provider.dispose);
        final session = provider.cacheSession;
        final list = provider.loadTickets(forceRefresh: true, silent: true);
        final detail = () async {
          final json = await api.getTicketById('7');
          provider.applyTicketJson(
            json,
            session: session,
            invalidatePendingReads: false,
          );
        }();
        final confirmed = fixture.row(
          version: 5,
          equipmentVersion: 6,
          technical: 'REPARADO',
        );
        if (detailFirst) {
          api.detail.complete(confirmed);
          await detail;
          api.list.complete([legacyListRow()]);
          await list;
        } else {
          api.list.complete([legacyListRow()]);
          // The legacy-server fallback may itself be waiting for this detail.
          await Future<void>.delayed(Duration.zero);
          api.detail.complete(confirmed);
          await Future.wait([list, detail]);
        }
        expect(
          api.detailCalls,
          2,
          reason: 'la proyección antigua requiere confirmación puntual',
        );
        expect(provider.equipmentById(5)!.version, 6);
        expect(provider.equipmentById(5)!.estadoTecnico, 'REPARADO');
      },
    );
  }
  test('un equipo conocido/versionado rechaza estado sin versión', () {
    final current = EquipmentInfo.fromJson({
      'id': 5,
      'version': 6,
      'estadoTecnico': 'REPARADO',
      'estadoOperativo': 'ACTIVO',
    });
    final result = current.mergeServerJson(
      (legacyListRow()['itemsEquipo'] as List).single['equipo'],
    );
    expect(result.version, 6);
    expect(result.estadoTecnico, 'REPARADO');
  });
}
