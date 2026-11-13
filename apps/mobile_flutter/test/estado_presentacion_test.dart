import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/utils/estado_presentacion.dart';
import 'package:mobile_flutter/theme/app_theme.dart';

void main() {
  test('humaniza estados conocidos y desconocidos', () {
    expect(humanizarEstado('EN_REVISION'), 'En revisión');
    expect(humanizarEstado('REPARADO'), 'Reparado');
    expect(humanizarEstado('DISPONIBLE'), 'Disponible');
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

  test('Cerrado usa colores neutrales legibles en ambos temas', () {
    expect(colorEstadoTicket('CERRADO', AppTheme.lightPalette).toARGB32(), 0xFF475569);
    expect(fondoEstadoTicket('CERRADO', AppTheme.lightPalette).toARGB32(), 0xFFF1F5F9);
    expect(colorEstadoTicket('CERRADO', AppTheme.darkPalette).toARGB32(), 0xFFCBD5E1);
    expect(fondoEstadoTicket('CERRADO', AppTheme.darkPalette).toARGB32(), 0xFF1E293B);
    expect(colorEstadoTicket('CANCELADO', AppTheme.lightPalette).toARGB32(), 0xFFB43B43);
  });

  test('colores de equipos siguen la vista web del laboratorio', () {
    expect(colorEstadoEquipo('DISPONIBLE', AppTheme.lightPalette).toARGB32(), 0xFF15803D);
    expect(colorEstadoEquipo('ACTIVO', AppTheme.darkPalette).toARGB32(), 0xFFBBF7D0);
    expect(colorEstadoEquipo('FALLA_REPORTADA', AppTheme.lightPalette).toARGB32(), 0xFF991B1B);
    expect(colorEstadoEquipo('EN_REPARACION', AppTheme.lightPalette).toARGB32(), 0xFF854D0E);
    expect(colorEstadoEquipo('REPARADO', AppTheme.lightPalette).toARGB32(), 0xFF115E59);
    expect(colorEstadoEquipo('REPARADO', AppTheme.darkPalette).toARGB32(), 0xFF99F6E4);
    expect(colorEstadoEquipo('SIN_ESTADO', AppTheme.lightPalette), AppTheme.lightPalette.mutedForeground);
    expect(colorEstadoEquipo('DADO_BAJA', AppTheme.darkPalette), AppTheme.darkPalette.mutedForeground);
  });
}
