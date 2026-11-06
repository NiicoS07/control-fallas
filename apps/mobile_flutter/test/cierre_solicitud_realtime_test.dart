import 'dart:convert';
import 'dart:io';

import 'package:flutter_secure_storage/test/test_flutter_secure_storage_platform.dart';
import 'package:flutter_secure_storage_platform_interface/flutter_secure_storage_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/providers/tickets_provider.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';

import 'fake_shared_preferences_async.dart';

/// El movil reacciona al cierre de una SOLICITUD cuando lo cierra OTRO cliente.
///
/// El frame de abajo no esta inventado: es el `DomainEvent` que `POST
/// /api/tickets/{id}/close` emite de verdad para una solicitud (volcado de la
/// tabla contra un Postgres efimero), con las `queryKeys` que arma
/// `ticketQueryKeys`. Lo que fija esta prueba es el contrato entre esas claves
/// y los invalidadores del movil: si el servidor dejara de mandar
/// `tickets:list` / `tickets:detail:{id}`, o si el filtro de
/// `TicketsProvider` / `invalidatesTicket` dejara de reconocerlas, el ticket se
/// quedaria pintado con el estado viejo hasta el siguiente refresco manual.
const String _soporteId = 'soporte-1';
const String _tenantId = 'tenant-1';

Map<String, dynamic> _solicitud(String estado) => {
      'id': 7,
      'titulo': 'Instalar Fedora Linux',
      'estado': estado,
      'prioridad': 'MEDIA',
      'tipo': 'SOLICITUD',
      'alcanceEspacioCompleto': true,
      'asignadoA': _soporteId,
      'asignadoANombre': 'Ana',
      'laboratorioId': 401,
      'fechaReporte': '2026-11-01T10:00:00.000Z',
      'itemsEquipo': const [],
      'comentarios': const [],
      'reaperturas': const [],
    };

/// El frame que el servidor emite al cerrar la solicitud, copiado del volcado
/// de `DomainEvent` de una ejecucion real (close/route.ts -> ticketQueryKeys).
Map<String, dynamic> _frameCierre() => {
      'schemaVersion': 1,
      'eventId': 'evento-cierre-7',
      'type': 'TicketChanged',
      'aggregate': {'type': 'TICKET', 'id': '7', 'version': 5},
      'changeKinds': ['closed'],
      'queryKeys': [
        'tenant:$_tenantId:tickets:list',
        'tenant:$_tenantId:tickets:detail:7',
        'tenant:$_tenantId:tickets:mine:credencial-1',
        'tenant:$_tenantId:tickets:assigned:$_soporteId',
      ],
      'occurredAt': '2026-11-01T12:00:00.000Z',
    };

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  const originalOrigin = 'https://control-fallas.dev';
  late HttpServer server;
  late String estadoEnServidor;

  setUp(() async {
    HttpOverrides.global = null;
    FlutterSecureStoragePlatform.instance = TestFlutterSecureStoragePlatform({
      'auth_token': 'token-de-prueba',
      'user_info': jsonEncode({'id': _soporteId, 'rol': 'SOPORTE_TECNICO'}),
    });
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();

    estadoEnServidor = 'REPARADO';
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((request) async {
      await request.drain<void>();
      request.response.headers.contentType = ContentType.json;
      if (request.uri.path == '/api/tickets') {
        request.response.write(jsonEncode([_solicitud(estadoEnServidor)]));
      } else {
        request.response.statusCode = 404;
        request.response.write('{"error":{"code":"NOT_FOUND","message":"no"}}');
      }
      await request.response.close();
    });
    ApiService.publicOrigin = 'http://127.0.0.1:${server.port}';
  });

  tearDown(() async {
    await server.close(force: true);
    ApiService.publicOrigin = originalOrigin;
  });

  test('las claves del cierre apuntan al detalle del ticket', () {
    final claves = (_frameCierre()['queryKeys'] as List).cast<String>();
    expect(RealtimeService.invalidatesTicket(claves, '7'), isTrue);
    expect(RealtimeService.invalidatesTicket(claves, '8'), isFalse);
  });

  test('el evento de cierre recarga la lista de tickets del movil', () async {
    final tickets = TicketsProvider();
    await tickets.loadTickets(forceRefresh: true, silent: true);
    expect(tickets.tickets.single.estado, 'REPARADO');

    estadoEnServidor = 'CERRADO';
    await RealtimeService.instance.ingestEvent(_frameCierre(), source: 'socket');
    // `ingestEvent` dispara la recarga sin esperarla.
    for (var i = 0; i < 40 && tickets.tickets.single.estado != 'CERRADO'; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }

    expect(tickets.tickets.single.estado, 'CERRADO',
        reason: 'la lista del movil no reacciono al evento de cierre');
    tickets.dispose();
  });
}
