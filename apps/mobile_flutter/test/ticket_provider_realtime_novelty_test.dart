import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/providers/tickets_provider.dart';
import 'package:mobile_flutter/services/api_service.dart';

Map<String, dynamic> _ticket(String id) => {
  'id': id,
  'titulo': 'Ticket $id',
  'estado': 'PENDIENTE',
  'tipo': 'FALLA',
  'prioridad': 'MEDIA',
  'fechaReporte': '2026-10-01T12:00:00.000Z',
};

class _Api extends ApiService {
  List<dynamic> rows = [_ticket('1')];
  @override
  Future<List<dynamic>> getAssignedTickets() async => rows;
}

void main() {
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
}
