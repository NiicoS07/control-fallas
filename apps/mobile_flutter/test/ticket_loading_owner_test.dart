import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/providers/tickets_provider.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'fake_shared_preferences_async.dart';
import 'ticket_mutation_cache_test.dart' as fixture;

class QueuedApi extends ApiService {
  final requests = [Completer<List<dynamic>>(), Completer<List<dynamic>>()];
  int calls = 0;
  @override
  Future<List<dynamic>> getAssignedTickets() => requests[calls++].future;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
  });
  for (final newerFirst in [false, true]) {
    for (final fails in [false, true]) {
      test(
        'silenciosa ${fails ? 'falla' : 'termina'} ${newerFirst ? 'primero' : 'última'} y libera carga visible',
        () async {
          final api = QueuedApi();
          final provider = TicketsProvider(apiService: api);
          addTearDown(provider.dispose);
          final visible = provider.loadTickets(forceRefresh: true);
          final silent = provider.loadTickets(forceRefresh: true, silent: true);
          expect(provider.isLoading, isTrue);
          Future<void> finishSilent() async {
            if (fails) {
              api.requests[1].completeError(Exception('Sin red'));
            } else {
              api.requests[1].complete([fixture.row(version: 2)]);
            }
            await silent;
            expect(provider.isLoading, isFalse);
          }

          if (newerFirst) {
            await finishSilent();
            api.requests[0].complete([fixture.row()]);
            await visible;
          } else {
            api.requests[0].complete([fixture.row()]);
            await visible;
            expect(provider.isLoading, isTrue);
            await finishSilent();
          }
          expect(provider.isLoading, isFalse);
          if (!fails) expect(provider.tickets.single.version, 2);
        },
      );
    }
  }
}
