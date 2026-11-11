import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter_secure_storage/test/test_flutter_secure_storage_platform.dart';
import 'package:flutter_secure_storage_platform_interface/flutter_secure_storage_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/services/api_service.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late HttpServer server;
  late String oldOrigin;
  late Completer<void> received;
  late Completer<void> release;
  var requests = 0, status = 200;
  setUp(() async {
    HttpOverrides.global = null;
    FlutterSecureStoragePlatform.instance = TestFlutterSecureStoragePlatform(
      {},
    );
    await ApiService().saveToken('S1');
    await ApiService().saveUserInfo({'id': 'u1'});
    requests = 0;
    status = 200;
    received = Completer<void>();
    release = Completer<void>();
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    oldOrigin = ApiService.publicOrigin;
    ApiService.publicOrigin = 'http://127.0.0.1:${server.port}';
    server.listen((request) async {
      requests++;
      expect(request.headers.value('authorization'), 'Bearer S1');
      if (!received.isCompleted) received.complete();
      await release.future;
      request.response.statusCode = status;
      request.response.write(
        jsonEncode({
          'data': {
            'session': {'accessToken': 'S2', 'sessionId': 'S2'},
          },
          'error': {'code': 'PRINCIPAL_INACTIVE'},
        }),
      );
      await request.response.close();
    });
  });
  tearDown(() async {
    if (!release.isCompleted) release.complete();
    await server.close(force: true);
    ApiService.publicOrigin = oldOrigin;
  });

  test(
    'two API instances share one HTTP renew and both wait for S2 to be stored',
    () async {
      final first = ApiService().renewSession();
      await received.future;
      final second = ApiService().renewSession();
      expect(requests, 1);
      release.complete();
      expect(await Future.wait([first, second]), [
        SessionRenewResult.renewed,
        SessionRenewResult.renewed,
      ]);
      expect(requests, 1);
      expect(await ApiService().getToken(), 'S2');
    },
  );
  for (final code in [401, 403, 500, 502, 409, 429]) {
    test(
      'renew $code has the correct definitive/transient classification',
      () async {
        status = code;
        release.complete();
        expect(
          await ApiService().renewSession(),
          code == 401 || code == 403
              ? SessionRenewResult.revoked
              : SessionRenewResult.retryableFailure,
        );
        expect(await ApiService().getToken(), 'S1');
      },
    );
  }
  test('logout during renew cannot restore credentials', () async {
    final renewing = ApiService().renewSession();
    await received.future;
    await ApiService().deleteToken();
    release.complete();
    expect(await renewing, SessionRenewResult.retryableFailure);
    expect(await ApiService().getToken(), isNull);
  });
  test('late 401 for S1 cannot invalidate a newer login', () async {
    status = 401;
    final renewing = ApiService().renewSession();
    await received.future;
    await ApiService().saveToken('new-login');
    release.complete();
    expect(await renewing, SessionRenewResult.retryableFailure);
    expect(await ApiService().getToken(), 'new-login');
  });
  test('server down is retryable and keeps token', () async {
    await server.close(force: true);
    expect(
      await ApiService().renewSession(),
      SessionRenewResult.retryableFailure,
    );
    expect(await ApiService().getToken(), 'S1');
  });
}
