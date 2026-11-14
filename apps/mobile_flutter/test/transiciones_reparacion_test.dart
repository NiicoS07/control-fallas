import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/tickets/escaneo_equipo.dart';
import 'package:mobile_flutter/tickets/estados.dart';
import 'package:mobile_flutter/utils/estado_helpers.dart';

void main() {
  test('flujo real: falla reportada, en reparación, reparado, OK al cerrar', () {
    expect(estadoTecnicoDelItem('PENDIENTE'), 'FALLA_REPORTADA');
    expect(accionReparacionDisponible(
      estadoItem: 'PENDIENTE', estadoTicket: 'PENDIENTE', esPropietario: true,
    ), AccionReparacion.iniciar);
    expect(estadoTecnicoDelItem('EN_REVISION'), 'EN_REPARACION');
    expect(accionReparacionDisponible(
      estadoItem: 'EN_REVISION', estadoTicket: 'EN_REVISION', esPropietario: true,
    ), AccionReparacion.resolver);
    expect(estadoTecnicoDelItem('REPARADO'), 'REPARADO');
    expect(esTicketAbierto('REPARADO'), isTrue);
    expect(accionReparacionDisponible(
      estadoItem: 'REPARADO', estadoTicket: 'REPARADO', esPropietario: true,
    ), isNull);
    expect(estadoTecnicoDelItem('CERRADO'), 'OK');
  });

  test('otro equipo pendiente puede iniciar cuando el ticket ya está en revisión', () {
    expect(accionReparacionDisponible(
      estadoItem: 'PENDIENTE', estadoTicket: 'EN_REVISION', esPropietario: true,
    ), AccionReparacion.iniciar);
  });

  test('no ofrece saltos, reparaciones ajenas, solicitudes ni tickets terminales', () {
    for (final ticket in ['CERRADO', 'CANCELADO', 'REPARADO']) {
      for (final item in ['PENDIENTE', 'EN_REVISION']) {
        expect(accionReparacionDisponible(
          estadoItem: item, estadoTicket: ticket, esPropietario: true,
        ), isNull);
      }
    }
    expect(accionReparacionDisponible(
      estadoItem: 'EN_REVISION', estadoTicket: 'PENDIENTE', esPropietario: true,
    ), isNull);
    expect(accionReparacionDisponible(
      estadoItem: 'PENDIENTE', estadoTicket: 'PENDIENTE', esPropietario: false,
    ), isNull);
    expect(accionReparacionDisponible(
      estadoItem: 'PENDIENTE', estadoTicket: 'PENDIENTE', esPropietario: true,
      esSolicitud: true,
    ), isNull);
  });

  test('cerrado/cancelado es independiente del tipo de ticket', () {
    expect(esTicketCerrado(' cerrado '), isTrue);
    expect(esTicketCerrado('cancelado'), isTrue);
    expect(esTicketAbierto('REPARADO'), isTrue);
  });
  test('el mapa conserva el estado técnico aunque el ticket siga abierto', () {
    for (final estado in ['FALLA_REPORTADA', 'EN_REPARACION', 'REPARADO']) {
      expect(estadoDelEspacio(
        estadosTecnicos: [estado], estadosOperativos: ['ACTIVO'],
        tieneFallaAbierta: true,
      ), estado);
    }
    expect(estadoDelEspacio(
      estadosTecnicos: ['OK'], estadosOperativos: ['ACTIVO'],
      tieneFallaAbierta: true,
    ), 'ACTIVO');
  });

}
