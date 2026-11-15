import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/providers/tickets_provider.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'fake_shared_preferences_async.dart';
import 'ticket_equipment_version_test.dart' as legacy;

class Api extends ApiService {
  final bool forbidden;
  int detailCalls = 0;
  int active = 0;
  int peak = 0;
  Api(this.forbidden);
  Map<String, dynamic> row(int id, {bool confirmed = false}) {
    final json = legacy.legacyListRow();
    json['id'] = id;
    final item = (json['itemsEquipo'] as List).single as Map;
    item['id'] = id;
    item['equipoId'] = id;
    final equipment = item['equipo'] as Map;
    equipment['id'] = id;
    if (confirmed) {
      equipment['version'] = 6;
      equipment['estadoTecnico'] = 'REPARADO';
    }
    return json;
  }

  @override
  Future<List<dynamic>> getAssignedTickets() async => [
    for (var id = 1; id <= 100; id++) row(id),
  ];
  @override
  Future<Map<String, dynamic>> getTicketById(String id) async {
    detailCalls++;
    active++;
    if (active > peak) peak = active;
    try {
      await Future<void>.delayed(Duration.zero);
      if (forbidden) {
        throw const ApiException(statusCode: 403, message: 'Sin permiso');
      }
      return row(int.parse(id), confirmed: true);
    } finally {
      active--;
    }
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
  });
  for (final confirmed in [false, true]) {
    for (final forbidden in [false, true]) {
      test(
        '100 tickets, caché ${confirmed ? 'confirmado' : 'vacío'}, detalle ${forbidden ? '403' : 'disponible'}: refrescar no genera fan-out',
        () async {
          final api = Api(forbidden);
          final provider = TicketsProvider(apiService: api);
          addTearDown(provider.dispose);
          if (confirmed) {
            for (var id = 1; id <= 100; id++) {
              provider.applyTicketJson(
                api.row(id, confirmed: true),
                session: provider.cacheSession,
              );
            }
          }
          await provider.loadTickets(forceRefresh: true, silent: true);
          await provider.loadTickets(forceRefresh: true, silent: true);
          await Future.wait([
            provider.loadTickets(forceRefresh: true, silent: true),
            provider.loadTickets(forceRefresh: true, silent: true),
          ]);
          expect(
            api.detailCalls,
            0,
            reason:
                'la lista no necesita hidratar 100 detalles ni reintentar 403',
          );
          expect(api.peak, 0);
          expect(provider.tickets, hasLength(100));
          if (confirmed) {
            expect(provider.equipmentById(1)!.estadoTecnico, 'REPARADO');
          }
        },
      );
    }
  }
}
