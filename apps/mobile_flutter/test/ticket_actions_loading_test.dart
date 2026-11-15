import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:mobile_flutter/models/laboratorio_model.dart';
import 'package:mobile_flutter/models/ticket_model.dart';
import 'package:mobile_flutter/screens/mantencion_detail_screen.dart';
import 'package:mobile_flutter/utils/estado_presentacion.dart';
import 'package:mobile_flutter/widgets/mini_plano.dart';
import 'package:mobile_flutter/models/user_model.dart' as auth_model;
import 'package:mobile_flutter/providers/auth_provider.dart';
import 'package:mobile_flutter/providers/tickets_provider.dart';
import 'package:mobile_flutter/screens/ticket_detail_screen.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:mobile_flutter/theme/app_theme.dart';
import 'package:mobile_flutter/widgets/async_action_button.dart';
import 'package:mobile_flutter/widgets/solicitud_equipos.dart';
import 'package:mobile_flutter/widgets/solicitud_cerrar.dart';
import 'package:mobile_flutter/widgets/solicitud_reabrir.dart';
import 'fake_shared_preferences_async.dart';

Map<String, dynamic> row({
  String tipo = 'SOLICITUD',
  bool maintenance = false,
  String state = 'EN_REVISION',
  String result = 'PENDIENTE',
  String technical = 'EN_REPARACION',
  int version = 1,
}) => {
  'id': 1,
  'titulo': 'Revisión del equipo',
  'tipo': tipo,
  'mantencionProgramada': maintenance,
  'estado': state,
  'version': version,
  'asignadoA': 'support',
  'asignadoANombre': 'Ana',
  'fechaReporte': '2026-11-01T12:00:00Z',
  'asignaciones': [
    {'usuarioId': 'support', 'nombre': 'Ana'},
  ],
  'itemsEquipo': [
    {
      'id': 10,
      'version': version,
      'equipoId': 10,
      'estado': state == 'REPARADO' ? 'REPARADO' : 'EN_REVISION',
      'resultado': result,
      'notasTecnico': 'Conector reparado',
      'equipo': {
        'id': 10,
        'version': version,
        'codigoQR': 'EQ-10',
        'tipo': {'nombre': 'PC'},
        'estadoTecnico': technical,
        'estadoOperativo': 'ACTIVO',
      },
    },
  ],
};

class Api extends ApiService {
  final pending = Completer<Map<String, dynamic>>();
  Map<String, dynamic> snapshot;
  int writes = 0;
  Api(this.snapshot);
  @override
  Future<Map<String, dynamic>> marcarResultadoItem(
    int itemId, {
    required String resultado,
    String? detalle,
    int? version,
  }) {
    writes++;
    return pending.future;
  }

  @override
  Future<Map<String, dynamic>> markItemResolved(
    int itemId, {
    String? notasTecnico,
  }) {
    writes++;
    return pending.future;
  }

  @override
  Future<Map<String, dynamic>> closeTicket(
    String ticketId, {
    String? comentario,
    int? categoriaId,
  }) {
    writes++;
    return pending.future;
  }

  @override
  Future<Map<String, dynamic>> reabrirTicket(
    String ticketId, {
    required List<int> equiposSeleccionados,
    String? motivo,
  }) {
    writes++;
    return pending.future;
  }

  @override
  Future<List<dynamic>> getAssignedTickets() async => [snapshot];
  @override
  Future<Map<String, dynamic>> getTicketById(String ticketId) async => snapshot;
  @override
  Future<Map<String, dynamic>> getCurrentUser() async => {'id': 'support'};
}

class Auth extends AuthProvider {
  @override
  auth_model.User get user => auth_model.User(
    id: 'support',
    email: 'support@example.test',
    nombre: 'Ana',
    apellido: 'Uno',
    rol: 'SOPORTE_TECNICO',
  );
}

Widget app(TicketsProvider provider, Widget child) => MultiProvider(
  providers: [
    ChangeNotifierProvider<TicketsProvider>.value(value: provider),
    ChangeNotifierProvider<AuthProvider>(create: (_) => Auth()),
  ],
  child: MaterialApp(
    theme: AppTheme.lightTheme,
    home: Scaffold(body: child),
  ),
);

