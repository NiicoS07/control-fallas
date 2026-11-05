import 'package:flutter/foundation.dart';
import '../models/user_model.dart';
import '../services/api_service.dart';
import '../services/espacio_plano_service.dart';
import '../services/realtime_service.dart';
import 'branding_provider.dart';

class AuthProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();
  // Ticket 8: opcional para no romper construcciones existentes de
  // AuthProvider() sin branding (tests, etc.) -- si es null, el fetch de
  // branding en login()/checkAuth() simplemente se omite.
  final BrandingProvider? _brandingProvider;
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
  // Snapshot cacheado disponible aunque la sesión haya sido revocada por
  // TENANT_SUSPENDED, para que la pantalla de error pueda mostrar el nombre
  // color de la institución en vez de caer al genérico.
  BrandingSnapshot? get cachedBranding => _brandingProvider?.snapshot;

  AuthProvider({BrandingProvider? brandingProvider})
    : _brandingProvider = brandingProvider {
    RealtimeService.instance.setSessionRevokedHandler((reason) async {
      await _apiService.deleteToken();
      _user = null;
      _sessionChecked = true;
      _sessionEpoch++;
      _error = reason == 'TENANT_SUSPENDED' ? 'Institución no disponible' : null;
      notifyListeners();
    });
  }

  /// Descarga el branding público de la institución cuya sesión acaba de
  /// abrirse/reanudarse. Nunca debe tumbar login/resume: cualquier error se
  /// traga aquí (BrandingProvider.refresh ya no lanza, pero se blinda por
  /// si acaso cambia en el futuro).
  Future<void> _refreshBrandingSilently() async {
    final brandingProvider = _brandingProvider;
    if (brandingProvider == null) return;
    try {
      final info = await _apiService.getUserInfo();
      final tenantSlug = info?['tenantSlug'] as String?;
      if (tenantSlug == null || tenantSlug.isEmpty) return;
      await brandingProvider.refresh(tenantSlug);
    } catch (_) {
      // Nunca debe impedir que login/checkAuth terminen exitosamente.
    }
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
      await _refreshBrandingSilently();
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
      // Los planos cacheados son de la sesión que se cierra: quien entre
      // después puede no tener permiso para verlos.
      EspacioPlanoService.instance.limpiar();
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
      await _refreshBrandingSilently();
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
