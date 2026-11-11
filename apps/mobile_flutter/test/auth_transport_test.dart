import 'dart:async';
import 'dart:io';
import 'package:flutter_secure_storage/test/test_flutter_secure_storage_platform.dart';
import 'package:flutter_secure_storage_platform_interface/flutter_secure_storage_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:mobile_flutter/services/session_request_scope.dart';
import 'package:mobile_flutter/providers/auth_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'fake_shared_preferences_async.dart';

class TransportApi extends ApiService {
  @override
  Future<Map<String, dynamic>> getRealtimeConfig() async => {
    'mode': 'rest_only',
  };
  @override
  Future<void> registerOrRenewPushDevice({String? refreshedToken}) async {}
  @override
  Future<void> revokePushDevice() async {}
  @override
  Future<void> logoutRemote() async {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test(
    'pending confirmation releases timed-out HTTP before retry and endSession aborts the active transport',
    () async {
      HttpOverrides.global = null;
      SharedPreferences.setMockInitialValues({});
      SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
      FlutterSecureStoragePlatform.instance = TestFlutterSecureStoragePlatform(
        {},
      );
      final api = TransportApi();
      final origin = ApiService.publicOrigin;
      final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      ApiService.publicOrigin = 'http://127.0.0.1:${server.port}';
      await api.saveToken('S1');
      await api.saveUserInfo({'id': 'u1'});
      final peers = <Socket>{};
      final second = Completer<void>();
      var received = 0, maximumActive = 0;
      server.listen((request) async {
        // Detach the real TCP peer so an unread HTTP response cannot keep
        // HttpServer's handler counter "active" after the client sent FIN.
        final peer = await request.response.detachSocket(writeHeaders: false);
        peers.add(peer);
        peer.listen(
          (_) {},
          onDone: () {
            peers.remove(peer);
            peer.destroy();
          },
          onError: (_) {
            peers.remove(peer);
            peer.destroy();
          },
        );
        received++;
        if (peers.length > maximumActive) maximumActive = peers.length;
        if (received >= 2 && !second.isCompleted) second.complete();
      });
      final service = RealtimeService.forTesting(
        api: api,
        confirmationRetryInitialDelay: const Duration(milliseconds: 20),
        confirmationRetryMaxDelay: const Duration(milliseconds: 80),
      );
      await service.startSession();
      final signal = service.handleSessionSignal('LOGOUT');
      try {
        await second.future.timeout(const Duration(seconds: 20));
        expect(
          maximumActive,
          lessThanOrEqualTo(1),
          reason:
              'the timed-out TCP transport must be closed before another request starts',
        );
        await service.endSession();
        for (var i = 0; i < 30 && peers.isNotEmpty; i++) {
          await Future<void>.delayed(const Duration(milliseconds: 10));
        }
        expect(
          peers.length,
          0,
          reason:
              'endSession must abort the actual HTTP request, not just its Future',
        );
      } finally {
        await service.endSession();
        for (final peer in peers.toList()) {
          peer.destroy();
        }
        await signal;
        await server.close(force: true);
        ApiService.publicOrigin = origin;
      }
    },
    timeout: const Timeout(Duration(seconds: 25)),
  );
  group('auth HTTP transport ownership', () {
    late TransportApi api;
    late RealtimeService service;
    late HttpServer server;
    late String origin;
    late Completer<void> received;
    final peers = <Socket>{};
    var requests = 0, maximumActive = 0;
    setUp(() async {
      HttpOverrides.global = null;
      SharedPreferences.setMockInitialValues({});
      SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
      FlutterSecureStoragePlatform.instance = TestFlutterSecureStoragePlatform(
        {},
      );
      api = TransportApi();
      origin = ApiService.publicOrigin;
      server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      ApiService.publicOrigin = 'http://127.0.0.1:${server.port}';
      await api.saveToken('S1');
      await api.saveUserInfo({'id': 'u1'});
      received = Completer<void>();
      requests = 0;
      maximumActive = 0;
      server.listen((request) async {
        final peer = await request.response.detachSocket(writeHeaders: false);
        peers.add(peer);
        requests++;
        if (peers.length > maximumActive) maximumActive = peers.length;
        peer.listen(
          (_) {},
          onDone: () {
            peers.remove(peer);
            peer.destroy();
          },
          onError: (_) {
            peers.remove(peer);
            peer.destroy();
          },
        );
        if (!received.isCompleted) received.complete();
      });
      service = RealtimeService.forTesting(api: api);
    });
    tearDown(() async {
      await service.endSession();
      for (final peer in peers.toList()) {
        peer.destroy();
      }
      peers.clear();
      await server.close(force: true);
      ApiService.publicOrigin = origin;
    });
    Future<void> expectReleased() async {
      for (var i = 0; i < 50 && peers.isNotEmpty; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 10));
      }
      expect(peers, isEmpty);
    }

    test(
      'cold start timeout closes its real validation client and keeps credentials',
      () async {
        final auth = AuthProvider(
          apiService: api,
          realtimeService: service,
          sessionValidationTimeout: const Duration(milliseconds: 80),
        );
        try {
          expect(await auth.checkAuth(), isFalse);
          expect(auth.hasConnectionError, isTrue);
          expect(await api.getToken(), 'S1');
          await expectReleased();
        } finally {
          auth.dispose();
        }
      },
    );

    test(
      'renew single-flight deadline releases the actual HTTP request before another attempt',
      () async {
        for (var attempt = 0; attempt < 2; attempt++) {
          final scope = SessionRequestScope(
            timeout: const Duration(milliseconds: 80),
          );
          final first = ApiService.withSessionRequestScope(
            scope,
            api.renewSession,
          );
          final second = api.renewSession();
          expect(await Future.wait([first, second]), [
            SessionRenewResult.retryableFailure,
            SessionRenewResult.retryableFailure,
          ]);
          await scope.close();
          await expectReleased();
        }
        expect(requests, 2);
        expect(maximumActive, 1);
        expect(await api.getToken(), 'S1');
      },
    );

    for (final change in ['endSession', 'new session', 'token', 'server']) {
      test('$change aborts a real in-flight validation transport', () async {
        await service.startSession();
        final signal = service.handleSessionSignal('LOGOUT');
        await received.future;
        switch (change) {
          case 'endSession':
            await service.endSession();
          case 'new session':
            await service.startSession();
          case 'token':
            await api.saveToken('S3');
          case 'server':
            ApiService.publicOrigin = origin;
        }
        await signal;
        await expectReleased();
        expect(requests, 1);
      });
    }

    test(
      'logout during cold validation aborts HTTP and stale catch cannot restore OfflineScreen',
      () async {
        final auth = AuthProvider(apiService: api, realtimeService: service);
        try {
          final checking = auth.checkAuth();
          await received.future;
          await auth.logout();
          expect(await checking, isFalse);
          expect(auth.hasConnectionError, isFalse);
          expect(auth.isAuthenticated, isFalse);
          expect(await api.getToken(), isNull);
          await expectReleased();
        } finally {
          auth.dispose();
        }
      },
    );
  });
}