void expectBusy(WidgetTester tester, String label) {
  final button = find.ancestor(
    of: find.text(label),
    matching: find.byType(ElevatedButton),
  );
  expect(tester.widget<ElevatedButton>(button).onPressed, isNull);
  expect(
    find.descendant(
      of: button,
      matching: find.byType(CircularProgressIndicator),
    ),
    findsOneWidget,
  );
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
  });

  for (final maintenance in [false, true]) {
    testWidgets(
      '${maintenance ? 'mantención' : 'solicitud'} guarda con carga y actualiza sin realtime',
      (tester) async {
        final api = Api(row(maintenance: maintenance));
        final provider = TicketsProvider(apiService: api);
        addTearDown(provider.dispose);
        provider.applyTicketJson(api.snapshot, session: provider.cacheSession)!;
        await tester.pumpWidget(
          app(
            provider,
            Consumer<TicketsProvider>(
              builder: (context, cache, _) {
                final ticket = cache.ticketById('1')!;
                return SingleChildScrollView(
                  child: SolicitudEquipos(
                    ticketId: ticket.id,
                    ticket: ticket,
                    apiService: api,
                    items: ticket.itemsEquipo,
                    esMantencion: maintenance,
                    alcanceEspacioCompleto: false,
                    ubicacion: 'Laboratorio',
                    puedeEjecutar: true,
                    onCambiado: () {},
                  ),
                );
              },
            ),
          ),
        );
        await tester.tap(find.text(maintenance ? 'Listo' : 'Aplicado'));
        await tester.pump();
        await tester.tap(find.text('Guardar'));
        await tester.tap(find.text('Guardar'));
        await tester.pump();
        expectBusy(tester, 'Guardar');
        expect(api.writes, 1);
        api.pending.complete({
          'ticket': row(
            maintenance: maintenance,
            result: 'APLICADO',
            state: maintenance ? 'CERRADO' : 'REPARADO',
            technical: 'OK',
            version: 2,
          ),
        });
        await tester.pumpAndSettle();
        expect(
          provider.tickets.single.estado,
          maintenance ? 'CERRADO' : 'REPARADO',
        );
        expect(
          provider.tickets.single.itemsEquipo.single.resultado,
          'APLICADO',
        );
        expect(provider.equipmentById(10)!.estadoTecnico, 'OK');
        expect(find.text('Guardar'), findsNothing);
        expect(tester.takeException(), isNull);
      },
    );
  }

  testWidgets('error de guardar conserva mensaje y permite reintento', (
    tester,
  ) async {
    final api = Api(row());
    final provider = TicketsProvider(apiService: api);
    addTearDown(provider.dispose);
    final ticket = provider.applyTicketJson(
      api.snapshot,
      session: provider.cacheSession,
    )!;
    await tester.pumpWidget(
      app(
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
    api.pending.completeError(
      Exception('Otro soporte marcó este equipo; actualiza el detalle'),
    );
    await tester.pumpAndSettle();
    expect(
      find.text('Otro soporte marcó este equipo; actualiza el detalle'),
      findsOneWidget,
    );
    final button = find.ancestor(
      of: find.text('Guardar'),
      matching: find.byType(ElevatedButton),
    );
    expect(tester.widget<ElevatedButton>(button).onPressed, isNotNull);
    expect(provider.tickets.single.itemsEquipo.single.resultado, 'PENDIENTE');
  });

  for (final reopen in [false, true]) {
    testWidgets(
      'solicitud ${reopen ? 'reabre' : 'cierra'} con carga y caché inmediato',
      (tester) async {
        final api = Api(
          row(state: reopen ? 'CERRADO' : 'REPARADO', result: 'APLICADO'),
        );
        final provider = TicketsProvider(apiService: api);
        addTearDown(provider.dispose);
        final ticket = provider.applyTicketJson(
          api.snapshot,
          session: provider.cacheSession,
        )!;
        await tester.pumpWidget(
          app(
            provider,
            SingleChildScrollView(
              child: reopen
                  ? SolicitudReabrir(
                      ticket: ticket,
                      apiService: api,
                      onCambiado: () {},
                    )
                  : SolicitudCerrar(
                      ticket: ticket,
                      apiService: api,
                      onCambiado: () {},
                    ),
            ),
          ),
        );
        await tester.tap(
          find.text(reopen ? 'Reabrir solicitud' : 'Cerrar solicitud'),
        );
        await tester.pumpAndSettle();
        final label = reopen ? 'Confirmar reapertura' : 'Confirmar cierre';
        await tester.tap(find.text(label));
        await tester.tap(find.text(label));
        await tester.pump();
        expectBusy(tester, label);
        expect(api.writes, 1);
        api.pending.complete({
          'ticket': row(
            state: reopen ? 'PENDIENTE' : 'CERRADO',
            result: reopen ? 'PENDIENTE' : 'APLICADO',
            technical: 'OK',
            version: 2,
          ),
        });
        await tester.pumpAndSettle();
        expect(
          provider.tickets.single.estado,
          reopen ? 'PENDIENTE' : 'CERRADO',
        );
        expect(tester.takeException(), isNull);
      },
    );
  }

  testWidgets('minimapa repinta equipo confirmado sin evento realtime', (
    tester,
  ) async {
    final provider = TicketsProvider(apiService: Api(row()));
    addTearDown(provider.dispose);
    provider.applyTicketJson(row(), session: provider.cacheSession)!;
    final layout = parseLayoutJson([
      [
        {
          'id': 'cell',
          'x': 0,
          'y': 0,
          'type': 'ESTUDIANTE',
          'equipoId': 10,
          'equipo': {
            'id': 10,
            'version': 1,
            'estadoTecnico': 'EN_REPARACION',
            'estadoOperativo': 'ACTIVO',
          },
        },
      ],
    ]);
    await tester.pumpWidget(
      app(provider, MiniPlano(layout: layout, marcaEstatica: true)),
    );
    await tester.pumpAndSettle();
    provider.applyTicketJson(
      row(technical: 'REPARADO', version: 2),
      session: provider.cacheSession,
    )!;
    await tester.pumpAndSettle();
    expect(
      find.descendant(
        of: find.byType(MiniPlano),
        matching: find.byWidgetPredicate(
          (widget) =>
              widget is Material &&
              widget.color ==
                  fondoEstadoEquipo('REPARADO', AppTheme.lightPalette),
        ),
      ),
      findsWidgets,
    );
    expect(layout.first.first.equipo!.estadoTecnico, 'EN_REPARACION');
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'detalle abierto desde historial QR adopta el tipo confirmado del caché',
    (tester) async {
      final api = Api(row(maintenance: true));
      final provider = TicketsProvider(apiService: api);
      addTearDown(provider.dispose);
      // El historial QR solo trae id, título y estado, sin tipo ni equipos.
      final fromHistory = Ticket.fromJson({
        'id': 1,
        'titulo': 'Revisión del equipo',
        'estado': 'EN_REVISION',
      });
      await tester.pumpWidget(
        app(provider, TicketDetailScreen(ticket: fromHistory, apiService: api)),
      );
      await tester.pumpAndSettle();
      expect(find.byType(MantencionCabecera), findsOneWidget);
      expect(find.text('Dejar mantención'), findsOneWidget);
      expect(find.text('Marcar reparado'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'FALLA marca reparado sin tapar la pantalla y actualiza caché al terminar',
    (tester) async {
      final api = Api(row(tipo: 'FALLA'));
      final provider = TicketsProvider(apiService: api);
      addTearDown(provider.dispose);
      final ticket = provider.applyTicketJson(
        api.snapshot,
        session: provider.cacheSession,
      )!;
      await tester.pumpWidget(
        app(provider, TicketDetailScreen(ticket: ticket, apiService: api)),
      );
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Marcar reparado'));
      await tester.tap(find.text('Marcar reparado'));
      await tester.pump();
      expectBusy(tester, 'Marcar reparado');
      expect(find.byType(AsyncActionButton), findsWidgets);
      expect(api.writes, 1);
      api.pending.complete({
        'ticket': row(
          tipo: 'FALLA',
          state: 'REPARADO',
          technical: 'REPARADO',
          version: 2,
        ),
      });
      await tester.pumpAndSettle();
      expect(provider.tickets.single.estado, 'REPARADO');
      expect(provider.equipmentById(10)!.estadoTecnico, 'REPARADO');
      expect(tester.takeException(), isNull);
    },
  );
}
