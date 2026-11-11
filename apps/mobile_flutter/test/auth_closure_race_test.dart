import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter_secure_storage/test/test_flutter_secure_storage_platform.dart';
import 'package:flutter_secure_storage_platform_interface/flutter_secure_storage_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:mobile_flutter/providers/auth_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_platform_interface.dart';
import 'package:mobile_flutter/services/session_closure_notice.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'fake_shared_preferences_async.dart';

class ReviewStorage extends TestFlutterSecureStoragePlatform {
  ReviewStorage() : super({});
  bool hold = false,
      holdDelete = false,
      failInfo = false,
      failToken = false,
      failDelete = false;
  final started = Completer<void>(), release = Completer<void>();
  final deleteStarted = Completer<void>(), deleteRelease = Completer<void>();
  @override
  Future<void> write({
    required String key,
    required String value,
    required Map<String, String> options,
  }) async {
    if (hold && key == 'auth_token' && value == 'S2') {
      if (!started.isCompleted) started.complete();
      await release.future;
    }
    if (key == 'auth_token' && failToken) {
      failToken = false;
      throw StateError('test token write failed');
    }
    if (key == 'user_info' && failInfo) {
      failInfo = false;
      throw StateError('test metadata write failed');
    }
    await super.write(key: key, value: value, options: options);
  }

  @override
  Future<void> delete({
    required String key,
    required Map<String, String> options,
  }) async {
    if (holdDelete && key == 'auth_token' && !deleteStarted.isCompleted) {
      deleteStarted.complete();
      await deleteRelease.future;
    }
    if (key == 'auth_token' && failDelete) {
      failDelete = false;
      throw StateError('test delete failed');
    }
    await super.delete(key: key, options: options);
  }
}

class DelayedNoticeStore extends InMemorySharedPreferencesStore {
  DelayedNoticeStore() : super.empty();
  final started = Completer<void>(), release = Completer<void>();
  @override
  Future<bool> setValue(String valueType, String key, Object value) async {
    if (key.endsWith('automatic_session_closure_reason') &&
        !started.isCompleted) {
      started.complete();
      await release.future;
    }
    return super.setValue(valueType, key, value);
  }
}

