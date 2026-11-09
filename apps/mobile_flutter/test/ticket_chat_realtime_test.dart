import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/test/test_flutter_secure_storage_platform.dart';
import 'package:flutter_secure_storage_platform_interface/flutter_secure_storage_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/models/ticket_model.dart';
import 'package:mobile_flutter/models/user_model.dart' as sesion;
import 'package:mobile_flutter/providers/auth_provider.dart';
import 'package:mobile_flutter/screens/ticket_chat_screen.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:mobile_flutter/theme/app_theme.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';

import 'fake_shared_preferences_async.dart';

class _AuthConSoporte extends AuthProvider {
  @override
  final sesion.User user = sesion.User(
    id: 'soporte-1',
    email: 'soporte@example.test',
    nombre: 'Ana',
    apellido: 'Lopez',
    rol: 'SOPORTE_TECNICO',
  );
}

Map<String, dynamic> _ticket({
  String tipo = 'SOLICITUD',
  String estado = 'EN_REVISION',
  bool convertida = false,
}) => {
  'id': 7,
  'titulo': 'Trabajo del laboratorio',
  'estado': estado,
  'tipo': tipo,
  'mantencionProgramada': tipo == 'MANTENCION',
  'asignadoA': tipo == 'MANTENCION' ? null : 'soporte-1',
  'asignadoANombre': 'Ana Lopez',
  'asignaciones': [
    if (tipo == 'MANTENCION') {'usuarioId': 'soporte-1', 'nombre': 'Ana Lopez'},
  ],
  'mantencionesDerivadas': [
    if (convertida) {'id': 91, 'estado': 'PENDIENTE', 'periodo': '2027-1'},
  ],
  'comentarios': [
    if (convertida)
      {
        'id': 1,
        'mensaje': 'Convertida en mantención #91',
        'autorNombre': 'Administración',
        'autorId': 'admin-1',
        'autorTipo': 'ADMIN',
        'esSistema': true,
        'createdAt': '2026-11-01T12:00:00.000Z',
      },
  ],
};

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late HttpServer server;
  late String originalOrigin;
  late Map<String, dynamic> ticketEnServidor;
  late int recargas;

  setUp(() async {
    FlutterSecureStoragePlatform.instance = TestFlutterSecureStoragePlatform({
      'auth_token': 'token-de-prueba',
    });
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
    ticketEnServidor = _ticket();
    recargas = 0;
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((request) async {
      await request.drain<void>();
      request.response.headers.contentType = ContentType.json;
      if (request.uri.path == '/api/tickets') {
        recargas++;
        request.response.write(jsonEncode([ticketEnServidor]));
      } else if (request.uri.path == '/api/tickets/7') {
        recargas++;
        request.response.write(jsonEncode({'data': ticketEnServidor}));
      } else {
        request.response.statusCode = 404;
      }
      await request.response.close();
    });
    originalOrigin = ApiService.publicOrigin;
    ApiService.publicOrigin = 'http://127.0.0.1:${server.port}';
  });

  tearDown(() async {
    await RealtimeService.instance.endSession();
    RealtimeService.instance.setSessionRevokedHandler(null);
    await server.close(force: true);
    ApiService.publicOrigin = originalOrigin;
  });

  Future<void> abrir(WidgetTester tester, Map<String, dynamic> inicial) async {
    HttpOverrides.global = null;
    await tester.pumpWidget(
      ChangeNotifierProvider<AuthProvider>(
        create: (_) => _AuthConSoporte(),
        child: MaterialApp(
          theme: ThemeData(extensions: const [AppTheme.lightPalette]),
          home: TicketChatScreen(ticket: Ticket.fromJson(inicial)),
        ),
      ),
    );
    await tester.pump();
    expect(find.byType(TextField), findsOneWidget);
  }

  Future<void> invalidar(WidgetTester tester, String eventId) async {
    await tester.runAsync(() async {
      await RealtimeService.instance.ingestEvent({
        'schemaVersion': 1,
        'eventId': eventId,
        'type': 'TicketChanged',
        'aggregate': {'type': 'TICKET', 'id': '7', 'version': 2},
        'changeKinds': ['closed'],
        'queryKeys': ['tenant:tenant-1:tickets:detail:7'],
        'occurredAt': '2026-11-01T12:00:00.000Z',
      }, source: 'socket');
      for (var i = 0; i < 100 && recargas == 0; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 10));
      }
      await Future<void>.delayed(const Duration(milliseconds: 100));
    });
    await tester.pumpAndSettle();
    expect(recargas, greaterThan(0));
  }

  testWidgets(
    'R2: chat abierto recibe conversión por realtime, oculta escritura y muestra aviso/enlace',
    (tester) async {
      await abrir(tester, _ticket());
      ticketEnServidor = _ticket(estado: 'CERRADO', convertida: true);
      await invalidar(tester, 'conversion-chat-7');
      expect(find.byType(TextField), findsNothing);
      expect(find.text('Convertida en mantención #91'), findsOneWidget);
      expect(find.text('Ver mantención #91'), findsOneWidget);
      expect(
        find.textContaining('la solicitud no se vuelve a ejecutar'),
        findsOneWidget,
      );
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets(
    'el chat legacy también usa el estado cancelado recién recargado',
    (tester) async {
      await abrir(tester, _ticket(tipo: 'FALLA'));
      ticketEnServidor = _ticket(tipo: 'FALLA', estado: 'CANCELADO');
      await invalidar(tester, 'cancelacion-chat-7');
      expect(find.byType(TextField), findsNothing);
      expect(find.textContaining('Este ticket está cancelado'), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets(
    'el chat de mantenciones también deja de ofrecer escritura al cerrar por realtime',
    (tester) async {
      await abrir(tester, _ticket(tipo: 'MANTENCION'));
      ticketEnServidor = _ticket(tipo: 'MANTENCION', estado: 'CERRADO');
      await invalidar(tester, 'cierre-mantencion-chat-7');
      expect(find.byType(TextField), findsNothing);
      expect(find.textContaining('Este ticket está cerrado'), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );
}
