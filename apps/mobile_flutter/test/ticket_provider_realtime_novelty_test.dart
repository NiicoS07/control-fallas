import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/providers/tickets_provider.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'fake_shared_preferences_async.dart';

Map<String, dynamic> _ticket(String id) => {
  'id': id,
  'titulo': 'Ticket $id',
  'estado': 'PENDIENTE',
  'tipo': 'FALLA',
  'prioridad': 'MEDIA',
  'fechaReporte': '2026-10-01T12:00:00.000Z',
};

class _Api extends ApiService {
  int calls = 0;
  Future<List<dynamic>>? pending;
  List<dynamic> rows = [_ticket('1')];
  @override
  Future<List<dynamic>> getAssignedTickets() async {
    calls++;
    return pending == null ? rows : await pending!;
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
  });
  test('initial load and manual refresh do not mark novelty; realtime can', () async {
    final api = _Api();
    final provider = TicketsProvider(apiService: api);
    await provider.loadTickets(forceRefresh: true);
    expect(provider.realtimeSequence, 0);
    expect(provider.realtimeAddedTickets, isEmpty);

    api.rows = [_ticket('1'), _ticket('2')];
    await provider.loadTickets(forceRefresh: true);
    expect(provider.realtimeSequence, 0);
    expect(provider.realtimeAddedTickets, isEmpty);

    api.rows = [...api.rows, _ticket('3')];
    await provider.loadTickets(forceRefresh: true, countRealtimeNew: true);
    expect(provider.realtimeSequence, 1);
    expect(provider.realtimeAddedTickets.map((ticket) => ticket.id), ['3']);
    provider.dispose();
  });
  test('aplica cambios de items aunque la versión y estado del ticket no cambien', () async {
    final api = _Api();
    Map<String, dynamic> row(String estado, int version) => {
      ..._ticket('1'),
      'estado': 'EN_REVISION',
      'version': 3,
      'itemsEquipo': [
        {'id': 11, 'equipoId': 7, 'estado': estado, 'version': version},
        {'id': 12, 'equipoId': 8, 'estado': 'EN_REVISION', 'version': 1},
      ],
    };
    api.rows = [row('PENDIENTE', 1)];
    final provider = TicketsProvider(apiService: api);
    addTearDown(provider.dispose);
    await provider.loadTickets(forceRefresh: true);
    var updates = 0;
    provider.addListener(() => updates++);
    api.rows = [row('EN_REVISION', 2)];
    await provider.loadTickets(forceRefresh: true, silent: true);
    expect(provider.tickets.single.itemsEquipo.first.estado, 'EN_REVISION');
    api.rows = [row('REPARADO', 3)];
    await provider.loadTickets(forceRefresh: true, silent: true);
    expect(provider.tickets.single.itemsEquipo.first.estado, 'REPARADO');
    expect(updates, 2);
  });

  test('una lectura de caché no descarta el ticket recién recibido por realtime', () async {
    final api = _Api();
    final provider = TicketsProvider(apiService: api);
    addTearDown(provider.dispose);
    await provider.loadTickets();
    final pending = Completer<List<dynamic>>();
    api.pending = pending.future;
    final refresh = RealtimeService.instance.ingestEvent({
      'schemaVersion': 1,
      'eventId': 'ticket-created-cache-race',
      'type': 'TicketChanged',
      'aggregate': {'type': 'TICKET', 'id': '2', 'version': 1},
      'changeKinds': ['created'],
      'queryKeys': ['tenant:T:tickets:list'],
      'occurredAt': '2026-11-14T12:00:00Z',
    }, source: 'socket');
    while (api.calls < 2) {
      await Future<void>.delayed(Duration.zero);
    }
    // Inicio vuelve a montar mientras la petición del evento está pendiente.
    await provider.loadTickets();
    pending.complete([_ticket('1'), _ticket('2')]);
    await refresh;
    expect(provider.tickets.map((ticket) => ticket.id), ['1', '2']);
    expect(provider.realtimeAddedTickets.map((ticket) => ticket.id), ['2']);
  });

}