class ReviewLocalApi extends ApiService {
  @override
  Future<Map<String, dynamic>> getRealtimeConfig() async => {
    'mode': 'rest_only',
  };
  @override
  Future<void> registerOrRenewPushDevice({String? refreshedToken}) async {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late ReviewStorage storage;
  late HttpServer server;
  late String original;
  late ReviewLocalApi api;
  var revokeOld = false;
  late Completer<void> loginReceived;
  setUp(() async {
    HttpOverrides.global = null;
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
    storage = ReviewStorage();
    FlutterSecureStoragePlatform.instance = storage;
    api = ReviewLocalApi();
    original = ApiService.publicOrigin;
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    ApiService.publicOrigin = 'http://127.0.0.1:${server.port}';
    await api.saveToken('S1');
    await api.saveUserInfo({
      'id': 'u1',
      'nombre': 'Original',
      'email': 'old@example.test',
      'rol': 'SOPORTE_TECNICO',
      'sessionId': 'S1',
    });
    revokeOld = false;
    loginReceived = Completer<void>();
    server.listen((r) async {
      Object payload = {'data': {}, 'meta': {}};
      if (r.uri.path.endsWith('/custom-login')) {
        if (!loginReceived.isCompleted) loginReceived.complete();
        payload = {
          'data': {
            'session': {
              'accessToken': 'S3',
              'sessionId': 'S3',
              'principalId': 'u3',
              'authEpoch': 0,
              'expiresAt': '2030-01-01T00:00:00Z',
            },
            'user': {'nombre': 'New', 'email': 'new@example.test'},
            'role': 'SOPORTE_TECNICO',
          },
        };
      } else if (revokeOld) {
        r.response.statusCode = 401;
        payload = {
          'error': {'code': 'PASSWORD_CHANGED'},
        };
      } else if (r.uri.path.endsWith('/renew')) {
        payload = {
          'data': {
            'session': {
              'accessToken': 'S2',
              'sessionId': 'S2',
              'principalId': 'u1',
              'authEpoch': 0,
              'expiresAt': '2030-01-01T00:00:00Z',
            },
          },
        };
      }
      r.response.headers.contentType = ContentType.json;
      r.response.write(jsonEncode(payload));
      await r.response.close();
    });
  });
  tearDown(() async {
    if (!storage.release.isCompleted) storage.release.complete();
    await api.waitForSessionRenewal();
    await server.close(force: true);
    await api.deleteToken();
    ApiService.publicOrigin = original;
  });
  test(
    'review already-confirmed old closure must not delete a new login while cache clear is pending',
    () async {
      final service = RealtimeService.forTesting(api: api),
          clearStarted = Completer<void>(),
          clearRelease = Completer<void>();
      final auth = AuthProvider(apiService: api, realtimeService: service);
      expect(await auth.checkAuth(), isTrue);
      revokeOld = true;
      service.registerCacheClearer('hold', (isCurrent) async {
        if (!clearStarted.isCompleted) clearStarted.complete();
        await clearRelease.future;
      });
      final closing = service.handleSessionSignal('PASSWORD_CHANGED');
      await clearStarted.future;
      try {
        revokeOld = false;
        expect(await auth.login('new@example.test', 'unused'), isTrue);
        expect(await api.getToken(), 'S3');
        clearRelease.complete();
        await closing;
        expect(
          await api.getToken(),
          'S3',
          reason: 'closure belonging to S1 cannot delete the new account token',
        );
        expect(auth.isAuthenticated, isTrue);
      } finally {
        if (!clearRelease.isCompleted) clearRelease.complete();
        await closing;
        service.unregisterCacheClearer('hold');
        auth.dispose();
        await service.endSession();
      }
    },
  );
  test(
    'an old closure waiting on notice persistence cannot publish over a new login',
    () async {
      final notices = DelayedNoticeStore();
      SharedPreferencesStorePlatform.instance = notices;
      final service = RealtimeService.forTesting(api: api);
      final auth = AuthProvider(apiService: api, realtimeService: service);
      Future<bool>? login;
      Future<void>? closing;
      try {
        expect(await auth.checkAuth(), isTrue);
        revokeOld = true;
        closing = service.handleSessionSignal('PASSWORD_CHANGED');
        await notices.started.future;
        revokeOld = false;
        login = auth.login('new@example.test', 'unused');
        // The new login may wait for the serialized notice clear, but its
        // native account pair must already have superseded the old receipt.
        for (var i = 0; i < 100 && await api.getToken() != 'S3'; i++) {
          await Future<void>.delayed(const Duration(milliseconds: 5));
        }
        expect(await api.getToken(), 'S3');
        notices.release.complete();
        expect(await login, isTrue);
        await closing;
        expect(auth.isAuthenticated, isTrue);
        expect(auth.user?.id, 'u3');
        expect(auth.closureNotice, isNull);
        expect(await SessionClosureNotice.load(), isNull);
        expect(
          (await notices.getAll()).keys.any(
            (key) => key.contains('automatic_session_closure'),
          ),
          isFalse,
        );
      } finally {
        if (!notices.release.isCompleted) notices.release.complete();
        await closing;
        await login;
        auth.dispose();
        await service.endSession();
      }
    },
  );
  test(
    'a closure waiting on native deletion cannot publish over a queued new login',
    () async {
      final service = RealtimeService.forTesting(api: api);
      final auth = AuthProvider(apiService: api, realtimeService: service);
      Future<void>? closing;
      Future<bool>? login;
      try {
        expect(await auth.checkAuth(), isTrue);
        revokeOld = true;
        storage.holdDelete = true;
        closing = service.handleSessionSignal('PASSWORD_CHANGED');
        await storage.deleteStarted.future;
        revokeOld = false;
        login = auth.login('new@example.test', 'unused');
        await loginReceived.future;
        storage.deleteRelease.complete();
        expect(await login, isTrue);
        await closing;
        expect(await api.getToken(), 'S3');
        expect(auth.user?.id, 'u3');
        expect(auth.closureNotice, isNull);
        expect(await SessionClosureNotice.load(), isNull);
      } finally {
        if (!storage.deleteRelease.isCompleted) {
          storage.deleteRelease.complete();
        }
        await closing;
        await login;
        auth.dispose();
        await service.endSession();
      }
    },
  );
  test(
    'manual logout finalizer cannot erase a new login during cache cleanup',
    () async {
      final service = RealtimeService.forTesting(api: api);
      final auth = AuthProvider(apiService: api, realtimeService: service);
      final clearStarted = Completer<void>(), clearRelease = Completer<void>();
      Future<void>? loggingOut;
      try {
        expect(await auth.checkAuth(), isTrue);
        service.registerCacheClearer('hold', (isCurrent) async {
          if (!clearStarted.isCompleted) clearStarted.complete();
          await clearRelease.future;
        });
        loggingOut = auth.logout();
        await clearStarted.future;
        expect(await auth.login('new@example.test', 'unused'), isTrue);
        clearRelease.complete();
        await loggingOut;
        expect(await api.getToken(), 'S3');
        expect(auth.isAuthenticated, isTrue);
        expect(auth.user?.id, 'u3');
        expect(auth.closureNotice, isNull);
      } finally {
        if (!clearRelease.isCompleted) clearRelease.complete();
        await loggingOut;
        service.unregisterCacheClearer('hold');
        auth.dispose();
        await service.endSession();
      }
    },
  );
}
