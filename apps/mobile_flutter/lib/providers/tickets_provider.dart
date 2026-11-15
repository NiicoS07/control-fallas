import 'dart:async';
import 'package:flutter/foundation.dart';
import '../models/ticket_model.dart';
import '../services/api_service.dart';
import '../services/notification_service.dart';
import '../utils/ticket_list_predicates.dart';
import '../services/realtime_service.dart';
import '../tickets/estados.dart';

/// Opaque identity for the cache session in which a request starts.
/// A response may only write while this exact token is still current.
class TicketCacheSession {
  TicketCacheSession._();
}

class TicketsProvider with ChangeNotifier {
  final ApiService _apiService;
  late final StreamSubscription<void> _serverChanges;
  late final StreamSubscription<void> _accountChanges;
  final NotificationService _notificationService = NotificationService();

  // Cache de tickets
  List<Ticket> _tickets = [];
  bool _isLoading = false;
  String? _error;
  DateTime? _lastFetch;
  int _cacheEpoch = 0;
  TicketCacheSession _cacheSession = TicketCacheSession._();
  TicketCacheSession get cacheSession => _cacheSession;
  bool isSessionCurrent(TicketCacheSession session) =>
      identical(session, _cacheSession);
  int _requestSequence = 0;
  int _realtimeSequence = 0;
  List<Ticket> _realtimeAddedTickets = const [];

  int get realtimeSequence => _realtimeSequence;
  List<Ticket> get realtimeAddedTickets => _realtimeAddedTickets;

  // Configuración de cache y polling
  final Duration _cacheDuration = const Duration(minutes: 2);

  // Getters
  List<Ticket> get tickets => _tickets;
  bool get isLoading => _isLoading;
  String? get error => _error;
  bool get hasCache => _tickets.isNotEmpty;
  bool get isCacheValid {
    if (_lastFetch == null) return false;
    return DateTime.now().difference(_lastFetch!) < _cacheDuration;
  }

  // Constructor para iniciar polling si es necesario
  TicketsProvider({ApiService? apiService})
    : _apiService = apiService ?? ApiService() {
    _serverChanges = ApiService.serverChanges.listen((_) => clearCache());
    _accountChanges = ApiService.accountChanges.listen((_) => clearCache());
    _setupNotificationListener();
    RealtimeService.instance.registerInvalidator('tickets', (
      queryKeys,
      dirtyAll,
    ) async {
      if (dirtyAll ||
          queryKeys.any(
            (key) =>
                key.contains(':tickets:') ||
                key.contains(':ticket:') ||
                key.contains(':equipment:'),
          )) {
        await loadTickets(
          forceRefresh: true,
          silent: true,
          countRealtimeNew: true,
        );
      }
    });
    RealtimeService.instance.registerCacheClearer('tickets', (isCurrent) async {
      if (isCurrent()) clearCache();
    });
  }

  @override
  void dispose() {
    unawaited(_serverChanges.cancel());
    unawaited(_accountChanges.cancel());
    _cacheEpoch++;
    _cacheSession = TicketCacheSession._();
    _requestSequence++;
    _notificationService.clearOnNewTicketCallback();
    RealtimeService.instance.unregisterInvalidator('tickets');
    RealtimeService.instance.unregisterCacheClearer('tickets');
    super.dispose();
  }

  // Configurar listener de notificaciones para nuevos tickets
  void _setupNotificationListener() {
    _notificationService.setOnNewTicketCallback(() {
      // Cuando llega una notificación de nuevo ticket, recargar silenciosamente
      loadTickets(forceRefresh: true, silent: true);
    });
  }

  // Getters filtrados
  List<Ticket> get availableTickets {
    return TicketListPredicates.forScope(
      _tickets,
      scope: TicketListScope.available,
      userId: null,
    );
  }

  List<Ticket> get myTickets {
    // Filtramos tickets asignados al usuario o que ya están siendo trabajados
    // Asumimos que la API devuelve los tickets relevantes
    return _tickets
        .where(
          (t) =>
              esTicketAbierto(t.estado) &&
              (t.asignado != null ||
                  ['EN_REVISION', 'REPARADO'].contains(t.estado)),
        )
        .toList();
  }

