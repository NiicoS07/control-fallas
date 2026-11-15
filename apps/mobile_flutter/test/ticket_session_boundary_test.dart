import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/models/ticket_model.dart';
import 'package:mobile_flutter/providers/tickets_provider.dart';
import 'package:mobile_flutter/screens/mantencion_detail_screen.dart';
import 'package:mobile_flutter/screens/ticket_detail_screen.dart';
import 'package:mobile_flutter/widgets/solicitud_equipos.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'fake_shared_preferences_async.dart';
import 'ticket_actions_loading_test.dart' as fixture;

class PendingReadApi extends fixture.Api {
  final detail = Completer<Map<String, dynamic>>();
  final list = Completer<List<dynamic>>();
  PendingReadApi(super.snapshot);
  @override
  Future<Map<String, dynamic>> getTicketById(String ticketId) => detail.future;
  @override
  Future<List<dynamic>> getAssignedTickets() => list.future;
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
  });

  for (final maintenance in [false, true]) {
    for (final clearFirst in [false, true]) {
      testWidgets(
        'detalle ${maintenance ? 'mantención' : 'ticket'}: cierre de sesión ${clearFirst ? 'antes' : 'después'} del GET',
        (tester) async {
          final json = fixture.row(maintenance: maintenance);
          final api = PendingReadApi(json);
          final provider = TicketsProvider(apiService: api);
          addTearDown(provider.dispose);
          await tester.pumpWidget(
            fixture.app(
              provider,
              maintenance
                  ? MantencionDetailScreen(
                      ticket: Ticket.fromJson(json),
                      apiService: api,
                    )
                  : TicketDetailScreen(
                      ticket: Ticket.fromJson(json),
                      apiService: api,
                    ),
            ),
          );
          await tester.pump();
          if (clearFirst) provider.clearCache();
          if (maintenance) {
            api.detail.complete(json);
          } else {
            // La lectura extra de SOLICITUD también debe usar el token original.
            api.list.complete([json]);
            await tester.pump();
            api.detail.complete(json);
          }
          if (clearFirst) {
            await tester.pump();
            await tester.pump();
          } else {
            await tester.pumpAndSettle();
          }
          if (!clearFirst) provider.clearCache();
          await tester.pump();
          expect(provider.tickets, isEmpty);
          expect(tester.takeException(), isNull);
          await tester.pumpWidget(const SizedBox());
        },
      );
    }
  }

  for (final clearFirst in [false, true]) {
    testWidgets(
      'mutación: cierre de sesión ${clearFirst ? 'antes' : 'después'} de responder',
      (tester) async {
        final api = fixture.Api(fixture.row());
        final provider = TicketsProvider(apiService: api);
        addTearDown(provider.dispose);
        final ticket = Ticket.fromJson(api.snapshot);
        await tester.pumpWidget(
          fixture.app(
            provider,
            SingleChildScrollView(
              child: SolicitudEquipos(
                ticketId: ticket.id,
                ticket: ticket,
                apiService: api,
                items: ticket.itemsEquipo,
                alcanceEspacioCompleto: false,
                ubicacion: 'Laboratorio',
                puedeEjecutar: true,
                onCambiado: () {},
              ),
            ),
          ),
        );
        await tester.tap(find.text('Aplicado'));
        await tester.pump();
        await tester.tap(find.text('Guardar'));
        await tester.pump();
        if (clearFirst) provider.clearCache();
        api.pending.complete({
          'ticket': fixture.row(version: 2, result: 'APLICADO'),
        });
        if (clearFirst) {
          await tester.pump();
          await tester.pump();
        } else {
          await tester.pumpAndSettle();
        }
        if (!clearFirst) provider.clearCache();
        await tester.pump();
        expect(provider.tickets, isEmpty);
        expect(tester.takeException(), isNull);
      },
    );
  }
}
