import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/models/ticket_model.dart';
import 'package:mobile_flutter/providers/tickets_provider.dart';
import 'package:mobile_flutter/screens/mantencion_detail_screen.dart';
import 'package:mobile_flutter/screens/ticket_detail_screen.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/widgets/async_action_button.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'fake_shared_preferences_async.dart';
import 'ticket_actions_loading_test.dart' as fixture;

class Api extends fixture.Api {
  final navigation = Completer<Map<String, dynamic>>();
  int reads = 0;
  Api(super.snapshot);
  @override
  Future<Map<String, dynamic>> startItemRepair(int id, String code) {
    writes++;
    return pending.future;
  }

  @override
  Future<Map<String, dynamic>> participarMantencion(
    String id, {
    required bool tomar,
  }) {
    writes++;
    return pending.future;
  }

  @override
  Future<List<dynamic>> getAssignedTickets() async {
    reads++;
    return [snapshot];
  }

  @override
  Future<Map<String, dynamic>> getTicketById(String id) async {
    reads++;
    return id == '2' ? navigation.future : snapshot;
  }
}

const conflict = ApiException(
  statusCode: 409,
  message: 'No admite iniciar',
  details: {'itemStatus': 'EN_REVISION', 'ticketStatus': 'EN_REVISION'},
);

Future<void> closeDialog(WidgetTester tester, {bool retry = false}) async {
  if (find.byType(Dialog).evaluate().isEmpty) return;
  final button = find.text(retry ? 'Reintentar' : 'Aceptar');
  if (button.evaluate().isNotEmpty) {
    await tester.tap(button);
  } else {
    Navigator.of(tester.element(find.byType(Dialog))).pop();
  }
  await tester.pumpAndSettle();
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
  });
  for (final operation in [
    'start409',
    'startError',
    'resolve',
    'participate',
  ]) {
    testWidgets(
      '$operation: error tardío de sesión vencida no muestra error ni recarga',
      (tester) async {
        final json = fixture.row(
          tipo: 'FALLA',
          maintenance: operation == 'participate',
        );
        if (operation.startsWith('start'))
          (json['itemsEquipo'] as List).single['estado'] = 'PENDIENTE';
        final api = Api(json);
        final provider = TicketsProvider(apiService: api);
        addTearDown(provider.dispose);
        final ticket = provider.applyTicketJson(
          json,
          session: provider.cacheSession,
        )!;
        await tester.pumpWidget(
          fixture.app(
            provider,
            TicketDetailScreen(ticket: ticket, apiService: api),
          ),
        );
        await tester.pumpAndSettle();
        if (operation.startsWith('start')) {
          final button = tester.widget<AsyncActionButton>(
            find.ancestor(
              of: find.text('En reparación · escanear o escribir código'),
              matching: find.byType(AsyncActionButton),
            ),
          );
          unawaited(Future<void>.sync(button.onPressed!));
          Navigator.of(
            tester.element(find.byType(TicketDetailScreen)),
          ).pop('EQ-10');
          await tester.pump();
        } else {
          final label = operation == 'resolve'
              ? 'Marcar reparado'
              : 'Dejar mantención';
          await tester.ensureVisible(find.text(label));
          await tester.tap(find.text(label));
          await tester.pump();
        }
        expect(api.writes, 1);
        final reads = api.reads;
        provider.clearCache();
        api.pending.completeError(
          operation == 'start409' ? conflict : Exception('Error tardío'),
        );
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 400));
        final showedError =
            find.byType(Dialog).evaluate().isNotEmpty ||
            find.text('Error tardío').evaluate().isNotEmpty;
        await closeDialog(tester);
        expect(showedError, isFalse);
        expect(api.reads, reads);
        expect(provider.tickets, isEmpty);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }
  testWidgets(
    '409 válido que vence mientras el diálogo está abierto no recarga al cerrarlo',
    (tester) async {
      final json = fixture.row(tipo: 'FALLA');
      (json['itemsEquipo'] as List).single['estado'] = 'PENDIENTE';
      final api = Api(json);
      final provider = TicketsProvider(apiService: api);
      addTearDown(provider.dispose);
      final ticket = provider.applyTicketJson(
        json,
        session: provider.cacheSession,
      )!;
      await tester.pumpWidget(
        fixture.app(
          provider,
          TicketDetailScreen(ticket: ticket, apiService: api),
        ),
      );
      await tester.pumpAndSettle();
      final button = tester.widget<AsyncActionButton>(
        find.ancestor(
          of: find.text('En reparación · escanear o escribir código'),
          matching: find.byType(AsyncActionButton),
        ),
      );
      unawaited(Future<void>.sync(button.onPressed!));
      Navigator.of(
        tester.element(find.byType(TicketDetailScreen)),
      ).pop('EQ-10');
      await tester.pump();
      api.pending.completeError(conflict);
      await tester.pumpAndSettle();
      expect(find.byType(Dialog), findsOneWidget);
      final reads = api.reads;
      provider.clearCache();
      await closeDialog(tester);
      expect(api.reads, reads);
      expect(provider.tickets, isEmpty);
    },
  );
  testWidgets(
    'reintento de diálogo anterior al logout no envía otra mutación',
    (tester) async {
      final api = Api(fixture.row(tipo: 'FALLA'));
      final provider = TicketsProvider(apiService: api);
      addTearDown(provider.dispose);
      final ticket = provider.applyTicketJson(
        api.snapshot,
        session: provider.cacheSession,
      )!;
      await tester.pumpWidget(
        fixture.app(
          provider,
          TicketDetailScreen(ticket: ticket, apiService: api),
        ),
      );
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Marcar reparado'));
      await tester.tap(find.text('Marcar reparado'));
      await tester.pump();
      api.pending.completeError(Exception('Error de prueba'));
      await tester.pumpAndSettle();
      expect(find.byType(Dialog), findsOneWidget);
      provider.clearCache();
      await closeDialog(tester, retry: true);
      final writes = api.writes;
      await closeDialog(tester);
      expect(writes, 1);
      expect(provider.tickets, isEmpty);
    },
  );
  for (final fails in [false, true]) {
    testWidgets(
      'mantención convertida: GET tardío ${fails ? 'fallido' : 'exitoso'} no navega ni muestra error',
      (tester) async {
        final json = fixture.row()
          ..['mantencionesDerivadas'] = [
            {'id': 2, 'estado': 'PENDIENTE'},
          ];
        final api = Api(json);
        final provider = TicketsProvider(apiService: api);
        addTearDown(provider.dispose);
        final ticket = provider.applyTicketJson(
          json,
          session: provider.cacheSession,
        )!;
        await tester.pumpWidget(
          fixture.app(
            provider,
            TicketDetailScreen(ticket: ticket, apiService: api),
          ),
        );
        await tester.pumpAndSettle();
        await tester.ensureVisible(find.text('Ver mantención #2'));
        await tester.tap(find.text('Ver mantención #2'));
        await tester.pump();
        provider.clearCache();
        if (fails) {
          api.navigation.completeError(Exception('Error de navegación'));
        } else {
          api.navigation.complete({...fixture.row(maintenance: true), 'id': 2});
        }
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 400));
        final navigated = find
            .byType(MantencionDetailScreen)
            .evaluate()
            .isNotEmpty;
        final showedError = find.byType(Dialog).evaluate().isNotEmpty;
        await closeDialog(tester);
        expect(navigated, isFalse);
        expect(showedError, isFalse);
        expect(provider.tickets, isEmpty);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }
}
