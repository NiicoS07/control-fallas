import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/models/ticket_model.dart';
import 'package:mobile_flutter/providers/tickets_provider.dart';
import 'package:mobile_flutter/services/api_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'fake_shared_preferences_async.dart';

Map<String, dynamic> row({
  int version = 1,
  int itemVersion = 1,
  int equipmentVersion = 1,
  String state = 'EN_REVISION',
  String result = 'PENDIENTE',
  String technical = 'EN_REPARACION',
}) => {
  'id': 7,
  'version': version,
  'titulo': 'Revisión',
  'tipo': 'SOLICITUD',
  'estado': state,
  'asignadoA': 'support',
  'asignadoANombre': 'Ana',
  'fechaReporte': '2026-11-01T12:00:00Z',
  'itemsEquipo': [
    {
      'id': 11,
      'equipoId': 5,
      'estado': 'EN_REVISION',
      'version': itemVersion,
      'resultado': result,
      'detalle': 'Registro',
      'equipo': {
        'id': 5,
        'version': equipmentVersion,
        'codigoQR': 'EQ-5',
        'tipo': {'nombre': 'PC'},
        'estadoTecnico': technical,
        'estadoOperativo': 'ACTIVO',
      },
    },
  ],
};

class Api extends ApiService {
  Future<List<dynamic>>? pending;
  Map<String, dynamic> snapshot = row();
  int detailCalls = 0;
  @override
  Future<List<dynamic>> getAssignedTickets() async =>
      pending == null ? [snapshot] : await pending!;
  @override
  Future<Map<String, dynamic>> getTicketById(String ticketId) async {
    detailCalls++;
    return snapshot;
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    SharedPreferencesAsyncPlatform.instance = FakeSharedPreferencesAsync();
  });

  test(
    'éxito actualiza ticket, items y equipo y notifica sin realtime',
    () async {
      final api = Api();
      final provider = TicketsProvider(apiService: api);
      addTearDown(provider.dispose);
      final initial = provider.applyTicketJson(
        row(),
        session: provider.cacheSession,
      )!;
      var changes = 0;
      provider.addListener(() => changes++);
      await provider.applyMutationResponse(initial, {
        'ticket': row(
          version: 2,
          itemVersion: 2,
          equipmentVersion: 3,
          state: 'CERRADO',
          result: 'APLICADO',
          technical: 'OK',
        ),
      }, session: provider.cacheSession);
      final ticket = provider.ticketById('7')!;
      expect(ticket.estado, 'CERRADO');
      expect(ticket.itemsEquipo.single.resultado, 'APLICADO');
      expect(provider.equipmentById(5)!.estadoTecnico, 'OK');
      expect(changes, 1);
      expect(api.detailCalls, 0);
    },
  );

  test(
    'insertar desde QR funciona incluso sin ticket previo en la lista',
    () async {
      final provider = TicketsProvider(apiService: Api());
      addTearDown(provider.dispose);
      await provider.applyMutationResponse(Ticket.fromJson(row()), {
        'ticket': row(version: 2),
      }, session: provider.cacheSession);
      expect(provider.tickets.single.version, 2);
    },
  );

  test(
    'servidor anterior: usa GET puntual y conserva relaciones omitidas',
    () async {
      final api = Api()
        ..snapshot = row(version: 2, itemVersion: 2, result: 'APLICADO');
      final provider = TicketsProvider(apiService: api);
      addTearDown(provider.dispose);
      final initial = provider.applyTicketJson(
        row(),
        session: provider.cacheSession,
      )!;
      await provider.applyMutationResponse(initial, {
        'ticket': {'id': 7, 'estado': 'REPARADO', 'version': 2},
        'item': {
          'id': 11,
          'equipoId': 5,
          'resultado': 'APLICADO',
          'version': 2,
        },
      }, session: provider.cacheSession);
      expect(api.detailCalls, 1);
      expect(
        provider.tickets.single.itemsEquipo.single.equipo!.codigoQR,
        'EQ-5',
      );
      expect(provider.tickets.single.itemsEquipo.single.resultado, 'APLICADO');
    },
  );

  test('una lectura anterior a la mutación no puede revertirla', () async {
    final api = Api();
    final provider = TicketsProvider(apiService: api);
    addTearDown(provider.dispose);
    provider.applyTicketJson(row(), session: provider.cacheSession)!;
    final pending = Completer<List<dynamic>>();
    api.pending = pending.future;
    final refresh = provider.loadTickets(forceRefresh: true, silent: true);
    provider.applyTicketJson(
      row(version: 3, itemVersion: 3, state: 'CERRADO', result: 'APLICADO'),
      session: provider.cacheSession,
    )!;
    pending.complete([row()]);
    await refresh;
    expect(provider.tickets.single.estado, 'CERRADO');
    expect(provider.tickets.single.itemsEquipo.single.resultado, 'APLICADO');
  });

  test(
    'snapshots viejos respetan versiones independientes de item y equipo',
    () async {
      final api = Api();
      final provider = TicketsProvider(apiService: api);
      addTearDown(provider.dispose);
      provider.applyTicketJson(
        row(
          version: 5,
          itemVersion: 5,
          equipmentVersion: 5,
          state: 'CERRADO',
          result: 'APLICADO',
          technical: 'OK',
        ),
        session: provider.cacheSession,
      )!;
      api.snapshot = row(version: 4, itemVersion: 4, equipmentVersion: 4);
      await provider.loadTickets(forceRefresh: true, silent: true);
      expect(provider.tickets.single.estado, 'CERRADO');
      expect(provider.tickets.single.itemsEquipo.single.resultado, 'APLICADO');
      expect(provider.equipmentById(5)!.estadoTecnico, 'OK');
      // Un ticket no cambia de versión en cada cambio de item.
      provider.applyTicketJson(
        row(
          version: 5,
          itemVersion: 6,
          equipmentVersion: 6,
          state: 'CERRADO',
          result: 'OMITIDO',
          technical: 'FALLA_REPORTADA',
        ),
        session: provider.cacheSession,
      )!;
      expect(provider.tickets.single.itemsEquipo.single.resultado, 'OMITIDO');
      expect(provider.equipmentById(5)!.version, 6);
    },
  );

  test('confirmación idéntica no provoca otra notificación ni parpadeo', () {
    final provider = TicketsProvider(apiService: Api());
    addTearDown(provider.dispose);
    final initial = provider.applyTicketJson(
      row(),
      session: provider.cacheSession,
    )!;
    var notifications = 0;
    provider.addListener(() => notifications++);
    final confirmed = provider.applyTicketJson(
      row(),
      session: provider.cacheSession,
    )!;
    expect(identical(initial, confirmed), isTrue);
    expect(notifications, 0);
  });

  test(
    'equipo más reciente se conserva aunque llegue desde un item anterior',
    () {
      final provider = TicketsProvider(apiService: Api());
      addTearDown(provider.dispose);
      provider.applyTicketJson(
        row(
          version: 5,
          itemVersion: 5,
          equipmentVersion: 5,
          state: 'CERRADO',
          result: 'APLICADO',
          technical: 'OK',
        ),
        session: provider.cacheSession,
      )!;
      provider.applyTicketJson(
        row(
          version: 4,
          itemVersion: 4,
          equipmentVersion: 6,
          state: 'EN_REVISION',
          result: 'PENDIENTE',
          technical: 'FALLA_REPORTADA',
        ),
        session: provider.cacheSession,
      )!;
      expect(provider.tickets.single.estado, 'CERRADO');
      expect(provider.tickets.single.itemsEquipo.single.resultado, 'APLICADO');
      expect(provider.equipmentById(5)!.estadoTecnico, 'FALLA_REPORTADA');
    },
  );

  test('limpiar sesión libera carga y descarta respuestas antiguas', () async {
    final api = Api();
    final pending = Completer<List<dynamic>>();
    api.pending = pending.future;
    final provider = TicketsProvider(apiService: api);
    addTearDown(provider.dispose);
    final loading = provider.loadTickets(forceRefresh: true);
    expect(provider.isLoading, isTrue);
    provider.clearCache();
    expect(provider.isLoading, isFalse);
    pending.complete([row()]);
    await loading;
    expect(provider.tickets, isEmpty);
  });

  test(
    'limpiar sesión descarta un GET pendiente de una mutación anterior',
    () async {
      final pending = Completer<Map<String, dynamic>>();
      final api = _PendingDetail(pending.future);
      final provider = TicketsProvider(apiService: api);
      addTearDown(provider.dispose);
      final initial = provider.applyTicketJson(
        row(),
        session: provider.cacheSession,
      )!;
      final apply = provider.applyMutationResponse(initial, {
        'item': {'id': 11},
      }, session: provider.cacheSession);
      provider.clearCache();
      pending.complete(row(version: 2));
      await apply;
      expect(provider.tickets, isEmpty);
    },
  );
}

class _PendingDetail extends Api {
  final Future<Map<String, dynamic>> response;
  _PendingDetail(this.response);
  @override
  Future<Map<String, dynamic>> getTicketById(String ticketId) => response;
}
