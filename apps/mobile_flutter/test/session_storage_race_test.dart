import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_secure_storage/test/test_flutter_secure_storage_platform.dart';
import 'package:flutter_secure_storage_platform_interface/flutter_secure_storage_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/providers/auth_provider.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';

import 'fake_shared_preferences_async.dart';

class DelayedSessionStorage extends TestFlutterSecureStoragePlatform {
  DelayedSessionStorage() : super({});
  String delayedKey = 'auth_token';
  String delayedValue = 'S2';
  final started = Completer<void>();
  final release = Completer<void>();
  bool delayDelete = false;
  final deleteStarted = Completer<void>();
  final releaseDelete = Completer<void>();
  @override
  Future<void> write({
    required String key,
    required String value,
    required Map<String, String> options,
  }) async {
    if (key == delayedKey && value.contains(delayedValue)) {
      if (!started.isCompleted) started.complete();
      await release.future;
    }
    await super.write(key: key, value: value, options: options);
  }

  @override
  Future<void> delete({
    required String key,
    required Map<String, String> options,
  }) async {
    if (delayDelete && key == 'auth_token' && !deleteStarted.isCompleted) {
      deleteStarted.complete();
      await releaseDelete.future;
    }
    await super.delete(key: key, options: options);
  }

  Future<String?> raw(String key) => super.read(key: key, options: {});
}

class OfflineLogoutApi extends ApiService {
  @override
  Future<Map<String, dynamic>> getRealtimeConfig() async => {
    'mode': 'rest_only',
  };
  @override
  Future<void> registerOrRenewPushDevice({String? refreshedToken}) async {}
  @override
  Future<void> revokePushDevice() async {
    throw const SocketException('offline');
  }

