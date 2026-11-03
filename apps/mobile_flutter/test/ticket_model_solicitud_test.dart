import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/models/ticket_model.dart';

void main() {
  group('Ticket.fromJson con tipo SOLICITUD', () {
    test('un ticket sin el campo tipo sigue siendo FALLA (compatibilidad)', () {
      final ticket = Ticket.fromJson({
        'id': 1,
        'titulo': 'Mouse no funciona',
        'estado': 'PENDIENTE',
        'prioridad': 'MEDIA',
        'fechaReporte': '2026-10-01T10:00:00.000Z',
      });
      expect(ticket.tipo, 'FALLA');
      expect(ticket.esSolicitud, isFalse);
      expect(ticket.alcanceEspacioCompleto, isFalse);
      expect(ticket.cerradoConExcepciones, isFalse);
    });

    test('parsea la forma que trae la lista GET /api/tickets', () {
      // GET /api/tickets devuelve los campos escalares del Ticket de Prisma
      // (tipo, alcanceEspacioCompleto, categoriaMantencionId,
      // cerradoConExcepciones, asignadoA) pero NO las relaciones
      // categoriaMantencion/solicitudItemOrigen ni fallasDerivadas por item.
      final json = {
        'id': 42,
        'titulo': 'Instalar AlmaLinux',
        'descripcion': 'Instalar AlmaLinux en todo el laboratorio',
        'estado': 'PENDIENTE',
        'prioridad': 'MEDIA',
        'tipo': 'SOLICITUD',
        'alcanceEspacioCompleto': true,
        'cerradoConExcepciones': false,
        'categoriaMantencionId': null,
        'fechaReporte': '2026-11-01T09:00:00.000Z',
        'asignadoA': 'user_soporte_1',
        'asignadoANombre': 'Soporte Uno',
        'laboratorioId': 5,
        'aulaId': null,
        'itemsEquipo': [
          {
            'id': 100,
            'equipoId': 10,
            'descripcionFalla': 'Instalar AlmaLinux en todo el laboratorio',
            'estado': 'PENDIENTE',
            'resultado': 'PENDIENTE',
            'detalle': null,
            'equipo': {
              'id': 10,
              'codigoQR': 'EQ-010',
              'estado': 'ACTIVO',
              'tipo': {'nombre': 'PC'},
            },
          },
        ],
        'comentarios': [],
      };

      final ticket = Ticket.fromJson(json);
      expect(ticket.esSolicitud, isTrue);
      expect(ticket.alcanceEspacioCompleto, isTrue);
      expect(ticket.categoriaMantencionId, isNull);
      expect(ticket.categoriaMantencion, isNull);
      expect(ticket.solicitudItemOrigen, isNull);
      expect(ticket.asignado?.id, 'user_soporte_1');

      final item = ticket.itemsEquipo.single;
      expect(item.resultado, 'PENDIENTE');
      expect(item.detalle, isNull);
      expect(item.fallasDerivadas, isEmpty);
    });

    test('parsea la forma que trae el detalle GET /api/tickets/[id]', () {
      // El detalle agrega fallasDerivadas por item, categoriaMantencion y
      // solicitudItemOrigen, que la lista no trae.
      final json = {
        'id': 42,
        'titulo': 'Instalar AlmaLinux',
        'estado': 'EN_REVISION',
        'prioridad': 'MEDIA',
        'tipo': 'SOLICITUD',
        'alcanceEspacioCompleto': false,
        'cerradoConExcepciones': false,
        'categoriaMantencionId': 3,
        'categoriaMantencion': {'id': 3, 'nombre': 'Software'},
        'fechaReporte': '2026-11-01T09:00:00.000Z',
        'asignadoA': 'user_soporte_1',
        'laboratorioId': 5,
        'itemsEquipo': [
          {
            'id': 100,
            'equipoId': 10,
            'descripcionFalla': 'Instalar AlmaLinux',
            'estado': 'PENDIENTE',
            'resultado': 'CON_FALLA',
            'detalle': 'No bootea tras la instalación',
            'fallasDerivadas': [
              {
                'id': 77,
                'titulo': 'Falla al ejecutar la solicitud #42',
                'estado': 'PENDIENTE',
                'fechaReporte': '2026-11-02T09:00:00.000Z',
              },
            ],
          },
        ],
        'comentarios': [],
      };

      final ticket = Ticket.fromJson(json);
      expect(ticket.categoriaMantencion?.nombre, 'Software');
      final item = ticket.itemsEquipo.single;
      expect(item.resultado, 'CON_FALLA');
      expect(item.detalle, 'No bootea tras la instalación');
      expect(item.fallasDerivadas, hasLength(1));
      expect(item.fallasDerivadas.single.id, 77);
      expect(item.fallasDerivadas.single.estado, 'PENDIENTE');
    });

    test('una FALLA nacida de una solicitud trae solicitudItemOrigen', () {
      final json = {
        'id': 77,
        'titulo': 'Falla al ejecutar la solicitud #42',
        'estado': 'PENDIENTE',
        'prioridad': 'MEDIA',
        'tipo': 'FALLA',
        'fechaReporte': '2026-11-02T09:00:00.000Z',
        'solicitudItemOrigen': {'id': 100, 'ticketId': 42, 'equipoId': 10},
        'itemsEquipo': [],
        'comentarios': [],
      };

      final ticket = Ticket.fromJson(json);
      expect(ticket.esSolicitud, isFalse);
      expect(ticket.solicitudItemOrigen?.ticketId, 42);
      expect(ticket.solicitudItemOrigen?.equipoId, 10);
    });

    test('cerradoConExcepciones true se refleja en el modelo', () {
      final ticket = Ticket.fromJson({
        'id': 42,
        'titulo': 'Instalar AlmaLinux',
        'estado': 'CERRADO',
        'prioridad': 'MEDIA',
        'tipo': 'SOLICITUD',
        'cerradoConExcepciones': true,
        'fechaReporte': '2026-11-01T09:00:00.000Z',
        'itemsEquipo': [],
        'comentarios': [],
      });
      expect(ticket.cerradoConExcepciones, isTrue);
    });
  });

  group('CategoriaMantencion.fromJson', () {
    test('parsea el catálogo de GET /api/mantenciones/categorias', () {
      final categoria = CategoriaMantencion.fromJson({
        'id': 3,
        'nombre': 'Software',
        'descripcion': 'Instalación y configuración de software',
      });
      expect(categoria.id, 3);
      expect(categoria.nombre, 'Software');
    });
  });
}
