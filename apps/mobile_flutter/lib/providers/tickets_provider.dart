import 'package:flutter/foundation.dart';
import '../models/ticket_model.dart';
import '../services/api_service.dart';

class TicketsProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();

  // Cache de tickets
  List<Ticket> _tickets = [];
  bool _isLoading = false;
  String? _error;
  DateTime? _lastFetch;

  // Duración del cache (5 minutos)
  final Duration _cacheDuration = const Duration(minutes: 5);

  // Getters
  List<Ticket> get tickets => _tickets;
  bool get isLoading => _isLoading;
  String? get error => _error;
  bool get hasCache => _tickets.isNotEmpty;
  bool get isCacheValid {
    if (_lastFetch == null) return false;
    return DateTime.now().difference(_lastFetch!) < _cacheDuration;
  }

  /// Cargar tickets (usa cache si es válido)
  Future<void> loadTickets({bool forceRefresh = false}) async {
    // Si el cache es válido y no se fuerza refresh, no hacer nada
    if (!forceRefresh && isCacheValid && _tickets.isNotEmpty) {
      print('📦 Usando cache de tickets (${_tickets.length} tickets)');
      return;
    }

    print('🔄 Cargando tickets desde el servidor...');
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final response = await _apiService.getAssignedTickets();
      _tickets = response.map((json) => Ticket.fromJson(json)).toList();
      _lastFetch = DateTime.now();
      _error = null;
      print('✅ Tickets cargados: ${_tickets.length}');
    } catch (e) {
      _error = e.toString();
      print('❌ Error al cargar tickets: $e');
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  /// Refrescar tickets (siempre recarga)
  Future<void> refreshTickets() async {
    return loadTickets(forceRefresh: true);
  }

  /// Asignar un ticket
  Future<void> asignarTicket(int ticketId) async {
    await _apiService.asignarTicket(ticketId);
    // Invalidar cache y recargar
    await refreshTickets();
  }

  /// Actualizar un ticket localmente (sin hacer request)
  void updateTicketLocally(Ticket updatedTicket) {
    final index = _tickets.indexWhere((t) => t.id == updatedTicket.id);
    if (index != -1) {
      _tickets[index] = updatedTicket;
      notifyListeners();
    }
  }

  /// Limpiar cache
  void clearCache() {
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
