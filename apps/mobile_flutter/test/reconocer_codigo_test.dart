import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/tickets/reconocer_codigo.dart';

/// Doble del servicio: anota a quién se le preguntó, para poder comprobar
/// que al servidor solo se baja cuando hace falta.
class _BuscadorFalso {
  final Map<String, EquipoConocido> conocidos;
  final List<String> consultas = [];
  int fallos = 0;

  _BuscadorFalso([this.conocidos = const {}]);

  Future<EquipoConocido?> call(String codigo) async {
    consultas.add(codigo);
    return conocidos[codigo];
  }

  Future<EquipoConocido?> siempreFalla(String codigo) async {
    consultas.add(codigo);
    fallos++;
    return null;
  }
}

const _equipos = [
  EquipoDelTicket(
    equipoId: 1,
    nombre: 'Computador',
    codigo: 'EQP-A',
    posicion: 'Fila 1, puesto 1',
  ),
  EquipoDelTicket(
    equipoId: 2,
    nombre: 'Proyector',
    codigo: 'EQP-B',
    posicion: 'Mesa 7',
  ),
  // Un equipo del ticket sin código: no puede competir por ninguna lectura.
  EquipoDelTicket(equipoId: 3, nombre: 'Monitor'),
];

void main() {
  group('reconocerCodigo', () {
    test('el código del equipo elegido no baja al servidor', () async {
      final buscador = _BuscadorFalso();
      final resultado = await reconocerCodigo(
        codigo: 'EQP-A',
        equipoElegidoId: 1,
        equipos: _equipos,
        buscar: buscador.call,
      );

      expect(resultado, isA<CodigoDelEquipoElegido>());
      expect(buscador.consultas, isEmpty);
    });

    test('lo normaliza antes de comparar: minúsculas y espacios dan igual',
        () async {
      final buscador = _BuscadorFalso();
      final resultado = await reconocerCodigo(
        codigo: '  eqp-a ',
        equipoElegidoId: 1,
        equipos: _equipos,
        buscar: buscador.call,
      );

      expect(resultado, isA<CodigoDelEquipoElegido>());
      expect(buscador.consultas, isEmpty);
    });

    test('otro equipo del mismo ticket: lo nombra y tampoco pregunta afuera',
        () async {
      final buscador = _BuscadorFalso();
      final resultado = await reconocerCodigo(
        codigo: 'EQP-B',
        equipoElegidoId: 1,
        equipos: _equipos,
        buscar: buscador.call,
      );

      expect(resultado, isA<CodigoDeOtroItem>());
      final deOtro = resultado as CodigoDeOtroItem;
      expect(deOtro.equipoId, 2);
      expect(deOtro.mensaje, contains('Proyector'));
      expect(deOtro.mensaje, contains('Mesa 7'));
      expect(deOtro.mensaje, contains('este ticket'));
      expect(buscador.consultas, isEmpty);
    });

    test('equipo de la institución fuera del ticket: pregunta una vez y dice dónde está',
        () async {
      final buscador = _BuscadorFalso({
        'EQP-Z': const EquipoConocido(tipo: 'Proyector', laboratorio: 'Lab 207'),
      });
      final resultado = await reconocerCodigo(
        codigo: 'eqp-z',
        equipoElegidoId: 1,
        equipos: _equipos,
        buscar: buscador.call,
      );

      expect(resultado, isA<CodigoDeOtroEquipo>());
      expect(
        (resultado as CodigoDeOtroEquipo).mensaje,
        'Ese es Proyector de Lab 207, no está en este ticket.',
      );
      // Preguntó una sola vez, y con el código ya normalizado.
      expect(buscador.consultas, ['EQP-Z']);
    });

    test('un equipo de aula se nombra por su aula', () async {
      final buscador = _BuscadorFalso({
        'EQP-Z': const EquipoConocido(tipo: 'Proyector', aula: 'Aula B-12'),
      });
      final resultado = await reconocerCodigo(
        codigo: 'EQP-Z',
        equipoElegidoId: 1,
        equipos: _equipos,
        buscar: buscador.call,
      );

      expect((resultado as CodigoDeOtroEquipo).mensaje, contains('Aula B-12'));
    });

    test('cuando el servidor trae la posición, también sale en el mensaje',
        () async {
      final buscador = _BuscadorFalso({
        'EQP-Z': const EquipoConocido(
          tipo: 'PC',
          laboratorio: 'Lab 207',
          posicion: 'Fila 2, puesto 3',
        ),
      });
      final resultado = await reconocerCodigo(
        codigo: 'EQP-Z',
        equipoElegidoId: 1,
        equipos: _equipos,
        buscar: buscador.call,
      );

      expect(
        (resultado as CodigoDeOtroEquipo).mensaje,
        contains('Lab 207 (Fila 2, puesto 3)'),
      );
    });

    test('el servidor no lo conoce: ni lo da por inexistente ni menciona otra institución',
        () async {
      final buscador = _BuscadorFalso();
      final resultado = await reconocerCodigo(
        codigo: 'EQP-NO-EXISTE',
        equipoElegidoId: 1,
        equipos: _equipos,
        buscar: buscador.call,
      );

      expect(resultado, isA<CodigoDesconocido>());
      final mensaje = (resultado as CodigoDesconocido).mensaje;
      expect(mensaje, contains('tu institución'));
      expect(mensaje, isNot(contains('404')));
      expect(buscador.consultas, ['EQP-NO-EXISTE']);
    });

    test('si la consulta falla, cae al mensaje genérico y no revienta',
        () async {
      final buscador = _BuscadorFalso();
      final resultado = await reconocerCodigo(
        codigo: 'EQP-Z',
        equipoElegidoId: 1,
        equipos: _equipos,
        buscar: buscador.siempreFalla,
      );

      expect(resultado, isA<CodigoDesconocido>());
      expect(buscador.fallos, 1);
    });

    test('un equipo del ticket sin código no se lleva lecturas ajenas',
        () async {
      final buscador = _BuscadorFalso();
      final resultado = await reconocerCodigo(
        codigo: '',
        equipoElegidoId: 3,
        equipos: _equipos,
        buscar: buscador.call,
      );

      // El código vacío no calza con el equipo sin código: va al servidor,
      // que no lo conoce.
      expect(resultado, isA<CodigoDesconocido>());
    });

    test('sin equipos en el ticket, todo se resuelve contra el servidor',
        () async {
      final buscador = _BuscadorFalso({
        'EQP-A': const EquipoConocido(tipo: 'PC', laboratorio: 'Lab 1'),
      });
      final resultado = await reconocerCodigo(
        codigo: 'EQP-A',
        equipoElegidoId: 1,
        equipos: const [],
        buscar: buscador.call,
      );

      expect(resultado, isA<CodigoDeOtroEquipo>());
      expect(buscador.consultas, ['EQP-A']);
    });
  });

  group('interpretarFalloIniciarReparacion', () {
    test('400 es "ese código no es de este equipo"', () {
      final fallo = interpretarFalloIniciarReparacion(
        statusCode: 400,
        mensaje: 'Codigo QR no corresponde al equipo',
      );
      expect(fallo, isA<CodigoNoEsDelEquipo>());
    });

    test('409 explica en español según cómo quedó el item', () {
      final enRevision = interpretarFalloIniciarReparacion(
        statusCode: 409,
        mensaje: 'El item no admite iniciar reparacion',
        details: {'itemStatus': 'EN_REVISION', 'ticketStatus': 'EN_REVISION'},
      );
      expect(
        (enRevision as NoAdmiteIniciar).mensaje,
        'Este equipo ya está en reparación.',
      );

      final cerrado = interpretarFalloIniciarReparacion(
        statusCode: 409,
        mensaje: 'El item no admite iniciar reparacion',
        details: {'itemStatus': 'PENDIENTE', 'ticketStatus': 'CERRADO'},
      );
      expect((cerrado as NoAdmiteIniciar).mensaje, contains('ticket ya está cerrado'));
    });

    test('409 sin detalles deja un mensaje útil, sin el código crudo', () {
      final fallo = interpretarFalloIniciarReparacion(
        statusCode: 409,
        mensaje: 'CONFLICT',
      );
      expect((fallo as NoAdmiteIniciar).mensaje, contains('Recarga el ticket'));
      expect(fallo.mensaje, isNot(contains('409')));
    });

    test('cualquier otro error se muestra tal como lo mandó el servidor', () {
      final fallo = interpretarFalloIniciarReparacion(
        statusCode: 403,
        mensaje: 'Operacion no autorizada',
      );
      expect((fallo as FalloInesperado).mensaje, 'Operacion no autorizada');
    });
  });
}
