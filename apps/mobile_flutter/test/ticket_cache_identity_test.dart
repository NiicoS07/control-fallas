import 'dart:async';
import 'package:flutter_secure_storage/test/test_flutter_secure_storage_platform.dart';
import 'package:flutter_secure_storage_platform_interface/flutter_secure_storage_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/providers/tickets_provider.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/services/server_config.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'fake_shared_preferences_async.dart';
import 'ticket_mutation_cache_test.dart' as fixture;

class Api extends ApiService {
  final requests = [Completer<List<dynamic>>(), Completer<List<dynamic>>()];
  int calls = 0;
  @override
  Future<List<dynamic>> getAssignedTickets() => requests[calls++].future;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() {
    FlutterSecureStoragePlatform.instance = TestFlutterSecureStoragePlatform(
      {},
    );
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
  });
  for (final account in [false, true]) {
    for (final newerFirst in [false, true]) {
      test(
        '${account ? 'cuenta' : 'origen real'} invalida caché: respuesta nueva ${newerFirst ? 'primera' : 'última'}',
        () async {
          final initialOrigin = ApiService.publicOrigin;
          final api = Api();
          if (account) {
            await api.saveToken('test-account-a');
          } else {
            await ServerConfig.save('https://server-a.example.test');
          }
          final provider = TicketsProvider(apiService: api);
          addTearDown(() async {
            provider.dispose();
            await ServerConfig.save(initialOrigin);
          });
          final oldSession = provider.cacheSession;
          final older = provider.loadTickets(forceRefresh: true);
          if (account) {
            await api.saveToken('test-account-b');
          } else {
            await ServerConfig.save('https://server-b.example.test');
            expect(ApiService.publicOrigin, 'https://server-b.example.test');
          }
          final invalidated = !provider.isSessionCurrent(oldSession);
          final newer = provider.loadTickets(forceRefresh: true, silent: true);
          final fromB = {
            ...fixture.row(version: 2),
            'titulo': 'Cuenta/servidor B',
          };
          if (newerFirst) {
            api.requests[1].complete([fromB]);
            await newer;
            api.requests[0].complete([fixture.row()]);
            await older;
          } else {
            api.requests[0].complete([fixture.row()]);
            await older;
            api.requests[1].complete([fromB]);
            await newer;
          }
          expect(invalidated, isTrue);
          expect(provider.tickets.single.titulo, 'Cuenta/servidor B');
          expect(provider.isLoading, isFalse);
        },
      );
    }
  }
  for (final boundary in ['server', 'account', 'logout']) {
    test(
      '$boundary: respuesta vieja sin recarga nueva no restaura la caché',
      () async {
        final initialOrigin = ApiService.publicOrigin;
        final api = Api();
        await api.saveToken('test-account-a');
        final provider = TicketsProvider(apiService: api);
        addTearDown(() async {
          provider.dispose();
          await ServerConfig.save(initialOrigin);
        });
        final oldSession = provider.cacheSession;
        final pending = provider.loadTickets(forceRefresh: true);
        switch (boundary) {
          case 'server':
            await ServerConfig.save('https://other-server.example.test');
          case 'account':
            await api.saveToken('test-account-b');
          case 'logout':
            await api.deleteToken();
        }
        api.requests[0].complete([fixture.row()]);
        await pending;
        expect(provider.isSessionCurrent(oldSession), isFalse);
        expect(provider.tickets, isEmpty);
      },
    );
  }
}
