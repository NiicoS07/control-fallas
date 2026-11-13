import '../models/ticket_model.dart';
import 'estado_presentacion.dart';

enum TicketListScope { available, mine, team }

enum TicketListCategory { failures, requests }

class TicketListPredicates {
  const TicketListPredicates._();

  static bool matchesScope(
    Ticket ticket, {
    required TicketListScope scope,
    required String? userId,
  }) {
    if (ticket.mantencionProgramada) return false;

    return switch (scope) {
      TicketListScope.available =>
        ticket.estado == 'PENDIENTE' && ticket.asignado == null,
      TicketListScope.mine =>
        userId != null && ticket.asignado?.id == userId,
      TicketListScope.team =>
        userId != null &&
            ticket.asignado != null &&
            ticket.asignado!.id != userId,
    };
  }

  /// The two ticket segments are Fallas and Solicitudes. Legacy and
  /// non-programmed MANTENCION tickets belong to Fallas; scheduled
  /// maintenance is shown only in the Mantenciones destination.
  static bool matchesCategory(Ticket ticket, TicketListCategory category) {
    if (ticket.mantencionProgramada) return false;
    return switch (category) {
      TicketListCategory.failures => ticket.tipo != 'SOLICITUD',
      TicketListCategory.requests => ticket.tipo == 'SOLICITUD',
    };
  }

  static List<Ticket> forScope(
    Iterable<Ticket> tickets, {
    required TicketListScope scope,
    required String? userId,
  }) => tickets
      .where((ticket) => matchesScope(ticket, scope: scope, userId: userId))
      .toList();

  static int countOpen(
    Iterable<Ticket> tickets, {
    required TicketListScope scope,
    required String? userId,
    TicketListCategory? category,
  }) => tickets.where((ticket) {
    if (!matchesScope(ticket, scope: scope, userId: userId)) return false;
    if (category != null && !matchesCategory(ticket, category)) return false;
    return !estadosTicketTerminales.contains(ticket.estado);
  }).length;

  static bool isOpen(Ticket ticket) =>
      !estadosTicketTerminales.contains(ticket.estado);

  static String categorySegment(Ticket ticket, {bool team = false}) {
    final category = ticket.tipo == 'SOLICITUD' ? 'solicitudes' : 'fallas';
    return team ? 'team-$category' : category;
  }

  static bool isScheduledMaintenance(Ticket ticket) =>
      ticket.mantencionProgramada;
}