  @override
  Future<void> logoutRemote() async {
    throw const SocketException('offline');
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late DelayedSessionStorage storage;
  late HttpServer server;
  late String oldOrigin;
  late Completer<void> releaseResponse;
  late Completer<void> received;
  setUp(() async {
    HttpOverrides.global = null;
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
    storage = DelayedSessionStorage();
    FlutterSecureStoragePlatform.instance = storage;
    await ApiService().saveToken('S1');
    await ApiService().saveUserInfo({'id': 'u1', 'nombre': 'Ana'});
    releaseResponse = Completer<void>();
    received = Completer<void>();
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    oldOrigin = ApiService.publicOrigin;
    ApiService.publicOrigin = 'http://127.0.0.1:${server.port}';
    server.listen((request) async {
      if (request.uri.path.endsWith('/session-state')) {
        request.response.write('{"data":{}}');
      } else {
        if (!received.isCompleted) received.complete();
        await releaseResponse.future;
        request.response.write(
          jsonEncode({
            'data': {
              'session': {
                'accessToken': 'S2',
                'sessionId': 'S2',
                'principalId': 'u1',
              },
              'user': {'nombre': 'Ana'},
              'role': 'SOPORTE_TECNICO',
            },
          }),
        );
      }
      await request.response.close();
    });
  });
  tearDown(() async {
    if (!releaseResponse.isCompleted) releaseResponse.complete();
    if (!storage.release.isCompleted) storage.release.complete();
    if (!storage.releaseDelete.isCompleted) storage.releaseDelete.complete();
    await server.close(force: true);
    ApiService.publicOrigin = oldOrigin;
  });

  Future<void> expectNoNativeSession(ApiService api) async {
    expect(await api.getToken(), isNull);
    expect(await api.getUserInfo(), isNull);
    // Check the native bytes too: a memory-only tombstone would hide the bug.
    expect(await storage.raw('auth_token'), isNull);
    expect(await storage.raw('user_info'), isNull);
  }

  test(
    'real provider logout times out a pending S2 write and late completion cannot resurrect session',
    () async {
      final api = OfflineLogoutApi();
      final realtime = RealtimeService.forTesting(api: api);
      final auth = AuthProvider(apiService: api, realtimeService: realtime);
      releaseResponse.complete();
      try {
        expect(await auth.checkAuth(), isTrue);
        final renewal = api.renewSession();
        await storage.started.future;
        // Uses the real provider and its 16 second wait, not a fake logout.
        await auth.logout();
        expect(auth.isAuthenticated, isFalse);
        expect(await api.getToken(), isNull);
        storage.release.complete();
        await renewal;
        expect(auth.isAuthenticated, isFalse);
        await expectNoNativeSession(api);
      } finally {
        if (!storage.release.isCompleted) storage.release.complete();
        auth.dispose();
        await realtime.endSession();
      }
    },
    timeout: const Timeout(Duration(seconds: 35)),
  );

  test(
    'logout during renewed user_info write clears both token and metadata after completion',
    () async {
      storage.delayedKey = 'user_info';
      final api = ApiService();
      releaseResponse.complete();
      final renewal = api.renewSession();
      await storage.started.future;
      await api.deleteToken();
      storage.release.complete();
      expect(await renewal, SessionRenewResult.retryableFailure);
      await expectNoNativeSession(api);
    },
  );

  test('a newer login wins over an older native S2 write', () async {
    final api = ApiService();
    releaseResponse.complete();
    final renewal = api.renewSession();
    await storage.started.future;
    final newLogin = api.saveToken('S3');
    storage.release.complete();
    await Future.wait([renewal, newLogin]);
    expect(await api.getToken(), 'S3');
    expect(await storage.raw('auth_token'), 'S3');
  });

  test(
    'direct saveToken cannot complete after a later delete and restore credentials',
    () async {
      final api = ApiService();
      final saving = api.saveToken('S2');
      await storage.started.future;
      await api.deleteToken();
      storage.release.complete();
      await saving;
      await expectNoNativeSession(api);
    },
  );

  test('direct saveUserInfo cannot restore metadata after delete', () async {
    storage.delayedKey = 'user_info';
    final api = ApiService();
    final saving = api.saveUserInfo({'id': 'S2'});
    await storage.started.future;
    await api.deleteToken();
    storage.release.complete();
    await saving;
    await expectNoNativeSession(api);
  });

  test('metadata updates are serialized so the latest call wins', () async {
    storage.delayedKey = 'user_info';
    final api = ApiService();
    final older = api.saveUserInfo({'id': 'S2'});
    await storage.started.future;
    final newer = api.saveUserInfo({'id': 'newer'});
    storage.release.complete();
    await Future.wait([older, newer]);
    expect(await api.getUserInfo(), {'id': 'newer'});
  });

  test('a late login response cannot cross a logout generation', () async {
    final api = ApiService();
    final login = api.login('test@example.test', 'unused');
    // Subscribe to the error before logout cancels the transport. Awaiting the
    // raw future only after the cleanup can surface an otherwise handled
    // cancellation as an unhandled asynchronous error in the test zone.
    final loginOutcome = login.then<Object?>(
      (value) => value,
      onError: (Object error) => error,
    );
    await received.future;
    await api.deleteToken();
    releaseResponse.complete();
    storage.release.complete();
    expect(await loginOutcome, isA<Exception>());
    await expectNoNativeSession(api);
  });

  test(
    'server change during native write invalidates the renewal commit',
    () async {
      final api = ApiService();
      releaseResponse.complete();
      final renewal = api.renewSession();
      await storage.started.future;
      ApiService.publicOrigin = oldOrigin;
      storage.release.complete();
      expect(await renewal, SessionRenewResult.retryableFailure);
      await expectNoNativeSession(api);
    },
  );
  test('a slow native delete cannot erase a newer login', () async {
    storage.delayDelete = true;
    final api = ApiService();
    final deletion = api.deleteToken();
    await storage.deleteStarted.future;
    final newLogin = api.saveToken('S3');
    expect(await api.getToken(), isNull);
    expect(await storage.raw('auth_token'), 'S1');
    storage.releaseDelete.complete();
    await Future.wait([deletion, newLogin]);
    expect(await api.getToken(), 'S3');
    expect(await storage.raw('auth_token'), 'S3');
  });
}
