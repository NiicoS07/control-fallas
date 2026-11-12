import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_secure_storage/test/test_flutter_secure_storage_platform.dart';
import 'package:flutter_secure_storage_platform_interface/flutter_secure_storage_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mobile_flutter/providers/auth_provider.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';

import 'fake_shared_preferences_async.dart';

class _PushApi extends ApiService {
  _PushApi(http.Client client) : super(pushHttpClient: client);

  @override
  Future<String?> getToken() async => 'session-token';

  @override
  Future<SessionValidationResult> validateSession() async =>
      SessionValidationResult.valid;

  @override
  Future<Map<String, dynamic>> getCurrentUser() async => {
    'id': 'support-1',
    'email': 'support@example.test',
    'nombre': 'Soporte',
    'apellido': 'Uno',
    'rol': 'SOPORTE_TECNICO',
  };

  @override
  Future<Map<String, dynamic>> getRealtimeConfig() async => {
    'mode': 'rest_only',
  };
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const originalOrigin = 'https://control-fallas.dev';
  final clients = <http.Client>[];
  final realtimeServices = <RealtimeService>[];
  String? oldOrigin;

  setUp(() async {
    oldOrigin = ApiService.publicOrigin;
    ApiService.publicOrigin = 'https://push.test';
    FlutterSecureStoragePlatform.instance = TestFlutterSecureStoragePlatform(
      {},
    );
    await ApiService().saveToken('session-token');
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
  });

  tearDown(() async {
    for (final service in realtimeServices) {
      await service.endSession();
    }
    realtimeServices.clear();
    for (final client in clients) {
      client.close();
    }
    clients.clear();
    ApiService.publicOrigin = oldOrigin ?? originalOrigin;
  });

  test('lease 404 clears stale versions and retries once with POST', () async {
    const storage = FlutterSecureStorage();
    await storage.write(key: 'pending_fcm_token', value: 'fcm-token');
    await storage.write(key: 'push_generation', value: '3');
    await storage.write(key: 'push_row_version', value: '7');
    final requests = <http.Request>[];
    final client = MockClient((request) async {
      requests.add(request);
      if (request.url.path.endsWith('/lease')) {
        return http.Response('', 404);
      }
      expect(request.method, 'POST');
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      expect(body['token'], 'fcm-token');
      expect(body['expectedGeneration'], isNull);
      expect(body['expectedRowVersion'], isNull);
      return http.Response(
        jsonEncode({
          'data': {'generation': 4, 'rowVersion': 8},
        }),
        201,
      );
    });
    clients.add(client);

    await ApiService(pushHttpClient: client).registerOrRenewPushDevice();

    expect(requests.map((request) => request.method), ['PUT', 'POST']);
    expect(await storage.read(key: 'push_generation'), '4');
    expect(await storage.read(key: 'push_row_version'), '8');
    expect(await storage.read(key: 'pending_fcm_token'), 'fcm-token');
  });

  test(
    'failed POST after a stale lease still throws and keeps the FCM token',
    () async {
      const storage = FlutterSecureStorage();
      await storage.write(key: 'pending_fcm_token', value: 'fcm-token');
      await storage.write(key: 'push_generation', value: '3');
      await storage.write(key: 'push_row_version', value: '7');
      var requests = 0;
      final client = MockClient((request) async {
        requests++;
        return http.Response(
          '',
          request.url.path.endsWith('/lease') ? 404 : 500,
        );
      });
      clients.add(client);

      await expectLater(
        ApiService(pushHttpClient: client).registerOrRenewPushDevice(),
        throwsA(isA<Exception>()),
      );

      expect(requests, 2);
      expect(await storage.read(key: 'push_generation'), isNull);
      expect(await storage.read(key: 'push_row_version'), isNull);
      expect(await storage.read(key: 'pending_fcm_token'), 'fcm-token');
    },
  );

  for (final statusCode in [401, 403]) {
    test('$statusCode does not clear the stored device version', () async {
      const storage = FlutterSecureStorage();
      await storage.write(key: 'pending_fcm_token', value: 'fcm-token');
      await storage.write(key: 'push_generation', value: '3');
      await storage.write(key: 'push_row_version', value: '7');
      var requests = 0;
      final client = MockClient((_) async {
        requests++;
        return http.Response('', statusCode);
      });
      clients.add(client);

      await expectLater(
        ApiService(pushHttpClient: client).registerOrRenewPushDevice(),
        throwsA(isA<Exception>()),
      );

      expect(requests, 1);
      expect(await storage.read(key: 'push_generation'), '3');
      expect(await storage.read(key: 'push_row_version'), '7');
    });
  }

  test('409 conflict snapshot is applied and the lease is retried', () async {
    const storage = FlutterSecureStorage();
    await storage.write(key: 'pending_fcm_token', value: 'fcm-token');
    await storage.write(key: 'push_generation', value: '3');
    await storage.write(key: 'push_row_version', value: '7');
    var requests = 0;
    final client = MockClient((request) async {
      requests++;
      expect(request.method, 'PUT');
      if (requests == 1) {
        return http.Response(
          jsonEncode({
            'error': {
              'details': {'generation': 4, 'rowVersion': 8},
            },
          }),
          409,
        );
      }
      return http.Response(
        jsonEncode({
          'data': {'generation': 4, 'rowVersion': 9},
        }),
        200,
      );
    });
    clients.add(client);

    final api = ApiService(pushHttpClient: client);
    await api.registerOrRenewPushDevice();

    expect(requests, 2);
    expect(await storage.read(key: 'push_generation'), '4');
    expect(await storage.read(key: 'push_row_version'), '9');
  });

  test('a failed push POST does not block checkAuth', () async {
    const storage = FlutterSecureStorage();
    await storage.write(key: 'pending_fcm_token', value: 'fcm-token');
    final client = MockClient((request) async {
      expect(request.method, 'POST');
      return http.Response('', 500);
    });
    clients.add(client);
    final api = _PushApi(client);
    final realtime = RealtimeService.forTesting(api: api);
    realtimeServices.add(realtime);
    final auth = AuthProvider(apiService: api, realtimeService: realtime);
    addTearDown(auth.dispose);

    expect(await auth.checkAuth(), isTrue);
    expect(auth.isAuthenticated, isTrue);
    expect(auth.hasConnectionError, isFalse);
  });
}
