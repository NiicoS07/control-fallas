import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/models/ticket_model.dart';

Map<String, dynamic> item(
  int id, {
  int version = 1,
  List<int> failures = const [],
}) => {
  'id': id,
  'equipoId': id,
  'version': version,
  'estado': 'PENDIENTE',
  'fallasDerivadas': [
    for (final failure in failures)
      {
        'id': failure,
        'titulo': 'Falla',
        'estado': 'PENDIENTE',
        'fechaReporte': '2026-11-01T12:00:00Z',
      },
  ],
};
Map<String, dynamic> snapshot(int version, List<Map<String, dynamic>> items) =>
    {
      'id': 7,
      'titulo': 'Solicitud',
      'tipo': 'SOLICITUD',
      'version': version,
      'estado': 'EN_REVISION',
      'itemsEquipo': items,
    };

void main() {
  for (final newerFirst in [false, true]) {
    test(
      'membresía del padre más nuevo: respuesta nueva ${newerFirst ? 'primera' : 'última'}',
      () {
        var ticket = Ticket.fromJson(snapshot(4, [item(1), item(2)]));
        final older = snapshot(5, [item(1), item(2)]);
        final newer = snapshot(6, [item(3)]);
        for (final response in newerFirst ? [newer, older] : [older, newer]) {
          ticket = ticket.mergeServerJson(response);
        }
        expect(ticket.version, 6);
        expect(ticket.itemsEquipo.map((i) => i.id), [3]);
      },
    );
    test(
      'fallas enlazadas A/B concurrentes: respuesta nueva ${newerFirst ? 'primera' : 'última'}',
      () {
        var ticket = Ticket.fromJson(snapshot(4, [item(1), item(2)]));
        // Abrir falla solo incrementa la versión del ticket, no la del item.
        final afterA = snapshot(5, [
          item(1, failures: [101]),
          item(2),
        ]);
        final afterB = snapshot(6, [
          item(1, failures: [101]),
          item(2, failures: [102]),
        ]);
        for (final response
            in newerFirst ? [afterB, afterA] : [afterA, afterB]) {
          ticket = ticket.mergeServerJson(response);
        }
        expect(ticket.itemsEquipo[0].fallasDerivadas.map((f) => f.id), [101]);
        expect(ticket.itemsEquipo[1].fallasDerivadas.map((f) => f.id), [102]);
      },
    );
  }
  test(
    'padre viejo mezcla agregado de item más nuevo sin cambiar miembros ni relaciones del padre',
    () {
      final ticket = Ticket.fromJson(
        snapshot(6, [
          item(1, version: 2, failures: [101]),
          item(3),
        ]),
      );
      final updated = ticket.mergeServerJson(
        snapshot(5, [item(1, version: 3), item(2)]),
      );
      expect(updated.version, 6);
      expect(updated.itemsEquipo.map((i) => i.id), [1, 3]);
      expect(updated.itemsEquipo.first.version, 3);
      expect(updated.itemsEquipo.first.fallasDerivadas.map((f) => f.id), [101]);
    },
  );
  test(
    'relación del padre más nuevo se acepta aunque el item escalar sea anterior',
    () {
      final ticket = Ticket.fromJson(snapshot(5, [item(1, version: 3)]));
      final updated = ticket.mergeServerJson(
        snapshot(6, [
          item(1, version: 2, failures: [101]),
        ]),
      );
      expect(updated.itemsEquipo.single.version, 3);
      expect(updated.itemsEquipo.single.fallasDerivadas.map((f) => f.id), [
        101,
      ]);
    },
  );
}
