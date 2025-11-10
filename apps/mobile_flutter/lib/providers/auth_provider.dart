import 'package:flutter/foundation.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import '../models/user_model.dart';
import '../services/api_service.dart';

class AuthProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();
  User? _user;
  bool _isLoading = false;
  String? _error;

  User? get user => _user;
  bool get isLoading => _isLoading;
  String? get error => _error;
  bool get isAuthenticated => _user != null;

  // Login
  Future<bool> login(String email, String password) async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      await _apiService.login(email, password);

      // Obtener información del usuario
      final userResponse = await _apiService.getCurrentUser();
      _user = User.fromJson(userResponse);

      // Suscribirse a los topics de Firebase para notificaciones
      try {
        final userId = _user!.id;
        final topicPersonalizado = 'user-$userId';

        // Topic general para todos los técnicos
        await FirebaseMessaging.instance.subscribeToTopic('soporte-tickets');
        print('✅ Suscrito al topic "soporte-tickets"');

        // Topic personalizado para este usuario (para mensajes directos)
        await FirebaseMessaging.instance.subscribeToTopic(topicPersonalizado);
        print('✅ Suscrito al topic personalizado "$topicPersonalizado"');
        print('🔔 IMPORTANTE: Este usuario debería recibir notificaciones en el topic: $topicPersonalizado');
        print('🆔 User ID: $userId');
      } catch (e) {
        print('⚠️ Error al suscribirse a topics: $e');
      }

      _isLoading = false;
      notifyListeners();
      return true;
    } catch (e) {
      _error = e.toString();
      _isLoading = false;
      notifyListeners();
      return false;
    }
  }

  // Logout
  Future<void> logout() async {
    // Desuscribirse de los topics de Firebase
    try {
      // Topic general
      await FirebaseMessaging.instance.unsubscribeFromTopic('soporte-tickets');
      print('✅ Desuscrito del topic "soporte-tickets"');

      // Topic personalizado
      if (_user != null) {
        await FirebaseMessaging.instance.unsubscribeFromTopic('user-${_user!.id}');
        print('✅ Desuscrito del topic personalizado "user-${_user!.id}"');
      }
    } catch (e) {
      print('⚠️ Error al desuscribirse de topics: $e');
    }

    await _apiService.deleteToken();
    _user = null;
    notifyListeners();
  }

  // Verificar si hay sesión activa
  Future<bool> checkAuth() async {
    try {
      final token = await _apiService.getToken();
      if (token == null) return false;

      final userResponse = await _apiService.getCurrentUser();
      _user = User.fromJson(userResponse);

      // Suscribirse a los topics de Firebase si ya estaba autenticado
      try {
        final userId = _user!.id;
        final topicPersonalizado = 'user-$userId';

        // Topic general
        await FirebaseMessaging.instance.subscribeToTopic('soporte-tickets');
        print('✅ Suscrito al topic "soporte-tickets"');

        // Topic personalizado
        await FirebaseMessaging.instance.subscribeToTopic(topicPersonalizado);
        print('✅ Suscrito al topic personalizado "$topicPersonalizado"');
        print('🔔 IMPORTANTE: Este usuario debería recibir notificaciones en el topic: $topicPersonalizado');
        print('🆔 User ID: $userId');
      } catch (e) {
        print('⚠️ Error al suscribirse a topics: $e');
      }

      notifyListeners();
      return true;
    } catch (e) {
      return false;
    }
  }
}
