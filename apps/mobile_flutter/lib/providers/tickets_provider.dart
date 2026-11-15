import 'package:flutter/foundation.dart';
import '../models/ticket_model.dart';
import '../services/api_service.dart';
import '../services/notification_service.dart';
import '../utils/ticket_list_predicates.dart';
import '../services/realtime_service.dart';
import '../tickets/estados.dart';

class TicketsProvider with ChangeNotifier {
  final ApiService _apiService;
  final NotificationService _notificationService = NotificationService();

  // Cache de tickets
  List<Ticket> _tickets = [];
  bool _isLoading = false;
  String? _error;
  DateTime? _lastFetch;
  int _cacheEpoch = 0;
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
  TicketsProvider({ApiService? apiService}) : _apiService = apiService ?? ApiService() {
    _setupNotificationListener();
    RealtimeService.instance.registerInvalidator('tickets', (
      queryKeys,
      dirtyAll,
    ) async {
      if (dirtyAll ||
          queryKeys.any(
            (key) => key.contains(':tickets:') ||
                key.contains(':ticket:') ||
                key.contains(':equipment:'),
          )) {
        await loadTickets(forceRefresh: true, silent: true, countRealtimeNew: true);
      }
    });
    RealtimeService.instance.registerCacheClearer('tickets', (isCurrent) async {
      if (isCurrent()) clearCache();
    });
  }

  @override
  void dispose() {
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
      final newTickets = response.map((json) => Ticket.fromJson(json)).toList();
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
      _error = e.toString();
      // Si falla en modo silencioso, no notificamos error para no interrumpir UI
      if (!silent) {
        notifyListeners();
      }
    } finally {
      if (!silent) {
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
      if (t1!.estado != t2.estado ||
          t1.version != t2.version ||
          t1.asignado?.id != t2.asignado?.id ||
          t1.mantencionProgramada != t2.mantencionProgramada ||
          t1.tipo != t2.tipo ||
          t1.fechaCreacion != t2.fechaCreacion ||
          t1.fechaCierre != t2.fechaCierre ||
          !_sameItems(t1.itemsEquipo, t2.itemsEquipo)) {
        return false;
      }
    }

    return true;
  }

  bool _sameItems(List<TicketEquipmentItem> previous, List<TicketEquipmentItem> next) {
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
          old.equipo?.estadoTecnico == item.equipo?.estadoTecnico &&
          old.equipo?.estadoOperativo == item.equipo?.estadoOperativo;
    });
  }

  /// Refrescar tickets (siempre recarga)
  Future<void> refreshTickets() async {
    return loadTickets(forceRefresh: true);
  }

  /// Asignar un ticket
  Future<void> asignarTicket(String ticketId) async {
    await _apiService.asignarTicket(ticketId);
    // Invalidar cache y recargar inmediatamente
    await refreshTickets();
  }

  /// Actualizar un ticket localmente (optimista)
  void updateTicketLocally(Ticket updatedTicket) {
    final index = _tickets.indexWhere((t) => t.id == updatedTicket.id);
    if (index != -1) {
      _tickets[index] = updatedTicket;
      notifyListeners();
    }
  }

  /// Limpiar cache de la sesión.
  void clearCache() {
    _cacheEpoch++;
    _requestSequence++;
    _tickets = [];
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