  /// Cargar tickets (usa cache si es válido)
  /// [forceRefresh] fuerza la recarga desde el servidor
  /// [silent] si es true, no muestra indicador de carga (útil para polling)
  Future<void> loadTickets({
    bool forceRefresh = false,
    bool silent = false,
    bool countRealtimeNew = false,
  }) async {
    final requestEpoch = _cacheEpoch;
    // Si el cache es válido y no se fuerza refresh, no hacer nada
    if (!forceRefresh && isCacheValid && _tickets.isNotEmpty) {
      return;
    }

    final requestSequence = ++_requestSequence;
    if (!silent) {
      _isLoading = true;
      _error = null;
      notifyListeners();
    }

    try {
      final response = await _apiService.getAssignedTickets();
      if (requestEpoch != _cacheEpoch || requestSequence != _requestSequence) {
        return;
      }
      // Older list deployments omit equipment versions. Obtain a point
      // snapshot before merging; if it fails, known versions stay protected.
      final snapshots = await Future.wait(
        response.map((raw) async {
          final json = Map<String, dynamic>.from(raw as Map);
          final items = json['itemsEquipo'] as List? ?? const [];
          final needsConfirmation = items.any(
            (item) =>
                item['equipo'] is Map && item['equipo']['version'] is! int,
          );
          if (!needsConfirmation) return json;
          try {
            return await _apiService.getTicketById(json['id'].toString());
          } catch (_) {
            return json;
          }
        }),
      );
      if (requestEpoch != _cacheEpoch || requestSequence != _requestSequence) {
        return;
      }
      final newTickets = snapshots.map((json) {
        final id = json['id'].toString();
        final previous = ticketById(id);
        return previous?.mergeServerJson(json) ?? Ticket.fromJson(json);
      }).toList();
      if (countRealtimeNew) {
        final oldById = {for (final ticket in _tickets) ticket.id: ticket};
        _realtimeAddedTickets = newTickets.where((ticket) {
          final previous = oldById[ticket.id];
          if (previous == null) return true;
          return previous.asignado?.id != ticket.asignado?.id ||
              (!previous.mantencionProgramada && ticket.mantencionProgramada);
        }).toList();
        _realtimeSequence++;
      } else {
        _realtimeAddedTickets = const [];
      }

      _lastFetch = DateTime.now();
      _error = null;
      // Un item puede cambiar sin incrementar la versión del ticket padre.
      if (!_areTicketListsEqual(_tickets, newTickets)) {
        _tickets = newTickets;
        notifyListeners();
      }
    } catch (e) {
      if (requestEpoch != _cacheEpoch || requestSequence != _requestSequence) {
        return;
      }
      _error = e.toString();
      // Si falla en modo silencioso, no notificamos error para no interrumpir UI
      if (!silent) {
        notifyListeners();
      }
    } finally {
      // The latest request owns any visible loading already in progress,
      // including when a silent realtime refresh supersedes a visible one.
      if (requestEpoch == _cacheEpoch &&
          requestSequence == _requestSequence &&
          _isLoading) {
        _isLoading = false;
        notifyListeners();
      }
    }
  }

