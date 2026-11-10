import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'fake_shared_preferences_async.dart';

class SignalApi extends ApiService {
  SessionValidationResult validation = SessionValidationResult.valid;
  SessionRenewResult renewal = SessionRenewResult.revoked;
  bool offline = false;
  int validations = 0, renewals = 0;
  @override
  Future<Map<String, dynamic>> getRealtimeConfig() async => {
    'mode': 'rest_only',
  };
  @override
  Future<void> registerOrRenewPushDevice({String? refreshedToken}) async {}
  @override
  Future<SessionValidationResult> validateSession() async {
    validations++;
    if (offline) throw const SocketException('offline');
    return validation;
  }

  @override
  Future<SessionRenewResult> renewSession() async {
    renewals++;
    return renewal;
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late SignalApi api;
  late RealtimeService service;
  var closures = <String?>[];
  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
    api = SignalApi();
    service = RealtimeService.forTesting(api: api);
    closures = [];
    service.setSessionRevokedHandler((reason) async {
      closures.add(reason);
    });
    await service.startSession();
  });
  tearDown(() async {
    await service.endSession();
  });

  test('RENEW is ignored even if API would reject S1', () async {
    api.validation = SessionValidationResult.invalid;
    await service.handleSessionSignal('RENEW');
    expect(closures, isEmpty);
    expect(api.validations, 0);
    expect(api.renewals, 0);
  });
  for (final reason in [
    'LOGOUT',
    'PASSWORD_CHANGED',
    'PRINCIPAL_INACTIVE',
    'TENANT_SUSPENDED',
    'AUTH_REQUIRED',
    'AUTH_REVOKED',
  ]) {
    test('$reason with API 200 is stale and does not close', () async {
      await service.handleSessionSignal(reason);
      expect(closures, isEmpty);
      expect(api.validations, 1);
      expect(api.renewals, 0);
    });
    test('$reason with API 401/403 and rejected renewal closes', () async {
      api.validation = SessionValidationResult.invalid;
      await service.handleSessionSignal(reason);
      expect(closures, [reason]);
      expect(api.renewals, 1);
    });
  }
  test('API unavailable keeps authenticated polling session', () async {
    api.offline = true;
    await service.handleSessionSignal('LOGOUT');
    expect(closures, isEmpty);
    api.offline = false;
    api.validation = SessionValidationResult.invalid;
    await service.handleSessionSignal('LOGOUT');
    expect(closures, [
      'LOGOUT',
    ], reason: 'transient failure must leave later confirmation enabled');
  });
  test('API 5xx or unavailable renewal never closes', () async {
    api.validation = SessionValidationResult.retryableFailure;
    await service.handleSessionSignal('AUTH_REQUIRED');
    expect(closures, isEmpty);
    api.validation = SessionValidationResult.invalid;
    api.renewal = SessionRenewResult.retryableFailure;
    await service.handleSessionSignal('LOGOUT');
    expect(closures, isEmpty);
  });
  test('grace renewal recovers an expired token without closing', () async {
    api.validation = SessionValidationResult.invalid;
    api.renewal = SessionRenewResult.renewed;
    await service.handleSessionSignal('AUTH_EXPIRED');
    expect(closures, isEmpty);
    expect(api.renewals, 1);
  });
  test('simultaneous socket signals confirm and renew once', () async {
    api.validation = SessionValidationResult.invalid;
    await Future.wait([
      service.handleSessionSignal('LOGOUT'),
      service.handleSessionSignal('AUTH_REVOKED'),
    ]);
    expect(api.validations, 1);
    expect(api.renewals, 1);
    expect(closures.length, 1);
  });
  test('a failing cache clearer cannot prevent confirmed revocation', () async {
    api.validation = SessionValidationResult.invalid;
    service.registerCacheClearer('broken', () async {
      throw StateError('cache unavailable');
    });
    try {
      await service.handleSessionSignal('PASSWORD_CHANGED');
      expect(closures, ['PASSWORD_CHANGED']);
    } finally {
      service.unregisterCacheClearer('broken');
    }
  });
}
