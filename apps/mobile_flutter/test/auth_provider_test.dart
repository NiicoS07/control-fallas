import 'dart:async';
import 'dart:io';

import 'package:flutter_secure_storage/test/test_flutter_secure_storage_platform.dart';
import 'package:flutter_secure_storage_platform_interface/flutter_secure_storage_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/providers/auth_provider.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:mobile_flutter/services/session_closure_notice.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';

import 'fake_shared_preferences_async.dart';

const _fixedUser = {
  'id': '1',
  'email': 'ana@control-fallas.dev',
  'nombre': 'Ana',
  'apellido': 'Lopez',
  'rol': 'TECNICO',
};

/// ApiService simulado: ningún método real toca red ni secure storage --
/// cada uno se sobreescribe para que las pruebas controlen exactamente qué
/// le contesta "el servidor" a `AuthProvider.checkAuth()`.
class FakeApiService extends ApiService {
  String? token = 'fake-token';
  String? rejectionCode;
  @override
  String? get lastSessionRejectionCode => rejectionCode;
  bool deleteTokenCalled = false;
  int renewCalls = 0;
  int logoutCalls = 0;
  @override
  Future<void> revokePushDevice() async {
    throw const SocketException('offline');
  }

  @override
  Future<void> logoutRemote() async {
    logoutCalls++;
    throw const SocketException('offline');
  }

  SessionRenewResult renewResult = SessionRenewResult.revoked;
  @override
  Future<SessionRenewResult> renewSession() async {
    renewCalls++;
    if (renewResult == SessionRenewResult.renewed) token = 'new-token';
    return renewResult;
  }

  @override
  Future<Map<String, dynamic>> getRealtimeConfig() async => {
    'mode': 'rest_only',
  };
  @override
  Future<void> registerOrRenewPushDevice({String? refreshedToken}) async {}
  Future<SessionValidationResult> Function() validateSessionImpl = () async =>
      SessionValidationResult.valid;

  @override
  Future<Map<String, dynamic>> login(String email, String password) async => {};

  @override
  Future<String?> getToken() async => token;

  @override
  Future<void> deleteToken() async {
    deleteTokenCalled = true;
    token = null;
  }

  @override
  Future<Map<String, dynamic>> getCurrentUser() async =>
      Map<String, dynamic>.from(_fixedUser);

  @override
  Future<Map<String, dynamic>?> getUserInfo() async =>
      Map<String, dynamic>.from(_fixedUser);

  @override
  Future<SessionValidationResult> validateSession() => validateSessionImpl();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    // RealtimeService es un singleton real: AuthProvider.checkAuth() lo usa
    // para endSession()/startSession() además del ApiService simulado, así
    // que sus propias dependencias (secure storage, SharedPreferences) se
    // simulan igual que en realtime_service_test.dart.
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

  final services = <RealtimeService>[];
  tearDown(() async {
    for (final service in services) {
      await service.endSession();
    }
    services.clear();
  });

  AuthProvider buildProvider(
    FakeApiService api, {
    Duration sessionValidationTimeout = const Duration(seconds: 15),
  }) {
    final service = RealtimeService.forTesting(api: api);
    services.add(service);
    return AuthProvider(
      apiService: api,
      realtimeService: service,
      sessionValidationTimeout: sessionValidationTimeout,
    );
  }

  test('sin token guardado: no autenticado y sin error de conexión', () async {
    final api = FakeApiService()..token = null;
    final auth = buildProvider(api);

    final result = await auth.checkAuth();

    expect(result, isFalse);
    expect(auth.isAuthenticated, isFalse);
    expect(auth.hasConnectionError, isFalse);
    expect(auth.sessionChecked, isTrue);
    expect(api.deleteTokenCalled, isFalse);
  });

  test(
    '401 (sesión revocada): borra el token y no hay error de conexión',
    () async {
      final api = FakeApiService()
        ..validateSessionImpl = () async => SessionValidationResult.invalid;
      final auth = buildProvider(api);

      final result = await auth.checkAuth();

      expect(result, isFalse);
      expect(auth.isAuthenticated, isFalse);
      expect(auth.hasConnectionError, isFalse);
      expect(api.deleteTokenCalled, isTrue);
      expect(api.token, isNull);
    },
  );

  test(
    '403 (sesión revocada): borra el token y no hay error de conexión',
    () async {
      final api = FakeApiService()
        ..validateSessionImpl = () async => SessionValidationResult.invalid;
      final auth = buildProvider(api);

      final result = await auth.checkAuth();

      expect(result, isFalse);
      expect(auth.isAuthenticated, isFalse);
      expect(auth.hasConnectionError, isFalse);
      expect(api.deleteTokenCalled, isTrue);
    },
  );

  for (final code in [500, 502, 503]) {
    test(
      '$code (fallo transitorio del servidor): conserva el token y marca error de conexión',
      () async {
        final api = FakeApiService()
          ..validateSessionImpl = () async =>
              SessionValidationResult.retryableFailure;
        final auth = buildProvider(api);

        final result = await auth.checkAuth();

        expect(result, isFalse);
        expect(auth.isAuthenticated, isFalse);
        expect(auth.hasConnectionError, isTrue);
        expect(api.deleteTokenCalled, isFalse);
        expect(api.token, isNotNull);
      },
    );
  }