  // Comparar listas de tickets para evitar rebuilds innecesarios
  bool _areTicketListsEqual(List<Ticket> list1, List<Ticket> list2) {
    if (list1.length != list2.length) return false;

    // Crear mapa de tickets por ID para comparación eficiente
    final map1 = {for (var t in list1) t.id: t};
    final map2 = {for (var t in list2) t.id: t};

    // Verificar si hay tickets diferentes
    for (var id in map1.keys) {
      final t1 = map1[id];
      final t2 = map2[id];

      if (t2 == null) return false; // Ticket eliminado

      // Comparar campos críticos que afectan la UI
      if (t1!.titulo != t2.titulo ||
          t1.descripcion != t2.descripcion ||
          t1.prioridad != t2.prioridad ||
          t1.estado != t2.estado ||
          t1.version != t2.version ||
          t1.asignado?.id != t2.asignado?.id ||
          t1.mantencionProgramada != t2.mantencionProgramada ||
          t1.tipo != t2.tipo ||
          t1.fechaCreacion != t2.fechaCreacion ||
          t1.fechaCierre != t2.fechaCierre ||
          t1.asignado?.fullName != t2.asignado?.fullName ||
          t1.cerradoConExcepciones != t2.cerradoConExcepciones ||
          t1.categoriaMantencionId != t2.categoriaMantencionId ||
          !listEquals(
            t1.asignaciones.map((a) => (a.usuarioId, a.nombre)).toList(),
            t2.asignaciones.map((a) => (a.usuarioId, a.nombre)).toList(),
          ) ||
          !listEquals(
            t1.comentarios
                .map((c) => (c.id, c.mensaje, c.autorNombre))
                .toList(),
            t2.comentarios
                .map((c) => (c.id, c.mensaje, c.autorNombre))
                .toList(),
          ) ||
          !listEquals(
            t1.reaperturas.map((r) => r.id).toList(),
            t2.reaperturas.map((r) => r.id).toList(),
          ) ||
          !listEquals(
            t1.mantencionesDerivadas
                .map((m) => (m.id, m.estado, m.periodo))
                .toList(),
            t2.mantencionesDerivadas
                .map((m) => (m.id, m.estado, m.periodo))
                .toList(),
          ) ||
          !_sameItems(t1.itemsEquipo, t2.itemsEquipo)) {
        return false;
      }
    }

    return true;
  }

  bool _sameItems(
    List<TicketEquipmentItem> previous,
    List<TicketEquipmentItem> next,
  ) {
    if (previous.length != next.length) return false;
    final byId = {for (final item in previous) item.id: item};
    return next.every((item) {
      final old = byId[item.id];
      return old != null &&
          old.version == item.version &&
          old.estado == item.estado &&
          old.resultado == item.resultado &&
          old.detalle == item.detalle &&
          old.notasTecnico == item.notasTecnico &&
          old.descripcionFalla == item.descripcionFalla &&
          old.fallasDerivadasTicketVersion ==
              item.fallasDerivadasTicketVersion &&
          old.equipo?.codigoQR == item.equipo?.codigoQR &&
          old.equipo?.tipo == item.equipo?.tipo &&
          old.tipoFalla?.nombre == item.tipoFalla?.nombre &&
          listEquals(
            old.fallasDerivadas
                .map((f) => (f.id, f.estado, f.version))
                .toList(),
            item.fallasDerivadas
                .map((f) => (f.id, f.estado, f.version))
                .toList(),
          ) &&
          old.equipo?.version == item.equipo?.version &&
          old.equipo?.estadoTecnico == item.equipo?.estadoTecnico &&
          old.equipo?.estadoOperativo == item.equipo?.estadoOperativo;
    });
  }

  /// Refrescar tickets (siempre recarga)
  Future<void> refreshTickets() async {
    return loadTickets(forceRefresh: true);
  }

  /// Aplicar datos confirmados sin depender de eventos realtime.
  /// Invalida lecturas que empezaron antes de la mutación. Las versiones de
  /// ticket, item y equipo se comprueban por separado al mezclar respuestas.
  Ticket? applyTicketJson(
    Map<String, dynamic> json, {
    required TicketCacheSession session,
    Ticket? fallback,
    bool invalidatePendingReads = true,
  }) {
    if (!isSessionCurrent(session)) return null;
    final id = json['id'].toString();
    final previous = ticketById(id) ?? fallback;
    final ticket = previous?.mergeServerJson(json) ?? Ticket.fromJson(json);
    if (invalidatePendingReads) _requestSequence++;
    final wasLoading = invalidatePendingReads && _isLoading;
    if (invalidatePendingReads) _isLoading = false;
    final index = _tickets.indexWhere((t) => t.id == id);
    if (index != -1 && _areTicketListsEqual([_tickets[index]], [ticket])) {
      if (wasLoading) notifyListeners();
      return _tickets[index];
    }
    if (index == -1) {
      _tickets = [..._tickets, ticket];
    } else {
      _tickets = [..._tickets]..[index] = ticket;
    }
    _error = null;
    _lastFetch = null;
    notifyListeners();
    return ticket;
  }

