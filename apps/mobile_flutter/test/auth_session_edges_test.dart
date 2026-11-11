import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter_secure_storage/test/test_flutter_secure_storage_platform.dart';
import 'package:flutter_secure_storage_platform_interface/flutter_secure_storage_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter/widgets.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:mobile_flutter/providers/auth_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'fake_shared_preferences_async.dart';
import 'package:mobile_flutter/services/session_closure_notice.dart';

class ReviewStorage extends TestFlutterSecureStoragePlatform {
  ReviewStorage() : super({});
  bool hold = false,
      holdInfo = false,
      failInfo = false,
      failToken = false,
      failDelete = false;
  final started = Completer<void>(), release = Completer<void>();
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
    if (holdInfo && key == 'user_info') {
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
    if (key == 'auth_token' && failDelete) {
      failDelete = false;
      throw StateError('test delete failed');
    }
    await super.delete(key: key, options: options);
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
  test('review failed storage operation does not poison later queue', () async {
    storage.failToken = true;
    await expectLater(api.saveToken('S2'), throwsStateError);
    await api.saveToken('S3');
    await api.saveUserInfo({'id': 'u3'});
    expect(await api.getToken(), 'S3');
    expect(await api.getUserInfo(), {'id': 'u3'});
  });
  test('review failed eager delete recovers before next login', () async {
    storage.failDelete = true;
    await expectLater(api.deleteToken(), throwsStateError);
    expect(await api.getToken(), isNull);
    await api.login('new@example.test', 'unused');
    expect(await api.getToken(), 'S3');
    expect((await api.getUserInfo())?['id'], 'u3');
  });
  test(
    'review retained renew delete then actual login leaves only new account bytes',
    () async {
      storage.hold = true;
      final renew = api.renewSession();
      await storage.started.future;
      await api.deleteToken();
      final login = api.login('new@example.test', 'unused');
      await loginReceived.future;
      final state = await Future.any([
        login.then((_) => 'finished'),
        Future<String>.delayed(
          const Duration(milliseconds: 80),
          () => 'queued',
        ),
      ]);
      expect(state, 'queued');
      expect(await api.getToken(), isNull);
      storage.release.complete();
      await Future.wait([renew, login]);
      expect(await api.getToken(), 'S3');
      expect((await api.getUserInfo())?['id'], 'u3');
      expect(storage.data['auth_token'], 'S3');
    },
  );
  test(
    'review retained renew login enqueued then delete cancels both old and new writes',
    () async {
      storage.hold = true;
      final renew = api.renewSession();
      await storage.started.future;
      final login = api.login('new@example.test', 'unused');
      final loginOutcome = login.then((_) => true, onError: (_) => false);
      await loginReceived.future;
      await Future<void>.delayed(const Duration(milliseconds: 30));
      await api.deleteToken();
      storage.release.complete();
      await renew;
      expect(await loginOutcome, isFalse);
      expect(await api.getToken(), isNull);
      expect(await api.getUserInfo(), isNull);
      expect(storage.data, isEmpty);
    },
  );
  test(
    'review commit metadata write failure must not expose new token with old account identity',
    () async {
      storage.failInfo = true;
      await expectLater(
        api.login('new@example.test', 'unused'),
        throwsException,
      );
      final token = await api.getToken(), info = await api.getUserInfo();
      expect(
        token == 'S3' && info?['id'] == 'u1',
        isFalse,
        reason:
            'failed joint commit cannot expose account u3 token beside account u1 metadata',
      );
    },
  );
  test(
    'a failed joint login commit clears the previous account from AuthProvider too',
    () async {
      final service = RealtimeService.forTesting(api: api);
      final auth = AuthProvider(apiService: api, realtimeService: service);
      try {
        expect(await auth.checkAuth(), isTrue);
        storage.failInfo = true;
        expect(await auth.login('new@example.test', 'unused'), isFalse);
        expect(await api.getToken(), isNull);
        expect(await api.getUserInfo(), isNull);
        expect(storage.data, isEmpty);
        expect(auth.isAuthenticated, isFalse);
        expect(auth.sessionChecked, isTrue);
        expect(await SessionClosureNotice.load(), isNull);
      } finally {
        auth.dispose();
        await service.endSession();
      }
    },
  );
  test(
    'failed older commit cleanup cannot invalidate a newer queued account pair',
    () async {
      storage.holdInfo = true;
      storage.failInfo = true;
      final oldLogin = api.login('new@example.test', 'unused');
      final oldResult = oldLogin.then((_) => true, onError: (_) => false);
      await storage.started.future;
      storage.holdInfo = false;
      final newToken = api.saveToken('S4');
      final newInfo = api.saveUserInfo({'id': 'u4'});
      storage.release.complete();
      expect(await oldResult, isFalse);
      await Future.wait([newToken, newInfo]);
      expect(await api.getToken(), 'S4');
      expect(await api.getUserInfo(), {'id': 'u4'});
      expect(storage.data['auth_token'], 'S4');
      expect(jsonDecode(storage.data['user_info']!), {'id': 'u4'});
    },
  );
  test(
    'failed renewal metadata commit closes the local account coherently',
    () async {
      final service = RealtimeService.forTesting(api: api);
      final auth = AuthProvider(apiService: api, realtimeService: service);
      try {
        expect(await auth.checkAuth(), isTrue);
        storage.failInfo = true;
        service.didChangeAppLifecycleState(AppLifecycleState.resumed);
        for (var i = 0; i < 100 && auth.isAuthenticated; i++) {
          await Future<void>.delayed(const Duration(milliseconds: 5));
        }
        expect(auth.isAuthenticated, isFalse);
        expect(auth.sessionChecked, isTrue);
        expect(await api.getToken(), isNull);
        expect(await api.getUserInfo(), isNull);
        expect(storage.data, isEmpty);
        expect(auth.closureNotice?.reason, 'No se pudo guardar la sesión');
      } finally {
        auth.dispose();
        await service.endSession();
      }
    },
  );
  test(
    'a failed old renewal cannot report revocation for a newer queued account',
    () async {
      storage.holdInfo = true;
      storage.failInfo = true;
      final renewing = api.renewSession();
      await storage.started.future;
      storage.holdInfo = false;
      final newToken = api.saveToken('S4');
      final newInfo = api.saveUserInfo({'id': 'u4'});
      storage.release.complete();
      expect(await renewing, SessionRenewResult.retryableFailure);
      await Future.wait([newToken, newInfo]);
      expect(await api.getToken(), 'S4');
      expect(await api.getUserInfo(), {'id': 'u4'});
      expect(api.lastSessionRejectionIdentity, isNull);
    },
  );
}
