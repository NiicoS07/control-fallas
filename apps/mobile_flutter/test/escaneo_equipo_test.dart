import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/tickets/escaneo_equipo.dart';

void main() {
  group('normalizarCodigoEquipo', () {
    test('quita espacios alrededor y pasa a mayúsculas', () {
      expect(normalizarCodigoEquipo('  eqp-abc-123 '), 'EQP-ABC-123');
      expect(normalizarCodigoEquipo('EQP-ABC-123'), 'EQP-ABC-123');
    });

    test('quita los espacios de adentro (código dictado)', () {
      expect(normalizarCodigoEquipo('eqp - abc\n123'), 'EQP-ABC123');
    });

    test('un código en blanco no sirve', () {
      expect(codigoEquipoUtilizable('   '), isFalse);
      expect(codigoEquipoUtilizable('\n'), isFalse);
      expect(codigoEquipoUtilizable(''), isFalse);
      expect(normalizarCodigoEquipo('  '), '');
    });

    test('un código con algo escrito sirve', () {
      expect(codigoEquipoUtilizable(' eqp-1 '), isTrue);
    });
  });

  group('ubicacionLegible', () {
    test('prefiere el laboratorio y agrega la posición', () {
      expect(
        ubicacionLegible(laboratorio: 'Lab 101', posicion: 'Fila 2, puesto 3'),
        'Lab 101 (Fila 2, puesto 3)',
      );
    });

    test('usa el aula cuando no hay laboratorio', () {
      expect(ubicacionLegible(aula: 'Aula B-12'), 'Aula B-12');
    });

    test('sin espacio ni posición no inventa nada', () {
      expect(ubicacionLegible(), 'otra ubicación');
      expect(ubicacionLegible(laboratorio: '  ', aula: ' '), 'otra ubicación');
    });

    test('con posición pero sin espacio devuelve la posición', () {
      expect(ubicacionLegible(posicion: 'Fila 1, puesto 1'), 'Fila 1, puesto 1');
    });
  });

  group('mensajes cuando el código no es el del equipo elegido', () {
    test('equipo de la institución fuera del ticket: dice qué es y dónde', () {
      expect(
        mensajeEquipoFueraDelTicket(tipo: 'PC', ubicacion: 'Lab 101 (Fila 2, puesto 3)'),
        'Ese es PC de Lab 101 (Fila 2, puesto 3), no está en este ticket.',
      );
    });

    test('sin tipo ni ubicación el mensaje sigue siendo entendible', () {
      expect(
        mensajeEquipoFueraDelTicket(),
        'Ese es un equipo, no está en este ticket.',
      );
    });

    test('equipo del mismo ticket: manda a seleccionarlo', () {
      final mensaje = mensajeEquipoDeOtroItem(tipo: 'Proyector', posicion: 'Mesa 7');
      expect(mensaje, contains('Proyector'));
      expect(mensaje, contains('Mesa 7'));
      expect(mensaje, contains('este ticket'));
    });

    test('código desconocido no afirma que no exista ni menciona otra institución', () {
      expect(mensajeCodigoDesconocido, contains('tu institución'));
      expect(mensajeCodigoDesconocido.toLowerCase(), isNot(contains('404')));
    });
  });

  group('mensajeNoAdmiteIniciarReparacion', () {
    test('explica cada caso en español, sin códigos', () {
      expect(
        mensajeNoAdmiteIniciarReparacion(estadoItem: 'EN_REVISION'),
        'Este equipo ya está en reparación.',
      );
      expect(
        mensajeNoAdmiteIniciarReparacion(estadoItem: 'REPARADO'),
        contains('ya quedó reparado'),
      );
      expect(
        mensajeNoAdmiteIniciarReparacion(estadoItem: 'PENDIENTE', estadoTicket: 'CERRADO'),
        contains('ticket ya está cerrado'),
      );
    });

    test('sin datos del servidor queda un mensaje genérico pero útil', () {
      final mensaje = mensajeNoAdmiteIniciarReparacion();
      expect(mensaje, contains('Recarga el ticket'));
      expect(mensaje, isNot(contains('409')));
    });
  });
}
