import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_secure_storage/test/test_flutter_secure_storage_platform.dart';
import 'package:flutter_secure_storage_platform_interface/flutter_secure_storage_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/providers/auth_provider.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/realtime_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'fake_shared_preferences_async.dart';

// Minimal Engine.IO/Socket.IO peer over a real local websocket. Exercises the
// actual listeners and lifecycle of RealtimeService, not a duplicate policy.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test(
    'S1 socket receives RENEW while HTTP saves S2: app stays signed in and reconnects with S2',
    () async {
      HttpOverrides.global = null;
      SharedPreferences.setMockInitialValues({});
      SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
      FlutterSecureStoragePlatform.instance = TestFlutterSecureStoragePlatform(
        {},
      );
      final api = ApiService();
      await api.saveToken('S1');
      await api.saveUserInfo({'id': 'u1'});
      final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      final origin = ApiService.publicOrigin;
      final socketOrigin = RealtimeService.origin;
      ApiService.publicOrigin = RealtimeService.origin =
          'http://127.0.0.1:${server.port}';
      final clients = <WebSocket>[];
      final tokens = <String>[];
      final connectedS1 = Completer<void>();
      final connectedS2 = Completer<void>();
      final renewalReturned = Completer<void>();
      final s2Usable = Completer<void>();
      WebSocket? s1;
      server.listen((request) async {
        if (WebSocketTransformer.isUpgradeRequest(request)) {
          final ws = await WebSocketTransformer.upgrade(request);
          clients.add(ws);
          ws.add(
            '0${jsonEncode({'sid': 'engine-${clients.length}', 'upgrades': [], 'pingInterval': 25000, 'pingTimeout': 20000, 'maxPayload': 1000000})}',
          );
          ws.listen((raw) {
            final packet = raw.toString();
            if (packet.startsWith('40')) {
              final auth = jsonDecode(packet.substring(2)) as Map;
              final token = auth['token'] as String;
              tokens.add(token);
              ws.add('40${jsonEncode({'sid': 'socket-${clients.length}'})}');
              if (token == 'S1') {
                s1 = ws;
                if (!connectedS1.isCompleted) connectedS1.complete();
              }
              if (token == 'S2' && !connectedS2.isCompleted) {
                connectedS2.complete();
              }
            } else if (packet.startsWith('42')) {
              final bracket = packet.indexOf('[');
              final id = packet.substring(2, bracket);
              if (id.isNotEmpty) {
                ws.add(
                  '43$id${jsonEncode([
                    {'schemaVersion': 1, 'accepted': true, 'canonicalScope': 'tenant:t:tickets', 'queryKeys': []},
                  ])}',
                );
              }
              if (tokens.last == 'S2' && !s2Usable.isCompleted) {
                s2Usable.complete();
              }
            }
          });
          return;
        }
        Object body = {'data': {}, 'meta': {}};
        switch (request.uri.path) {
          case '/api/auth/session-state':
            break;
          case '/api/auth/me':
            body = {
              'data': {
                'id': 'u1',
                'email': 'test@example.test',
                'nombre': 'Ana',
                'rol': 'SOPORTE_TECNICO',
              },
              'meta': {},
            };
            break;
          case '/realtime/config':
            body = {'mode': 'socket', 'configVersion': 1000};
            break;
          case '/api/auth/renew':
            expect(request.headers.value('authorization'), 'Bearer S1');
            // Legacy worker behavior, while S2 is still in flight. The new
            // worker omits this event; mobile also tolerates older workers.
            s1!.add(
              '42${jsonEncode([
                'session.revoked',
                {'reason': 'RENEW'},
              ])}',
            );
            await Future<void>.delayed(const Duration(milliseconds: 40));
            s1!.add('41');
            await Future<void>.delayed(const Duration(milliseconds: 40));
            body = {
              'data': {
                'session': {
                  'accessToken': 'S2',
                  'sessionId': 'S2',
                  'authEpoch': 0,
                  'expiresAt': DateTime.now()
                      .add(const Duration(hours: 8))
                      .toIso8601String(),
                },
              },
              'meta': {},
            };
            if (!renewalReturned.isCompleted) renewalReturned.complete();
            break;
          default:
            request.response.statusCode = 404;
        }
        request.response.headers.contentType = ContentType.json;
        request.response.write(jsonEncode(body));
        await request.response.close();
      });
      final auth = AuthProvider(apiService: api);
      try {
        expect(await auth.checkAuth(), isTrue);
        await connectedS1.future.timeout(const Duration(seconds: 5));
        RealtimeService.instance.didChangeAppLifecycleState(
          AppLifecycleState.resumed,
        );
        await renewalReturned.future.timeout(const Duration(seconds: 5));
        await Future<void>.delayed(const Duration(milliseconds: 200));
        expect(
          auth.isAuthenticated,
          isTrue,
          reason: 'a device must not log itself out by renewing S1',
        );
        expect(await api.getToken(), 'S2');
        await connectedS2.future.timeout(const Duration(seconds: 5));
        await s2Usable.future.timeout(const Duration(seconds: 5));
        expect(tokens, containsAllInOrder(['S1', 'S2']));
      } finally {
        auth.dispose();
        await RealtimeService.instance.endSession();
        for (final ws in clients) {
          await ws.close();
        }
        await server.close(force: true);
        ApiService.publicOrigin = origin;
        RealtimeService.origin = socketOrigin;
      }
    },
  );
}
