import 'package:flutter/foundation.dart';
import '../models/user_model.dart';
import '../services/api_service.dart';
import '../services/realtime_service.dart';

class AuthProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();
  User? _user;
  bool _isLoading = false;
  String? _error;
  bool _sessionChecked = false;
  int _sessionEpoch = 0;

  User? get user => _user;
  bool get isLoading => _isLoading;
  String? get error => _error;
  bool get isAuthenticated => _user != null;
  bool get sessionChecked => _sessionChecked;
  int get sessionEpoch => _sessionEpoch;

  AuthProvider() {
    RealtimeService.instance.setSessionRevokedHandler((reason) async {
      await _apiService.deleteToken();
      _user = null;
      _sessionChecked = true;
      _sessionEpoch++;
      _error = reason == 'TENANT_SUSPENDED' ? 'Institución no disponible' : null;
      notifyListeners();
    });
  }

  @override
  void dispose() {
    RealtimeService.instance.setSessionRevokedHandler(null);
    super.dispose();
  }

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
      await RealtimeService.instance.startSession();
      _sessionChecked = true;
      _sessionEpoch++;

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
    try {
      try {
        await _apiService.revokePushDevice();
        await _apiService.logoutRemote();
      } catch (_) {
        // Offline logout converge por lease expiry; siempre se limpia la sesión local.
      }
    } finally {
      await RealtimeService.instance.endSession();
      await _apiService.deleteToken();
      _user = null;
      _sessionChecked = true;
      _sessionEpoch++;
      notifyListeners();
    }
  }

  // Verificar si hay sesión activa
  Future<bool> checkAuth() async {
    try {
      final token = await _apiService.getToken().timeout(
        const Duration(seconds: 5),
      );
      if (token == null) {
        _sessionChecked = true;
        notifyListeners();
        return false;
      }
      if (!await _apiService
          .validateSession()
          .timeout(const Duration(seconds: 15))) {
        await RealtimeService.instance.endSession();
        await _apiService.deleteToken();
        _sessionChecked = true;
        notifyListeners();
        return false;
      }

      final userResponse = await _apiService.getCurrentUser();
      _user = User.fromJson(userResponse);
      await RealtimeService.instance.startSession();
      _sessionChecked = true;

      notifyListeners();
      return true;
    } catch (e) {
      await RealtimeService.instance.endSession();
      _sessionChecked = true;
      notifyListeners();
      return false;
    }
  }
}
