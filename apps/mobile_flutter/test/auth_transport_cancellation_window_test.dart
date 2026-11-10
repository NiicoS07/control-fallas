import 'dart:async';
import 'dart:io';
import 'package:flutter_secure_storage/test/test_flutter_secure_storage_platform.dart';
import 'package:flutter_secure_storage_platform_interface/flutter_secure_storage_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:mobile_flutter/services/session_request_scope.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'fake_shared_preferences_async.dart';

class WindowApi extends ApiService {
  @override
  Future<Map<String, dynamic>> getRealtimeConfig() async => {
    'mode': 'rest_only',
  };
  @override
  Future<void> registerOrRenewPushDevice({String? refreshedToken}) async {}
  @override
  Future<void> revokePushDevice() async {}
}

/// Cancels every session request the instant the transport's HttpClient is
/// created -- before `Socket.startConnect` has resolved, so before the
/// connection exists to be closed.
class CancelBeforeTheSocketExists extends HttpOverrides {
  Future<void>? cancellation;

  @override
  HttpClient createHttpClient(SecurityContext? context) {
    final client = super.createHttpClient(context);
    scheduleMicrotask(() {
      cancellation = ApiService.cancelSessionRequests();
    });
    return client;
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  group('session transport cancelled before its socket exists', () {
    late WindowApi api;
    late RealtimeService service;
    late HttpServer server;
    late String origin;
    final peers = <Socket>{};
    var requests = 0, maximumActive = 0;

    Future<void> spinUntil(bool Function() done, {int maxMs = 3000}) async {
      for (var i = 0; i < maxMs / 5 && !done(); i++) {
        await Future<void>.delayed(const Duration(milliseconds: 5));
      }
    }

    setUp(() async {
      HttpOverrides.global = null;
      SharedPreferences.setMockInitialValues({});
      SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
      FlutterSecureStoragePlatform.instance = TestFlutterSecureStoragePlatform(
        {},
      );
      api = WindowApi();
      origin = ApiService.publicOrigin;
      requests = 0;
      maximumActive = 0;
      server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      ApiService.publicOrigin = 'http://127.0.0.1:${server.port}';
      await api.saveToken('S1');
      await api.saveUserInfo({'id': 'u1'});
      // Detach and hold every peer: the server never answers, so only the
      // client side can end these requests.
      server.listen((request) async {
        final peer = await request.response.detachSocket(writeHeaders: false);
        peers.add(peer);
        requests++;
        if (peers.length > maximumActive) maximumActive = peers.length;
        void closed() {
          peers.remove(peer);
          peer.destroy();
        }

        peer.listen((_) {}, onDone: closed, onError: (_) => closed());
      });
      service = RealtimeService.forTesting(api: api);
    });

    tearDown(() async {
      for (final peer in peers.toList()) {
        peer.destroy();
      }
      peers.clear();
      await server.close(force: true);
      await api.deleteToken();
      ApiService.publicOrigin = origin;
    });

    test(
      'close() right after send() releases the scope and destroys the late connection',
      () async {
        final scope = SessionRequestScope(
          timeout: const Duration(milliseconds: 100),
        );
        final response = scope
            .send(
              'GET',
              Uri.parse('${ApiService.publicOrigin}/api/auth/session-state'),
              headers: const {},
            )
            .then((_) {}, onError: (_) {});
        var released = false;
        final closing = scope.close().then((_) => released = true);
        try {
          await closing.timeout(
            const Duration(seconds: 2),
            onTimeout: () => fail(
              'close() must settle even when the cancellation precedes the '
              'socket: logout and endSession wait for it',
            ),
          );
          expect(released, isTrue);
          await spinUntil(() => peers.isEmpty);
          expect(
            peers,
            isEmpty,
            reason: 'a connection born after the abort must be destroyed too',
          );
        } finally {
          for (final peer in peers.toList()) {
            peer.destroy();
          }
          await response.timeout(const Duration(seconds: 2));
        }
      },
      timeout: const Timeout(Duration(seconds: 15)),
    );

    test(
      'endSession() is not blocked by a request cancelled in that window',
      () async {
        final timing = CancelBeforeTheSocketExists();
        final validation = HttpOverrides.runWithHttpOverrides(
          api.validateSession,
          timing,
        ).then((_) {}, onError: (_) {});
        await Future<void>.delayed(const Duration(milliseconds: 100));
        try {
          await service.endSession().timeout(
            const Duration(seconds: 3),
            onTimeout: () =>
                fail('endSession must never hang on a cancelled transport'),
          );
          await spinUntil(() => peers.isEmpty);
          expect(peers, isEmpty);
          expect(
            requests,
            lessThanOrEqualTo(1),
            reason: 'the aborted attempt must not be retried',
          );
        } finally {
          for (final peer in peers.toList()) {
            peer.destroy();
          }
          await validation.timeout(const Duration(seconds: 2));
          await timing.cancellation?.timeout(const Duration(seconds: 2));
        }
      },
      timeout: const Timeout(Duration(seconds: 15)),
    );

    test(
      'a request cancelled in that window never shares its transport with the retry',
      () async {
        await service.startSession();
        final pending = service.handleSessionSignal('LOGOUT');
        await spinUntil(() => requests >= 1);
        await ApiService.cancelSessionRequests().timeout(
          const Duration(seconds: 2),
        );
        await service.endSession().timeout(const Duration(seconds: 3));
        await pending.timeout(const Duration(seconds: 5));
        await spinUntil(() => peers.isEmpty);
        expect(
          maximumActive,
          lessThanOrEqualTo(1),
          reason: 'two attempts must never hold a socket at the same time',
        );
        expect(peers, isEmpty);
      },
      timeout: const Timeout(Duration(seconds: 25)),
    );
  });
}
