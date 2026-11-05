import 'dart:async';
import 'dart:io';

import 'package:flutter_secure_storage/test/test_flutter_secure_storage_platform.dart';
import 'package:flutter_secure_storage_platform_interface/flutter_secure_storage_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/services/api_service.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  const originalOrigin = 'https://control-fallas.dev';
  HttpServer? server;
  int statusCode = 200;
  Duration? responseDelay;

  Future<HttpServer> startServer() async {
    final newServer = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    newServer.listen((request) async {
      if (responseDelay != null) await Future.delayed(responseDelay!);
      request.response.statusCode = statusCode;
      request.response.headers.contentType = ContentType.json;
      request.response.write('{"data":{}}');
      await request.response.close();
    });
    return newServer;
  }

  setUp(() async {
    // TestWidgetsFlutterBinding instala un HttpOverrides que hace que
    // cualquier HttpClient devuelva 400 sin tocar la red -- hay que
    // desactivarlo para que el cliente real llegue al servidor local.
    HttpOverrides.global = null;
    FlutterSecureStoragePlatform.instance = TestFlutterSecureStoragePlatform(
      {},
    );
    statusCode = 200;
    responseDelay = null;
    server = await startServer();
    ApiService.publicOrigin = 'http://127.0.0.1:${server!.port}';
  });

  tearDown(() async {
    await server?.close(force: true);
    ApiService.publicOrigin = originalOrigin;
  });

  Future<SessionValidationResult> validate() => ApiService().validateSession();

  test('200 se mapea a valid', () async {
    statusCode = 200;
    expect(await validate(), SessionValidationResult.valid);
  });

  test('401 se mapea a invalid (sesión realmente revocada)', () async {
    statusCode = 401;
    expect(await validate(), SessionValidationResult.invalid);
  });

  test('403 se mapea a invalid (sesión realmente revocada)', () async {
    statusCode = 403;
    expect(await validate(), SessionValidationResult.invalid);
  });

  for (final code in [500, 502, 503]) {
    test(
      '$code se mapea a retryableFailure (fallo transitorio del servidor)',
      () async {
        statusCode = code;
        expect(await validate(), SessionValidationResult.retryableFailure);
      },
    );
  }

  test(
    'servidor inalcanzable lanza SocketException (no se traga como invalid)',
    () async {
      // Cerrar el servidor deja el puerto sin nadie escuchando: la próxima
      // conexión se rechaza igual que si el servidor estuviera caído.
      await server?.close(force: true);
      await expectLater(validate(), throwsA(isA<SocketException>()));
    },
  );

  test(
    'una respuesta lenta deja que el timeout del llamador se dispare',
    () async {
      responseDelay = const Duration(seconds: 2);
      await expectLater(
        validate().timeout(const Duration(milliseconds: 200)),
        throwsA(isA<TimeoutException>()),
      );
    },
  );
}
