import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/models/laboratorio_model.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/espacio_plano_service.dart';
import 'package:mobile_flutter/tickets/plano_equipos.dart';

/// La caché del plano tiene que estar aislada por servidor: el usuario puede
/// cambiar de servidor desde el login (`ServerConfig`) y los ids de
/// laboratorio y aula se repiten entre servidores, así que `lab:1` del
/// servidor viejo no puede dibujarse como si fuera del nuevo.
PlanoEspacio _planoCon(int equipoId) => PlanoEspacio.desdeLayout(
      Laboratorio.fromJson({
        'id': 1,
        'nombre': 'Lab',
        'layoutJson': [
          [
            {'id': 's-0-0', 'x': 0, 'y': 0, 'type': 'ESTUDIANTE', 'equipoId': equipoId},
          ],
        ],
      }).layoutJson,
    );

void main() {
  final origenOriginal = ApiService.publicOrigin;
  final servicio = EspacioPlanoService.instance;

  setUp(() {
    servicio.limpiar();
    ApiService.publicOrigin = 'http://servidor-a.test';
  });

  tearDown(() {
    servicio.limpiar();
    ApiService.publicOrigin = origenOriginal;
  });

  group('claveEspacio', () {
    test('lleva el origen del servidor, el tipo de espacio y el id', () {
      final clave = EspacioPlanoService.claveEspacio(laboratorioId: 1);
      expect(clave, contains('http://servidor-a.test'));
      expect(clave, contains('lab:1'));
    });

    test('el mismo id en dos servidores son claves distintas', () {
      final enA = EspacioPlanoService.claveEspacio(laboratorioId: 1);
      ApiService.publicOrigin = 'http://servidor-b.test';
      final enB = EspacioPlanoService.claveEspacio(laboratorioId: 1);
      expect(enA, isNot(enB));
    });

    test('un laboratorio y un aula con el mismo id no se pisan', () {
      expect(
        EspacioPlanoService.claveEspacio(laboratorioId: 7),
        isNot(EspacioPlanoService.claveEspacio(aulaId: 7)),
      );
    });

    test('sin espacio no hay clave', () {
      expect(EspacioPlanoService.claveEspacio(), isNull);
    });
  });

  group('aislamiento entre servidores', () {
    test('el plano cacheado de un servidor no se ve desde otro', () {
      servicio.sembrarParaPruebas(_planoCon(10), laboratorioId: 1);
      expect(servicio.enCache(laboratorioId: 1)?.posicionDe(10), isNotNull);

      ApiService.publicOrigin = 'http://servidor-b.test';
      expect(servicio.enCache(laboratorioId: 1), isNull);

      // Y al volver al primero, lo suyo sigue estando.
      ApiService.publicOrigin = 'http://servidor-a.test';
      expect(servicio.enCache(laboratorioId: 1)?.posicionDe(10), isNotNull);
    });

    test('cada servidor guarda su propio plano para el mismo id', () {
      servicio.sembrarParaPruebas(_planoCon(10), laboratorioId: 1);
      ApiService.publicOrigin = 'http://servidor-b.test';
      servicio.sembrarParaPruebas(_planoCon(99), laboratorioId: 1);

      expect(servicio.enCache(laboratorioId: 1)?.posicionDe(99), isNotNull);
      expect(servicio.enCache(laboratorioId: 1)?.posicionDe(10), isNull);

      ApiService.publicOrigin = 'http://servidor-a.test';
      expect(servicio.enCache(laboratorioId: 1)?.posicionDe(10), isNotNull);
      expect(servicio.enCache(laboratorioId: 1)?.posicionDe(99), isNull);
    });

    test('un aula no se confunde con el laboratorio del mismo id', () {
      servicio.sembrarParaPruebas(_planoCon(10), laboratorioId: 5);
      expect(servicio.enCache(aulaId: 5), isNull);
      expect(servicio.enCache(laboratorioId: 5), isNotNull);
    });
  });

  group('limpiar', () {
    test('deja la caché vacía (cambio de servidor y cierre de sesión)', () {
      servicio.sembrarParaPruebas(_planoCon(10), laboratorioId: 1);
      servicio.sembrarParaPruebas(_planoCon(11), aulaId: 2);
      servicio.limpiar();
      expect(servicio.enCache(laboratorioId: 1), isNull);
      expect(servicio.enCache(aulaId: 2), isNull);
    });
  });
}