  test(
    'SocketException (sin red): conserva el token y marca error de conexión',
    () async {
      final api = FakeApiService()
        ..validateSessionImpl = () async =>
            throw const SocketException('No route to host');
      final auth = buildProvider(api);

      final result = await auth.checkAuth();

      expect(result, isFalse);
      expect(auth.isAuthenticated, isFalse);
      expect(auth.hasConnectionError, isTrue);
      expect(api.deleteTokenCalled, isFalse);
      expect(api.token, isNotNull);
    },
  );

  test(
    'timeout del servidor: conserva el token y marca error de conexión',
    () async {
      final api = FakeApiService()
        ..validateSessionImpl = () =>
            Completer<SessionValidationResult>().future;
      final auth = buildProvider(
        api,
        sessionValidationTimeout: const Duration(milliseconds: 50),
      );

      final result = await auth.checkAuth();

      expect(result, isFalse);
      expect(auth.isAuthenticated, isFalse);
      expect(auth.hasConnectionError, isTrue);
      expect(api.deleteTokenCalled, isFalse);
      expect(api.token, isNotNull);
    },
  );

  test('Reintentar recupera la sesión sin pedir credenciales', () async {
    final api = FakeApiService()
      ..validateSessionImpl = () async =>
          SessionValidationResult.retryableFailure;
    final auth = buildProvider(api);

    final firstAttempt = await auth.checkAuth();
    expect(firstAttempt, isFalse);
    expect(auth.hasConnectionError, isTrue);
    expect(auth.isAuthenticated, isFalse);
    expect(api.deleteTokenCalled, isFalse);
    expect(api.token, 'fake-token');

    // El servidor vuelve a responder: "Reintentar" solo vuelve a llamar
    // checkAuth(), el token guardado nunca se pidió de nuevo al usuario.
    api.validateSessionImpl = () async => SessionValidationResult.valid;
    final retryAttempt = await auth.checkAuth();

    expect(retryAttempt, isTrue);
    expect(auth.isAuthenticated, isTrue);
    expect(auth.hasConnectionError, isFalse);
    expect(auth.user?.email, _fixedUser['email']);
    expect(api.deleteTokenCalled, isFalse);
  });
  test(
    'cold start expired within grace renews once before connecting or loading user',
    () async {
      final api = FakeApiService()
        ..validateSessionImpl = (() async => SessionValidationResult.invalid)
        ..renewResult = SessionRenewResult.renewed;
      final auth = buildProvider(api);
      expect(await auth.checkAuth(), isTrue);
      expect(api.renewCalls, 1);
      expect(api.token, 'new-token');
      expect(auth.isAuthenticated, isTrue);
      expect(api.deleteTokenCalled, isFalse);
    },
  );

  test(
    'cold start expired with unavailable renew keeps token and OfflineScreen state',
    () async {
      final api = FakeApiService()
        ..validateSessionImpl = (() async => SessionValidationResult.invalid)
        ..renewResult = SessionRenewResult.retryableFailure;
      final auth = buildProvider(api);
      expect(await auth.checkAuth(), isFalse);
      expect(api.renewCalls, 1);
      expect(api.token, 'fake-token');
      expect(auth.hasConnectionError, isTrue);
      expect(api.deleteTokenCalled, isFalse);
    },
  );

  test(
    'automatic closure persists safe reason and successful login clears it',
    () async {
      final api = FakeApiService()
        ..validateSessionImpl = () async => SessionValidationResult.invalid;
      api.rejectionCode = 'TENANT_SUSPENDED';
      final auth = buildProvider(api);
      expect(await auth.checkAuth(), isFalse);
      expect(auth.error, 'Institución no disponible');
      expect(
        (await SessionClosureNotice.load())?.reason,
        'Institución no disponible',
      );
      expect(await auth.login('ana@example.test', 'unused'), isTrue);
      expect(auth.closureNotice, isNull);
      expect(await SessionClosureNotice.load(), isNull);
    },
  );
  test(
    'manual logout clears token even offline and attempts remote logout when push fails',
    () async {
      final api = FakeApiService();
      final auth = buildProvider(api);
      expect(await auth.checkAuth(), isTrue);
      await auth.logout();
      expect(api.logoutCalls, 1);
      expect(api.token, isNull);
      expect(auth.isAuthenticated, isFalse);
      expect(auth.hasConnectionError, isFalse);
      expect(auth.closureNotice, isNull);
    },
  );
  test(
    'recheck with credentials already cleared cannot keep the previous account authenticated',
    () async {
      final api = FakeApiService();
      final auth = buildProvider(api);
      expect(await auth.checkAuth(), isTrue);
      api.token = null;
      expect(await auth.checkAuth(), isFalse);
      expect(auth.isAuthenticated, isFalse);
      expect(auth.hasConnectionError, isFalse);
    },
  );
}
