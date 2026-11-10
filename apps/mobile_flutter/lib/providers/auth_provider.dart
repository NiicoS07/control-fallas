import 'package:flutter/foundation.dart';

import '../models/user_model.dart';
import '../services/api_service.dart';
import '../services/espacio_plano_service.dart';
import '../services/realtime_service.dart';
import '../services/session_closure_notice.dart';
import 'branding_provider.dart';

class AuthProvider with ChangeNotifier {
  final ApiService _apiService;
  final RealtimeService _realtime;
  SessionClosureNotice? _closureNotice;
  SessionClosureNotice? get closureNotice => _closureNotice;
  // Ticket 8: opcional para no romper construcciones existentes de
  // AuthProvider() sin branding (tests, etc.) -- si es null, el fetch de
  // branding en login()/checkAuth() simplemente se omite.
  final BrandingProvider? _brandingProvider;
  final Duration _tokenReadTimeout;
  final Duration _sessionValidationTimeout;
  User? _user;
  bool _isLoading = false;
  String? _error;
  bool _sessionChecked = false;
  bool _connectionError = false;
  int _sessionEpoch = 0;

  User? get user => _user;
  bool get isLoading => _isLoading;
  String? get error => _error;
  bool get isAuthenticated => _user != null;
  bool get sessionChecked => _sessionChecked;
  int get sessionEpoch => _sessionEpoch;
  // El servidor no confirmó ni rechazó la sesión (sin red, timeout, 5xx de
  // un proxy caído): el token local se conserva y la UI debe ofrecer
  // reintentar, no mandar al login.
  bool get hasConnectionError => _connectionError;
  // Snapshot cacheado disponible aunque la sesión haya sido revocada por
  // TENANT_SUSPENDED, para que la pantalla de error pueda mostrar el nombre
  // color de la institución en vez de caer al genérico.
  BrandingSnapshot? get cachedBranding => _brandingProvider?.snapshot;

  AuthProvider({
    BrandingProvider? brandingProvider,
    ApiService? apiService,
    RealtimeService? realtimeService,
    Duration tokenReadTimeout = const Duration(seconds: 5),
    Duration sessionValidationTimeout = const Duration(seconds: 15),
  }) : _brandingProvider = brandingProvider,
       _apiService = apiService ?? ApiService(),
       _realtime = realtimeService ?? RealtimeService.instance,
       _tokenReadTimeout = tokenReadTimeout,
       _sessionValidationTimeout = sessionValidationTimeout {
    _realtime.setSessionRevokedHandler(_closeAutomatically);
  }

  Future<void> loadClosureNotice() async {
    _closureNotice = await SessionClosureNotice.load();
    notifyListeners();
  }

  Future<void> dismissClosureNotice() async {
    await SessionClosureNotice.clear();
    _closureNotice = null;
    notifyListeners();
  }

  Future<void> _closeAutomatically(String? reason) async {
    try {
      _closureNotice = await SessionClosureNotice.record(reason);
    } catch (_) {
      /* Un diagnóstico no debe impedir la revocación. */
    }
    await _apiService.deleteToken();
    _user = null;
    _sessionChecked = true;
    _connectionError = false;
    _sessionEpoch++;
    _error = reason == 'TENANT_SUSPENDED' ? 'Institución no disponible' : null;
    notifyListeners();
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
    _realtime.setSessionRevokedHandler(null);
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
      await _realtime.startSession();
      await _refreshBrandingSilently();
      await dismissClosureNotice();
      _sessionChecked = true;
      _connectionError = false;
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
        await _apiService.waitForSessionRenewal().timeout(
          const Duration(seconds: 16),
        );
      } catch (_) {
        /* El cierre local no depende del servidor. */
      }
      try {
        await _apiService.revokePushDevice().timeout(
          const Duration(seconds: 5),
        );
      } catch (_) {
        /* Aun si falla push, intentar revocar la sesión. */
      }
      try {
        await _apiService.logoutRemote().timeout(const Duration(seconds: 5));
      } catch (_) {
        /* Sin red, siempre se limpia la sesión local. */
      }
    } finally {
      try {
        await _realtime.endSession();
      } finally {
        await _apiService.deleteToken();
        await dismissClosureNotice();
        EspacioPlanoService.instance.limpiar();
        _user = null;
        _sessionChecked = true;
        _connectionError = false;
        _sessionEpoch++;
        notifyListeners();
      }
    }
  }

  // Verificar si hay sesión activa. Solo una respuesta 401/403 del servidor
  // (sesión realmente inválida/revocada) borra el token y manda al login --
  // sin red, timeout o un 5xx/502/503 de un proxy caído conservan el token
  // y dejan `hasConnectionError` en true para que la UI ofrezca reintentar
  // en vez de pedir credenciales de nuevo.
  Future<bool> checkAuth() async {
    try {
      _closureNotice = await SessionClosureNotice.load();
      final token = await _apiService.getToken().timeout(_tokenReadTimeout);
      if (token == null) {
        _sessionChecked = true;
        _connectionError = false;
        notifyListeners();
        return false;
      }

      var result = await _apiService.validateSession().timeout(
        _sessionValidationTimeout,
      );

      if (result == SessionValidationResult.invalid) {
        final renewal = await _apiService.renewSession().timeout(
          _sessionValidationTimeout,
        );
        if (renewal == SessionRenewResult.revoked) {
          try {
            await _realtime.endSession();
          } finally {
            await _closeAutomatically(_apiService.lastSessionRejectionCode);
          }
          return false;
        }
        result = renewal == SessionRenewResult.renewed
            ? SessionValidationResult.valid
            : SessionValidationResult.retryableFailure;
      }

      if (result == SessionValidationResult.retryableFailure) {
        await _realtime.endSession();
        _sessionChecked = true;
        _connectionError = true;
        notifyListeners();
        return false;
      }

      final userResponse = await _apiService.getCurrentUser();
      _user = User.fromJson(userResponse);
      await _realtime.startSession();
      await _refreshBrandingSilently();
      _sessionChecked = true;
      _connectionError = false;

      notifyListeners();
      return true;
    } catch (e) {
      // Sin red, timeout u otro fallo transitorio: se conserva el token
      // para reintentar, no se fuerza un nuevo login.
      await _realtime.endSession();
      _sessionChecked = true;
      _connectionError = true;
      notifyListeners();
      return false;
    }
  }
}
