import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/utils/estado_presentacion.dart';

void main() {
  test('humaniza estados conocidos y desconocidos', () {
    expect(humanizarEstado('EN_REVISION'), 'En revisión');
    expect(humanizarEstado('REPARADO'), 'Reparado');
    expect(humanizarEstadoTicket('REPARADO', tipo: 'SOLICITUD'), 'Completado');
    expect(humanizarEstadoTicket('REPARADO', tipo: 'FALLA'), 'Reparado');
    expect(humanizarEstadoTicket('REPARADO', tipo: 'MANTENCION'), 'Reparado');
    expect(humanizarEstado('NUEVO_ESTADO'), 'Nuevo estado');
  });

  test('separa estados terminales conservando orden', () {
    final tickets = [
      {'estado': 'CERRADO'},
      {'estado': 'PENDIENTE'},
      {'estado': 'REPARADO'},
      {'estado': 'CANCELADO'},
    ];
    final grupos = particionarTickets(tickets, (t) => t['estado']!);
    expect(grupos.abiertos.map((t) => t['estado']), ['PENDIENTE']);
    expect(grupos.cerrados.map((t) => t['estado']), [
      'CERRADO',
      'REPARADO',
      'CANCELADO',
    ]);
  });
}
