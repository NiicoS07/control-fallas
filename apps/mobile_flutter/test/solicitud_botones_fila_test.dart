import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/test/test_flutter_secure_storage_platform.dart';
import 'package:flutter_secure_storage_platform_interface/flutter_secure_storage_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:mobile_flutter/models/ticket_model.dart';
// `User` también existe en ticket_model.dart (el asignado de un ticket):
// el prefijo deja claro cuál es la del usuario con sesión.
import 'package:mobile_flutter/models/user_model.dart' as sesion;
import 'package:mobile_flutter/providers/auth_provider.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:mobile_flutter/theme/app_theme.dart';
import 'package:mobile_flutter/widgets/solicitud_cerrar.dart';
import 'package:mobile_flutter/widgets/solicitud_equipos.dart';
import 'package:mobile_flutter/widgets/solicitud_reabrir.dart';
import 'package:mobile_flutter/widgets/solicitud_convertida_aviso.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';

import 'fake_shared_preferences_async.dart';

/// Los botones "Guardar"/"Confirmar" y "Cancelar" de una SOLICITUD viven en
/// un `Row`, y el tema le pone a todo botón `minimumSize:
/// Size.fromHeight(...)`, o sea ancho mínimo INFINITO. Dentro de una columna
/// eso solo los estira; dentro de un `Row` el ancho que recibe el hijo no
/// está acotado, así que el botón exigía un ancho infinito: en release no
/// hay assert que avise y el botón no se pintaba -- quedaba el hueco de su
/// alto y nada más, dejando al soporte sin forma de confirmar el resultado
/// de un equipo (ni de cerrar ni de reabrir la solicitud).
///
/// Estas pruebas fijan que los tres formularios pintan sus botones con un
/// tamaño medible, dentro de la pantalla y tocables.

const String _soporteId = 'soporte-1';

/// `AuthProvider` con la sesión ya resuelta: `SolicitudCerrar` y
/// `SolicitudReabrir` solo leen `user` de él. Se sustituye el getter en vez
/// de pasar por `checkAuth()` porque eso levanta la sesión de
/// `RealtimeService`, con temporizadores que un widget test no puede dejar
/// corriendo.
class _AuthConSoporte extends AuthProvider {
  @override
  final sesion.User? user = sesion.User(
    id: _soporteId,
    email: 'ana@control-fallas.dev',
    nombre: 'Ana',
    apellido: 'Lopez',
    rol: 'SOPORTE_TECNICO',
  );
}

TicketEquipmentItem _item(int id, {String resultado = 'PENDIENTE'}) =>
    TicketEquipmentItem.fromJson({
      'id': id,
      'equipoId': id * 10,
      'estado': 'PENDIENTE',
      'resultado': resultado,
      'equipo': {
        'id': id * 10,
        'codigoQR': 'EQP-$id',
        'estado': 'ACTIVO',
        'tipo': 'PC',
      },
    });

Ticket _solicitud({
  String estado = 'EN_REVISION',
  int? laboratorioId,
  List<Map<String, dynamic>>? items,
}) =>
    Ticket.fromJson({
      'id': 7,
      'titulo': 'Instalar AlmaLinux',
      'estado': estado,
      'prioridad': 'MEDIA',
      'tipo': 'SOLICITUD',
      'asignadoA': _soporteId,
      'asignadoANombre': 'Ana',
      'laboratorioId': laboratorioId,
      'categoriaMantencionId': 3,
      'itemsEquipo': items ??
          [
            {
              'id': 1,
              'equipoId': 10,
              'estado': 'REPARADO',
              'resultado': 'APLICADO',
            },
          ],
    });

Widget _app(Widget hijo, {AuthProvider? auth, double alturaBoton = 48.0}) {
  final contenido = MaterialApp(
    theme: AppTheme.getLightTheme(alturaBoton),
    home: Scaffold(body: SingleChildScrollView(child: hijo)),
  );
  if (auth == null) return contenido;
  return ChangeNotifierProvider<AuthProvider>.value(
    value: auth,
    child: contenido,
  );
}

