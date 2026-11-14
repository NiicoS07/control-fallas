import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/models/ticket_model.dart';
import 'package:mobile_flutter/utils/ticket_list_predicates.dart';

Ticket _ticket({
  required String id,
  required String type,
  required String state,
  String? assigned,
  bool scheduled = false,
}) => Ticket.fromJson({
  'id': id,
  'titulo': id,
  'tipo': type,
  'estado': state,
  'prioridad': 'MEDIA',
  'fechaReporte': '2026-10-01T12:00:00.000Z',
  'asignadoA': assigned,
  'mantencionProgramada': scheduled,
});

void main() {
  test('list scope and category predicates exclude scheduled maintenance', () {
    final rows = [
      _ticket(id: 'fall', type: 'FALLA', state: 'PENDIENTE'),
      _ticket(id: 'request', type: 'SOLICITUD', state: 'PENDIENTE'),
      _ticket(id: 'maintenance-ticket', type: 'MANTENCION', state: 'PENDIENTE'),
      _ticket(id: 'scheduled', type: 'FALLA', state: 'PENDIENTE', scheduled: true),
    ];

    final available = TicketListPredicates.forScope(
      rows,
      scope: TicketListScope.available,
      userId: 'support',
    );
    expect(available.map((ticket) => ticket.id), ['fall', 'request', 'maintenance-ticket']);
    expect(
      available.where((ticket) => TicketListPredicates.matchesCategory(ticket, TicketListCategory.failures)).map((ticket) => ticket.id),
      ['fall', 'maintenance-ticket'],
    );
    expect(
      available.where((ticket) => TicketListPredicates.matchesCategory(ticket, TicketListCategory.requests)).map((ticket) => ticket.id),
      ['request'],
    );
    expect(
      TicketListPredicates.countOpen(
        rows,
        scope: TicketListScope.available,
        userId: 'support',
        category: TicketListCategory.failures,
      ),
      2,
    );
  });

  test('mine and team counts use the same scope as their ticket lists', () {
    final rows = [
      _ticket(id: 'mine', type: 'FALLA', state: 'PENDIENTE', assigned: 'support'),
      _ticket(id: 'team', type: 'SOLICITUD', state: 'EN_REVISION', assigned: 'other'),
      _ticket(id: 'mine-closed', type: 'SOLICITUD', state: 'CERRADO', assigned: 'support'),
      _ticket(id: 'scheduled-mine', type: 'FALLA', state: 'PENDIENTE', assigned: 'support', scheduled: true),
    ];

    expect(
      TicketListPredicates.forScope(rows, scope: TicketListScope.mine, userId: 'support').map((ticket) => ticket.id),
      ['mine', 'mine-closed'],
    );
    expect(
      TicketListPredicates.countOpen(rows, scope: TicketListScope.mine, userId: 'support'),
      1,
    );
    expect(
      TicketListPredicates.forScope(rows, scope: TicketListScope.team, userId: 'support').map((ticket) => ticket.id),
      ['team'],
    );
    expect(
      TicketListPredicates.countOpen(rows, scope: TicketListScope.team, userId: 'support'),
      1,
    );
  });
  test('Reparado/Completado sigue abierto en mis tickets y en el badge de cada tipo', () {
    for (final tipo in ['FALLA', 'SOLICITUD', 'MANTENCION']) {
      final rows = ['PENDIENTE', 'EN_REVISION', 'REPARADO', 'CERRADO', 'CANCELADO']
          .map((state) => _ticket(id: state, type: tipo, state: state, assigned: 'support'))
          .toList();
      expect(TicketListPredicates.countOpen(
        rows, scope: TicketListScope.mine, userId: 'support',
      ), 3);
      expect(rows.where(TicketListPredicates.isOpen).map((ticket) => ticket.estado),
          ['PENDIENTE', 'EN_REVISION', 'REPARADO']);
    }
  });

}