  /// El servidor anterior puede devolver un ticket escalar o solo un item.
  /// En ese caso obtenemos su detalle puntual, sin inventar estados/versiones.
  Future<Ticket?> applyMutationResponse(
    Ticket previous,
    Map<String, dynamic> response, {
    required TicketCacheSession session,
    ApiService? apiService,
  }) async {
    if (!isSessionCurrent(session)) return null;
    final raw = response['ticket'];
    final item = response['item'];
    final patch = raw is Map
        ? Map<String, dynamic>.from(raw)
        : <String, dynamic>{'id': previous.id};
    if (item is Map && (raw is! Map || raw['itemsEquipo'] is! List)) {
      final current = ticketById(previous.id) ?? previous;
      patch['itemsEquipo'] = [
        for (final cached in current.itemsEquipo)
          cached.id == item['id']
              ? Map<String, dynamic>.from(item)
              : {'id': cached.id, 'equipoId': cached.equipoId},
        if (!current.itemsEquipo.any((cached) => cached.id == item['id']))
          Map<String, dynamic>.from(item),
      ];
    }
    if (raw is Map || item is Map) {
      applyTicketJson(patch, fallback: previous, session: session);
    }
    final linkedFailure = response['falla'];
    if (linkedFailure is Map) {
      applyTicketJson(
        Map<String, dynamic>.from(linkedFailure),
        session: session,
      );
    }
    if (!isSessionCurrent(session)) return null;
    final hasItems =
        raw is Map &&
        raw['itemsEquipo'] is List &&
        (raw['itemsEquipo'] as List).every(
          (item) =>
              item['equipo'] is Map &&
              item['equipo']['estadoTecnico'] != null &&
              item['equipo']['version'] != null,
        );
    if (!hasItems) {
      final json = await (apiService ?? _apiService).getTicketById(previous.id);
      return applyTicketJson(json, fallback: previous, session: session);
    }
    return ticketById(previous.id);
  }

  Future<void> asignarTicket(String ticketId) async {
    final session = cacheSession;
    final response = await _apiService.asignarTicket(ticketId);
    if (!isSessionCurrent(session)) return;
    final raw = response['ticket'];
    final previous =
        ticketById(ticketId) ??
        (raw is Map ? Ticket.fromJson(Map<String, dynamic>.from(raw)) : null);
    if (previous != null) {
      await applyMutationResponse(previous, response, session: session);
    } else {
      await loadTickets(forceRefresh: true, silent: true);
    }
  }

  EquipmentInfo? equipmentById(int id) {
    EquipmentInfo? latest;
    for (final ticket in _tickets) {
      for (final item in ticket.itemsEquipo) {
        final equipment = item.equipo;
        if (equipment?.id == id &&
            (latest == null ||
                (equipment!.version ?? -1) > (latest.version ?? -1))) {
          latest = equipment;
        }
      }
    }
    return latest;
  }

  Ticket? ticketById(String id) =>
      _tickets.where((ticket) => ticket.id == id).firstOrNull;

  /// Limpiar cache de la sesión.
  void clearCache() {
    _cacheEpoch++;
    _cacheSession = TicketCacheSession._();
    _requestSequence++;
    _tickets = [];
    _isLoading = false;
    _realtimeAddedTickets = const [];
    _lastFetch = null;
    _error = null;
    notifyListeners();
  }

  /// Obtener un ticket por ID del cache
  Ticket? getTicketById(int id) {
    try {
      return _tickets.firstWhere((t) => t.id == id.toString());
    } catch (e) {
      return null;
    }
  }
}