/// Un botón "usable": existe, tiene un tamaño medible (no infinito ni cero),
/// entra en la pantalla y responde al toque. El tamaño infinito es
/// exactamente lo que rompía el render en release.
void _esperaBotonUsable(WidgetTester tester, String etiqueta) {
  final finder = find.text(etiqueta);
  expect(finder, findsOneWidget, reason: '"$etiqueta" no está en pantalla');
  final rect = tester.getRect(finder);
  expect(rect.width.isFinite && rect.width > 0, isTrue,
      reason: '"$etiqueta" quedó con un ancho no medible: ${rect.width}');
  expect(rect.height.isFinite && rect.height > 0, isTrue,
      reason: '"$etiqueta" quedó con un alto no medible: ${rect.height}');
  final pantalla = tester.view.physicalSize / tester.view.devicePixelRatio;
  expect(rect.left >= 0 && rect.right <= pantalla.width, isTrue,
      reason: '"$etiqueta" quedó fuera de la pantalla: $rect');
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    // El tema usa GoogleFonts: sin esto, en cuanto el test suelta el
    // HttpOverrides del binding, la fuente se intenta DESCARGAR de verdad y
    // deja temporizadores vivos (además de salir a la red en una prueba).
    GoogleFonts.config.allowRuntimeFetching = false;
    FlutterSecureStoragePlatform.instance = TestFlutterSecureStoragePlatform(
      {},
    );
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
  });

  tearDown(() async {
    await RealtimeService.instance.endSession();
    RealtimeService.instance.setSessionRevokedHandler(null);
  });

  Widget equipos({
    required List<TicketEquipmentItem> items,
    VoidCallback? onCambiado,
  }) =>
      SolicitudEquipos(
        ticketId: '7',
        items: items,
        alcanceEspacioCompleto: true,
        ubicacion: 'Laboratorio',
        puedeEjecutar: true,
        estado: 'EN_REVISION',
        userRol: 'SOPORTE_TECNICO',
        onCambiado: onCambiado ?? () {},
      );

  group('resultado de un equipo', () {
    testWidgets('elegir "Aplicado" deja Guardar y Cancelar a la vista',
        (tester) async {
      await tester.pumpWidget(_app(equipos(items: [_item(1), _item(2)])));

      await tester.tap(find.text('Aplicado').first);
      await tester.pumpAndSettle();

      _esperaBotonUsable(tester, 'Guardar');
      _esperaBotonUsable(tester, 'Cancelar');
    });

    testWidgets('Cancelar cierra el formulario y devuelve las acciones',
        (tester) async {
      await tester.pumpWidget(_app(equipos(items: [_item(1)])));

      await tester.tap(find.text('Aplicado'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Cancelar'));
      await tester.pumpAndSettle();

      expect(find.text('Guardar'), findsNothing);
      expect(find.text('Aplicado'), findsOneWidget); // vuelve a ser el botón
    });

    testWidgets('con el tamaño de botón "Grande" (accesibilidad) siguen '
        'usables', (tester) async {
      await tester.pumpWidget(
        _app(equipos(items: [_item(1)]), alturaBoton: 56.0),
      );

      await tester.tap(find.text('Con falla'));
      await tester.pumpAndSettle();

      _esperaBotonUsable(tester, 'Guardar');
      _esperaBotonUsable(tester, 'Cancelar');
      // El alto accesible se respeta: el arreglo suelta el ancho, no el alto.
      expect(
        tester.getSize(find.byType(ElevatedButton)).height,
        greaterThanOrEqualTo(56.0),
      );
    });
  });

  group('cierre y reapertura', () {
    testWidgets('el formulario de cierre muestra Confirmar cierre y Cancelar',
        (tester) async {
      await tester.pumpWidget(_app(
        SolicitudCerrar(ticket: _solicitud(), onCambiado: () {}),
        auth: _AuthConSoporte(),
      ));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Cerrar solicitud'));
      await tester.pumpAndSettle();

      _esperaBotonUsable(tester, 'Confirmar cierre');
      _esperaBotonUsable(tester, 'Cancelar');
    });

    testWidgets('el formulario de reapertura muestra Confirmar reapertura y '
        'Cancelar', (tester) async {
      await tester.pumpWidget(_app(
        SolicitudReabrir(
          ticket: _solicitud(estado: 'CERRADO'),
          onCambiado: () {},
        ),
        auth: _AuthConSoporte(),
      ));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Reabrir solicitud'));
      await tester.pumpAndSettle();

      _esperaBotonUsable(tester, 'Confirmar reapertura');
      _esperaBotonUsable(tester, 'Cancelar');
    });
  });

  group('Guardar llega al servidor', () {
    late HttpServer server;
    final peticiones = <Map<String, String>>[];
    const origenOriginal = 'https://control-fallas.dev';

    setUp(() async {
      server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      server.listen((request) async {
        final cuerpo = await utf8.decoder.bind(request).join();
        peticiones.add({
          'method': request.method,
          'path': request.uri.path,
          'body': cuerpo,
        });
        request.response.statusCode = 200;
        request.response.headers.contentType = ContentType.json;
        request.response.write('{"data":{"item":{}},"meta":{}}');
        await request.response.close();
      });
      ApiService.publicOrigin = 'http://127.0.0.1:${server.port}';
    });

    tearDown(() async {
      peticiones.clear();
      await server.close(force: true);
      ApiService.publicOrigin = origenOriginal;
    });

    testWidgets('marca el equipo como APLICADO y avisa del cambio',
        (tester) async {
      // El binding de pruebas instala, al arrancar cada test (después del
      // setUp), un HttpOverrides que contesta 400 sin tocar la red: hay que
      // soltarlo desde adentro del test para llegar al servidor local.
      HttpOverrides.global = null;
      var avisado = false;
      await tester.pumpWidget(_app(equipos(
        items: [_item(4)],
        onCambiado: () => avisado = true,
      )));

      await tester.tap(find.text('Aplicado'));
      await tester.pumpAndSettle();
      // La petición es E/S de verdad y el almacenamiento seguro va por un
      // canal de plataforma: con el reloj falso de `pumpAndSettle` nada de
      // eso avanza (y el botón muestra un spinner mientras guarda, que
      // nunca "se asienta"). Dentro de `runAsync` corre el bucle real.
      await tester.runAsync(() async {
        await tester.tap(find.text('Guardar'));
        for (var i = 0; i < 200 && peticiones.isEmpty; i++) {
          await Future<void>.delayed(const Duration(milliseconds: 10));
        }
        await Future<void>.delayed(const Duration(milliseconds: 100));
      });
      await tester.pump();

      expect(peticiones, hasLength(1));
      expect(peticiones.single['method'], 'PATCH');
      expect(peticiones.single['path'], '/api/tickets/items/4/resultado');
      expect(
        jsonDecode(peticiones.single['body']!),
        containsPair('resultado', 'APLICADO'),
      );
      expect(avisado, isTrue);
    });
  });
  testWidgets('R1: convertida no ofrece cerrar ni reabrir y enlaza su mantención cancelada', (tester) async {
    final auth = _AuthConSoporte();
    int? destino;
    for (final estado in ['CERRADO', 'EN_REVISION']) {
      final ticket = Ticket.fromJson({
        'id': 7, 'titulo': 'Solicitud convertida', 'tipo': 'SOLICITUD', 'estado': estado,
        'asignadoA': _soporteId, 'mantencionesDerivadas': [{'id': 91, 'estado': 'CANCELADO', 'periodo': '2027-1'}],
        'itemsEquipo': [{'id': 1, 'equipoId': 10, 'estado': 'REPARADO', 'resultado': 'APLICADO'}],
      });
      expect(ticket.solicitudConvertida, isTrue);
      await tester.pumpWidget(_app(Column(children: [
        SolicitudConvertidaAviso(mantenciones: ticket.mantencionesDerivadas, onVerMantencion: (id) => destino = id),
        SolicitudReabrir(ticket: ticket, onCambiado: () {}),
        SolicitudCerrar(ticket: ticket, onCambiado: () {}),
      ]), auth: auth));
      expect(find.text('Reabrir solicitud'), findsNothing);
      expect(find.text('Cerrar solicitud'), findsNothing);
      expect(find.text('Ver mantención #91 (cancelada)'), findsOneWidget);
      await tester.tap(find.text('Ver mantención #91 (cancelada)'));
      expect(destino, 91); expect(tester.takeException(), isNull);
    }
  });

}
