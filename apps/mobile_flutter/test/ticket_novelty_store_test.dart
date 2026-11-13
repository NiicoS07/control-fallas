import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/utils/ticket_novelty_store.dart';

void main() {
  test('counts unique pending IDs and clears by segment or tab', () {
    final store = TicketNoveltyStore();
    store.add(id: '1', tab: 1, segment: 'fallas');
    store.add(id: '1', tab: 1, segment: 'fallas');
    store.add(id: '2', tab: 1, segment: 'fallas');
    store.add(id: '3', tab: 1, segment: 'solicitudes');
    expect(store.count(1, 'fallas'), 2);
    expect(store.count(1, 'solicitudes'), 1);
    store.clear(1, 'fallas');
    expect(store.count(1, 'fallas'), 0);
    expect(store.count(1, 'solicitudes'), 1);
    store.clear(1);
    expect(store.count(1, 'solicitudes'), 0);
  });
}
