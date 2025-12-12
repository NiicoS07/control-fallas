import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:firebase_database/firebase_database.dart';
import '../models/ticket_model.dart';
import '../services/api_service.dart';
import '../services/notification_service.dart';

class TicketsProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();
  final NotificationService _notificationService = NotificationService();
  Timer? _pollingTimer;
  StreamSubscription<DatabaseEvent>? _firebaseSubscription;

  // Cache de tickets
  List<Ticket> _tickets = [];
  bool _isLoading = false;
  String? _error;
  DateTime? _lastFetch;

  // Configuración de cache y polling
  final Duration _cacheDuration = const Duration(minutes: 2);
  final Duration _pollingInterval = const Duration(seconds: 30);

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
  TicketsProvider() {
    // No iniciamos polling automáticamente para evitar consumo innecesario
    // Se debe llamar a startPolling() cuando la app esté activa
    _setupFirebaseListener();
    _setupNotificationListener();
  }

  @override
  void dispose() {
    stopPolling();
    _firebaseSubscription?.cancel();
    _notificationService.clearOnNewTicketCallback();
    super.dispose();
  }

  // Configurar listener de notificaciones para nuevos tickets
  void _setupNotificationListener() {
    _notificationService.setOnNewTicketCallback(() {
      // Cuando llega una notificación de nuevo ticket, recargar silenciosamente
      loadTickets(forceRefresh: true, silent: true);
    });
  }

  // Configurar listener de Firebase para eventos en tiempo real
  void _setupFirebaseListener() {
    try {
      final database = FirebaseDatabase.instance;
      final ref = database.ref('tickets-updated');

      _firebaseSubscription = ref.onValue.listen((event) {
        final data = event.snapshot.value as Map<dynamic, dynamic>?;
        if (data != null) {
          final type = data['type'];

          // Cualquier evento relacionado con tickets debe actualizar
          if (type == 'ticket-created' ||
              type == 'ticket-updated' ||
              type == 'ticket-assigned' ||
              type == 'ticket-released' ||
              type == 'ticket-reopened' ||
              type == 'ticket-closed' ||
              type == 'ticket-repair-started' ||
              type == 'ticket-repaired' ||
              type == 'ticket-cancelled') {
            // Recargar tickets silenciosamente sin mostrar loading
            loadTickets(forceRefresh: true, silent: true);
          }
        }
      });
    } catch (e) {
      // Continuar sin tiempo real si Firebase no está disponible
    }
  }

  // Iniciar polling de datos
  void startPolling() {
    stopPolling(); // Detener anterior si existe
    _pollingTimer = Timer.periodic(_pollingInterval, (_) {
      loadTickets(forceRefresh: true, silent: true);
    });
  }

  // Detener polling
  void stopPolling() {
    if (_pollingTimer != null) {
      _pollingTimer!.cancel();
      _pollingTimer = null;
    }
  }

  // Getters filtrados
  List<Ticket> get availableTickets {
    return _tickets.where((t) => 
      t.estado == 'PENDIENTE' && t.asignado == null
    ).toList();
  }

  List<Ticket> get myTickets {
    // Filtramos tickets asignados al usuario o que ya están siendo trabajados
    // Asumimos que la API devuelve los tickets relevantes
    return _tickets.where((t) => 
      t.asignado != null || 
      ['EN_REVISION', 'REPARADO', 'CERRADO'].contains(t.estado)
    ).toList();
  }

  /// Cargar tickets (usa cache si es válido)
  /// [forceRefresh] fuerza la recarga desde el servidor
  /// [silent] si es true, no muestra indicador de carga (útil para polling)
  Future<void> loadTickets({bool forceRefresh = false, bool silent = false}) async {
    // Si el cache es válido y no se fuerza refresh, no hacer nada
    if (!forceRefresh && isCacheValid && _tickets.isNotEmpty) {
      return;
    }

    if (!silent) {
      _isLoading = true;
      _error = null;
      notifyListeners();
    }

    try {
      final response = await _apiService.getAssignedTickets();
      final newTickets = response.map((json) => Ticket.fromJson(json)).toList();
      
      // Verificar si hubo cambios reales antes de notificar
      if (!_areTicketListsEqual(_tickets, newTickets)) {
        _tickets = newTickets;
        _lastFetch = DateTime.now();
        _error = null;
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
          t1.asignado != t2.asignado ||
          t1.fechaCreacion != t2.fechaCreacion ||
          t1.fechaCierre != t2.fechaCierre) {
        return false;
      }
    }

    return true;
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

  /// Limpiar cache y detener polling
  void clearCache() {
    stopPolling();
    _tickets = [];
    _lastFetch = null;
    _error = null;
    notifyListeners();
  }

  /// Obtener un ticket por ID del cache
  Ticket? getTicketById(int id) {
    try {
      return _tickets.firstWhere((t) => t.id == id);
    } catch (e) {
      return null;
    }
  }
}
