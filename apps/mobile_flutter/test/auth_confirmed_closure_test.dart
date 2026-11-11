import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter_secure_storage/test/test_flutter_secure_storage_platform.dart';
import 'package:flutter_secure_storage_platform_interface/flutter_secure_storage_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/models/laboratorio_model.dart';
import 'package:mobile_flutter/providers/auth_provider.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/espacio_plano_service.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:mobile_flutter/services/session_closure_notice.dart';
import 'package:mobile_flutter/tickets/plano_equipos.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'fake_shared_preferences_async.dart';

PlanoEspacio _plano(int equipoId) => PlanoEspacio.desdeLayout(
  Laboratorio.fromJson({
    'id': 1,
    'nombre': 'Lab',
    'layoutJson': [
      [
        {
          'id': 's-0-0',
          'x': 0,
          'y': 0,
          'type': 'ESTUDIANTE',
          'equipoId': equipoId,
        },
      ],
    ],
  }).layoutJson,
);

class ClosureApi extends ApiService {
  @override
  Future<Map<String, dynamic>> getRealtimeConfig() async => {
    'mode': 'rest_only',
  };
  @override
  Future<void> registerOrRenewPushDevice({String? refreshedToken}) async {}
  @override
  Future<void> revokePushDevice() async {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  group('a confirmed closure versus the operations it cancels', () {
    late ClosureApi api;
    late RealtimeService service;
    late AuthProvider auth;
    late HttpServer server;
    late String origin;
    late Completer<void> validationHeld;
    late Completer<void> loginHeld;
    final heldPeers = <Socket>[];
    var holdValidation = false, holdLogin = false, revoked = false;
    var rejectionCode = 'PASSWORD_CHANGED';

    setUp(() async {
      HttpOverrides.global = null;
      SharedPreferences.setMockInitialValues({});
      SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
      FlutterSecureStoragePlatform.instance = TestFlutterSecureStoragePlatform(
        {},
      );
      api = ClosureApi();
      origin = ApiService.publicOrigin;
      holdValidation = false;
      holdLogin = false;
      revoked = false;
      rejectionCode = 'PASSWORD_CHANGED';
      validationHeld = Completer<void>();
      loginHeld = Completer<void>();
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
      server.listen((request) async {
        final path = request.uri.path;
        // A request that is never answered: only the client can end it, which
        // is what a session closure does when it cancels the transports.
        Future<void> hold(Completer<void> started) async {
          final peer = await request.response.detachSocket(writeHeaders: false);
          heldPeers.add(peer);
          peer.listen(
            (_) {},
            onDone: peer.destroy,
            onError: (_) => peer.destroy(),
          );
          if (!started.isCompleted) started.complete();
        }

        if (holdValidation && path.endsWith('/session-state')) {
          holdValidation = false;
          return hold(validationHeld);
        }
        if (holdLogin && path.endsWith('/custom-login')) {
          holdLogin = false;
          return hold(loginHeld);
        }
        Object payload = {'data': <String, dynamic>{}, 'meta': <String, dynamic>{}};
        if (path.endsWith('/custom-login')) {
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
        } else if (revoked) {
          request.response.statusCode = 401;
          payload = {
            'error': {'code': rejectionCode},
          };
        }
        request.response.headers.contentType = ContentType.json;
        request.response.write(jsonEncode(payload));
        await request.response.close();
      });
      service = RealtimeService.forTesting(api: api);
      auth = AuthProvider(apiService: api, realtimeService: service);
    });

    tearDown(() async {
      EspacioPlanoService.instance.limpiar();
      auth.dispose();
      await service.endSession().timeout(const Duration(seconds: 5));
      for (final peer in heldPeers) {
        peer.destroy();
      }
      heldPeers.clear();
      await server.close(force: true);
      await api.deleteToken();
      await SessionClosureNotice.clear();
      ApiService.publicOrigin = origin;
    });

    test('an API-confirmed suspension outlives the checkAuth it cancels', () async {
      expect(await auth.checkAuth(), isTrue);
      holdValidation = true;
      final checking = auth.checkAuth();
      await validationHeld.future;
      revoked = true;
      rejectionCode = 'TENANT_SUSPENDED';

      await service
          .handleSessionSignal('TENANT_SUSPENDED')
          .timeout(const Duration(seconds: 20));
      expect(await checking.timeout(const Duration(seconds: 10)), isFalse);

      expect(
        await api.getToken(),
        isNull,
        reason: 'the API confirmed the suspension: S1 must be gone',
      );
      expect(auth.isAuthenticated, isFalse);
      expect(
        auth.hasConnectionError,
        isFalse,
        reason:
            'the aborted validation must not turn a confirmed closure into '
            '"sin conexión"',
      );
      expect(auth.closureNotice?.reason, 'Institución no disponible');
      expect((await SessionClosureNotice.load())?.reason, 'Institución no disponible');
    }, timeout: const Timeout(Duration(seconds: 40)));

    test('an API-confirmed closure outlives the login it cancels', () async {
      expect(await auth.checkAuth(), isTrue);
      holdLogin = true;
      final logging = auth.login('new@example.test', 'unused');
      await loginHeld.future;
      revoked = true;
      rejectionCode = 'PRINCIPAL_INACTIVE';

      await service
          .handleSessionSignal('INACTIVE')
          .timeout(const Duration(seconds: 20));
      expect(await logging.timeout(const Duration(seconds: 10)), isFalse);

      expect(await api.getToken(), isNull);
      expect(auth.isAuthenticated, isFalse);
      expect(auth.closureNotice?.reason, 'Cuenta desactivada');
    }, timeout: const Timeout(Duration(seconds: 40)));

    test(
      'a checkAuth cancelled by a server change still offers to retry',
      () async {
        expect(await auth.checkAuth(), isTrue);
        holdValidation = true;
        final checking = auth.checkAuth();
        await validationHeld.future;
        ApiService.publicOrigin = ApiService.publicOrigin.replaceFirst(
          '127.0.0.1',
          'localhost',
        );

        expect(await checking.timeout(const Duration(seconds: 10)), isFalse);
        expect(
          auth.hasConnectionError,
          isTrue,
          reason:
              'a cancellation that is not a confirmed closure is still a '
              'transient failure',
        );
        expect(auth.closureNotice, isNull);
      },
      timeout: const Timeout(Duration(seconds: 40)),
    );

    test('a real login of another account discards the older closure', () async {
      expect(await auth.checkAuth(), isTrue);
      final clearing = Completer<void>(), release = Completer<void>();
      service.registerCacheClearer('held', (isCurrent) async {
        if (!clearing.isCompleted) clearing.complete();
        await release.future;
      });
      revoked = true;
      final closing = service.handleSessionSignal('PASSWORD_CHANGED');
      await clearing.future;
      revoked = false;

      expect(await auth.login('new@example.test', 'unused'), isTrue);
      release.complete();
      await closing.timeout(const Duration(seconds: 20));

      expect(await api.getToken(), 'S3');
      expect(auth.user?.id, 'u3');
      expect(auth.isAuthenticated, isTrue);
      expect(auth.closureNotice, isNull);
      service.unregisterCacheClearer('held');
    }, timeout: const Timeout(Duration(seconds: 40)));

    test(
      'a cache clearer already running cannot delete the new account cache',
      () async {
        expect(await auth.checkAuth(), isTrue);
        final cache = <String>['S1-data'];
        final clearing = Completer<void>(), release = Completer<void>();
        var supersededWhenItCleared = false;
        service.registerCacheClearer('async-map', (isCurrent) async {
          if (!clearing.isCompleted) clearing.complete();
          await release.future;
          supersededWhenItCleared = !isCurrent();
          if (!isCurrent()) return;
          cache.clear();
        });
        revoked = true;
        final closing = service.handleSessionSignal('PASSWORD_CHANGED');
        await clearing.future;
        revoked = false;

        expect(await auth.login('new@example.test', 'unused'), isTrue);
        cache
          ..clear()
          ..add('S3-data');
        release.complete();
        await closing.timeout(const Duration(seconds: 20));

        expect(
          supersededWhenItCleared,
          isTrue,
          reason: 'the clearer must be told that its session is already gone',
        );
        expect(await api.getToken(), 'S3');
        expect(
          cache,
          ['S3-data'],
          reason: 'the cleanup of the old session cannot empty the new cache',
        );
        service.unregisterCacheClearer('async-map');
      },
      timeout: const Timeout(Duration(seconds: 40)),
    );

    // El diario guarda frames de eventos de la cuenta que se cierra y
    // `_recoverJournal()` los reproduce al arrancar la sesión siguiente; los
    // ids de laboratorio se repiten entre instituciones.
    Future<void> seedAccountData(String eventId, int equipoId) async {
      await SharedPreferencesAsync().setString(
        'realtime_event_journal_v1:$eventId',
        jsonEncode({
          'state': 'RECEIVED',
          'source': 'socket',
          'receivedAt': DateTime.now().toUtc().toIso8601String(),
          'frame': {
            'schemaVersion': 1,
            'eventId': eventId,
            'type': 'TicketUpdated',
            'aggregate': {'type': 'ticket', 'id': '1', 'version': 7},
            'changeKinds': const <String>[],
            'queryKeys': const <String>['tenant:A:tickets'],
            'occurredAt': DateTime.now().toUtc().toIso8601String(),
          },
        }),
      );
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(
        'realtime_aggregate_watermarks_v1',
        jsonEncode({'ticket:1': 7}),
      );
      EspacioPlanoService.instance.sembrarParaPruebas(
        _plano(equipoId),
        laboratorioId: 1,
      );
    }

    Future<List<String>> journalKeys() async =>
        (await SharedPreferencesAsync().getKeys())
            .where((key) => key.startsWith('realtime_event_journal_v1:'))
            .toList();

    test('a confirmed closure takes the event journal and the plans with it', () async {
      expect(await auth.checkAuth(), isTrue);
      await seedAccountData('ev-A', 10);
      expect(await journalKeys(), ['realtime_event_journal_v1:ev-A']);
      revoked = true;

      await service
          .handleSessionSignal('PASSWORD_CHANGED')
          .timeout(const Duration(seconds: 20));

      expect(auth.isAuthenticated, isFalse);
      expect(await journalKeys(), isEmpty);
      final prefs = await SharedPreferences.getInstance();
      expect(prefs.getString('realtime_aggregate_watermarks_v1'), isNull);
      expect(
        EspacioPlanoService.instance.enCache(laboratorioId: 1),
        isNull,
        reason: 'los planos de la cuenta cerrada no siguen en memoria',
      );
    }, timeout: const Timeout(Duration(seconds: 40)));

    test('the account data of a new login survives the older closure', () async {
      expect(await auth.checkAuth(), isTrue);
      await seedAccountData('ev-A', 10);
      final clearing = Completer<void>(), release = Completer<void>();
      service.registerCacheClearer('held', (isCurrent) async {
        if (!clearing.isCompleted) clearing.complete();
        await release.future;
      });
      revoked = true;
      final closing = service.handleSessionSignal('PASSWORD_CHANGED');
      await clearing.future;
      revoked = false;

      expect(await auth.login('new@example.test', 'unused'), isTrue);
      await seedAccountData('ev-B', 99);
      release.complete();
      await closing.timeout(const Duration(seconds: 20));

      expect(await api.getToken(), 'S3');
      expect(
        await journalKeys(),
        contains('realtime_event_journal_v1:ev-B'),
        reason: 'el diario de la cuenta nueva no es del cierre anterior',
      );
      final prefs = await SharedPreferences.getInstance();
      expect(prefs.getString('realtime_aggregate_watermarks_v1'), isNotNull);
      expect(
        EspacioPlanoService.instance.enCache(laboratorioId: 1)?.posicionDe(99),
        isNotNull,
      );
      service.unregisterCacheClearer('held');
    }, timeout: const Timeout(Duration(seconds: 40)));

    test('a manual logout taken during a confirmed closure wins', () async {
      expect(await auth.checkAuth(), isTrue);
      final clearing = Completer<void>(), release = Completer<void>();
      service.registerCacheClearer('held', (isCurrent) async {
        if (!clearing.isCompleted) clearing.complete();
        await release.future;
      });
      revoked = true;
      final closing = service.handleSessionSignal('PASSWORD_CHANGED');
      await clearing.future;

      final loggingOut = auth.logout();
      release.complete();
      await closing.timeout(const Duration(seconds: 20));
      await loggingOut.timeout(const Duration(seconds: 20));

      expect(await api.getToken(), isNull);
      expect(auth.isAuthenticated, isFalse);
      expect(auth.closureNotice, isNull);
      expect(await SessionClosureNotice.load(), isNull);
      service.unregisterCacheClearer('held');
    }, timeout: const Timeout(Duration(seconds: 40)));
  });
}
