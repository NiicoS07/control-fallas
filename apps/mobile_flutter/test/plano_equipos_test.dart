import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/models/laboratorio_model.dart';
import 'package:mobile_flutter/tickets/plano_equipos.dart';

/// Celda tal como la manda `GET /laboratorios/{id}` (y `GET /aulas/{id}`):
/// `hydrateLayoutEquipos` del servidor pega el equipo completo dentro de la
/// celda que lo referencia.
Map<String, dynamic> _celda({
  required int x,
  required int y,
  String type = 'ESTUDIANTE',
  String? label,
  int? equipoId,
  Map<String, dynamic>? equipo,
}) => {
      'id': 'slot-$x-$y',
      'x': x,
      'y': y,
      'type': type,
      if (label != null) 'label': label,
      if (equipoId != null) 'equipoId': equipoId,
      if (equipo != null) 'equipo': equipo,
    };

Map<String, dynamic> _equipo(int id, {String tipo = 'PC'}) => {
      'id': id,
      'tipo': {'nombre': tipo, 'icono': 'laptop'},
      'estadoOperativo': 'ACTIVO',
      'estadoTecnico': 'FALLA_REPORTADA',
    };

void main() {
  group('Laboratorio.fromJson', () {
    test('lee el plano real del detalle de un laboratorio', () {
      final lab = Laboratorio.fromJson({
        'id': 4,
        'nombre': 'Lab 101',
        'numero': '101',
        'pisoId': 2,
        'layoutJson': [
          [
            _celda(x: 0, y: 0, type: 'DOCENTE', equipoId: 10, equipo: _equipo(10)),
            _celda(x: 1, y: 0, type: 'PASILLO'),
          ],
          [
            _celda(x: 0, y: 1, label: 'P-03', equipoId: 11, equipo: _equipo(11)),
          ],
        ],
      });

      expect(lab.id, 4);
      expect(lab.layoutJson.length, 2);
      expect(lab.layoutJson[0].length, 2);
      expect(lab.layoutJson[0][0].equipoId, 10);
      expect(lab.layoutJson[0][0].type, SlotType.docente);
      expect(lab.layoutJson[1][0].label, 'P-03');
      expect(lab.layoutJson[0][0].equipo?.tipo, 'PC');
    });

    test('un espacio sin plano queda con el plano vacío, no revienta', () {
      final lab = Laboratorio.fromJson({'id': 1, 'nombre': 'Aula sin plano', 'layoutJson': null});
      expect(lab.layoutJson, isEmpty);
      expect(PlanoEspacio.desdeLayout(lab.layoutJson).tienePlano, isFalse);
    });

    test('tolera un layout que no es lista, filas que no son listas y celdas basura', () {
      expect(Laboratorio.fromJson({'id': 1, 'nombre': 'X', 'layoutJson': 'nada'}).layoutJson, isEmpty);

      final lab = Laboratorio.fromJson({
        'id': 1,
        'nombre': 'X',
        'layoutJson': [
          'esto no es una fila',
          [
            _celda(x: 0, y: 0, equipoId: 5, equipo: _equipo(5)),
            {'id': 'sin-posicion', 'type': 'ESTUDIANTE'},
            'basura',
          ],
        ],
      });
      // La fila que no es lista se descarta; la celda sin x/y también, y la
      // buena sobrevive.
      expect(lab.layoutJson.length, 1);
      expect(lab.layoutJson[0].length, 1);
      expect(lab.layoutJson[0][0].equipoId, 5);
    });

    test('celdas con campos ausentes o de otro tipo: x/y como texto, sin id, sin type', () {
      final lab = Laboratorio.fromJson({
        'id': 1,
        'nombre': 'X',
        'layoutJson': [
          [
            {'x': '2', 'y': '1', 'equipoId': '7'},
          ],
        ],
      });
      final celda = lab.layoutJson[0][0];
      expect(celda.x, 2);
      expect(celda.y, 1);
      expect(celda.equipoId, 7);
      expect(celda.type, SlotType.vacio);
      expect(celda.id, isNotEmpty);
      expect(celda.label, isNull);
    });

    test('una celda con equipo ilegible conserva el equipoId', () {
      final lab = Laboratorio.fromJson({
        'id': 1,
        'nombre': 'X',
        'layoutJson': [
          [
            {'x': 0, 'y': 0, 'equipoId': 9, 'equipo': {'sin': 'id'}},
          ],
        ],
      });
      expect(lab.layoutJson[0][0].equipoId, 9);
      expect(lab.layoutJson[0][0].equipo, isNull);
    });

    test('un piso con layout raro adentro tampoco revienta el espacio', () {
      final lab = Laboratorio.fromJson({
        'id': 1,
        'nombre': 'X',
        'piso': {'id': 3, 'numero': 1, 'layoutJson': ['no es fila', [{'label': 'A'}, 'basura']]},
        'layoutJson': null,
      });
      expect(lab.piso?.id, 3);
      expect(lab.piso?.layoutJson.length, 1);
      expect(lab.piso?.layoutJson[0][0].label, 'A');
    });
  });

  group('PlanoEspacio', () {
    final plano = PlanoEspacio.desdeLayout(
      Laboratorio.fromJson({
        'id': 1,
        'nombre': 'Lab',
        'layoutJson': [
          [
            _celda(x: 0, y: 0, equipoId: 10, equipo: _equipo(10)),
            _celda(x: 2, y: 0, label: '  ', equipoId: 11, equipo: _equipo(11)),
          ],
          [
            _celda(x: 1, y: 1, label: 'Mesa 7', equipoId: 12, equipo: _equipo(12)),
            _celda(x: 2, y: 1, type: 'BLOQUEADO'),
          ],
        ],
      }).layoutJson,
    );

    test('ubica cada equipo del plano', () {
      expect(plano.posicionDe(10)?.x, 0);
      expect(plano.posicionDe(10)?.y, 0);
      expect(plano.posicionDe(12)?.y, 1);
      expect(plano.posicionDe(99), isNull);
      expect(plano.tienePlano, isTrue);
      expect(plano.sinEquiposUbicados, isFalse);
    });

    test('la descripción usa la etiqueta del puesto o fila/puesto contando desde 1', () {
      expect(plano.posicionDe(12)?.descripcion, 'Mesa 7');
      expect(plano.posicionDe(10)?.descripcion, 'Fila 1, puesto 1');
      // Etiqueta en blanco: no sirve como nombre, se cae a fila/puesto.
      expect(plano.posicionDe(11)?.descripcion, 'Fila 1, puesto 3');
    });

    test('el orden recorre la sala por filas y de izquierda a derecha', () {
      final orden = [10, 11, 12].map((id) => plano.ordenDe(id)!).toList();
      expect(orden, [orden[0], orden[1], orden[2]]..sort());
      expect(plano.ordenDe(10)! < plano.ordenDe(11)!, isTrue);
      expect(plano.ordenDe(11)! < plano.ordenDe(12)!, isTrue);
      expect(plano.ordenDe(99), isNull);
    });

    test('cuenta cuántos de los equipos de un ticket están ubicados', () {
      expect(plano.ubicadosEntre([10, 12, 99]), 2);
      expect(plano.ubicadosEntre(const []), 0);
      expect(PlanoEspacio.vacio.ubicadosEntre([10]), 0);
    });

    test('un plano sin equipos ubicados lo dice', () {
      final soloMuebles = PlanoEspacio.desdeLayout(
        Laboratorio.fromJson({
          'id': 1,
          'nombre': 'Lab',
          'layoutJson': [
            [_celda(x: 0, y: 0, type: 'PASILLO')],
          ],
        }).layoutJson,
      );
      expect(soloMuebles.tienePlano, isTrue);
      expect(soloMuebles.sinEquiposUbicados, isTrue);
    });

    test('el plano vacío no tiene nada que dibujar', () {
      expect(PlanoEspacio.vacio.tienePlano, isFalse);
      expect(PlanoEspacio.vacio.posicionDe(1), isNull);
      expect(PlanoEspacio.desdeLayout(const []).tienePlano, isFalse);
    });

    test('un equipo repetido en dos celdas se queda con la primera', () {
      final repetido = PlanoEspacio.desdeLayout(
        Laboratorio.fromJson({
          'id': 1,
          'nombre': 'Lab',
          'layoutJson': [
            [_celda(x: 0, y: 0, equipoId: 10), _celda(x: 1, y: 0, equipoId: 10)],
          ],
        }).layoutJson,
      );
      expect(repetido.posicionDe(10)?.x, 0);
    });

    test('una celda sin equipoId pero con equipo adentro también ubica', () {
      final soloEquipo = PlanoEspacio.desdeLayout(
        Laboratorio.fromJson({
          'id': 1,
          'nombre': 'Lab',
          'layoutJson': [
            [_celda(x: 3, y: 2, equipo: _equipo(42))],
          ],
        }).layoutJson,
      );
      expect(soloEquipo.posicionDe(42)?.descripcion, 'Fila 3, puesto 4');
    });
  });
}
