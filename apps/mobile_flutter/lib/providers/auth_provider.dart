import 'package:flutter/foundation.dart';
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
      notifyListeners();
      return true;
    } catch (e) {
      return false;
    }
  }
}
