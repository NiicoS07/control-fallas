import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/models/ticket_model.dart';
import 'ticket_snapshot_order_test.dart' as fixture;

Map<String, dynamic> snapshot(String state, int? version, {int parent = 6}) {
  final item = fixture.item(1, failures: [101]);
  final failure = (item['fallasDerivadas'] as List).single as Map;
  failure['estado'] = state;
  if (version != null) failure['version'] = version;
  return fixture.snapshot(parent, [item]);
}

void main() {
  for (final newerFirst in [false, true]) {
    for (final reopened in [false, true]) {
      test(
        'padre igual v6: ${reopened ? 'reapertura' : 'cierre'} propio llega ${newerFirst ? 'primero' : 'último'}',
        () {
          var ticket = Ticket.fromJson(snapshot('EN_REVISION', 2));
          final old = snapshot(
            reopened ? 'CERRADO' : 'EN_REVISION',
            reopened ? 3 : 2,
          );
          final next = snapshot(
            reopened ? 'EN_REVISION' : 'CERRADO',
            reopened ? 4 : 3,
          );
          for (final response in newerFirst ? [next, old] : [old, next]) {
            ticket = ticket.mergeServerJson(response);
          }
          expect(ticket.version, 6);
          expect(
            ticket.itemsEquipo.single.fallasDerivadas.single.estado,
            reopened ? 'EN_REVISION' : 'CERRADO',
          );
        },
      );
    }
    test(
      'falla sin versión no pisa estado confirmado: nueva ${newerFirst ? 'primera' : 'última'}',
      () {
        var ticket = Ticket.fromJson(snapshot('EN_REVISION', null));
        final old = snapshot('EN_REVISION', null);
        final next = snapshot('CERRADO', 3);
        for (final response in newerFirst ? [next, old] : [old, next]) {
          ticket = ticket.mergeServerJson(response);
        }
        expect(
          ticket.itemsEquipo.single.fallasDerivadas.single.estado,
          'CERRADO',
        );
      },
    );
  }
  test(
    'padre viejo puede traer estado de falla más nuevo pero no resucitar miembros',
    () {
      final current = Ticket.fromJson(snapshot('EN_REVISION', 2, parent: 7));
      final oldParent = snapshot('CERRADO', 3);
      final failures =
          ((oldParent['itemsEquipo'] as List).single['fallasDerivadas']
              as List);
      failures.add({'id': 102, 'version': 9, 'estado': 'EN_REVISION'});
      final merged = current.mergeServerJson(oldParent);
      expect(merged.itemsEquipo.single.fallasDerivadas.map((f) => f.id), [101]);
      expect(
        merged.itemsEquipo.single.fallasDerivadas.single.estado,
        'CERRADO',
      );
    },
  );
}
