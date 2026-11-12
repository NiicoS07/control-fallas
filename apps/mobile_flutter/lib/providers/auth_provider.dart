import 'package:flutter/foundation.dart';

import '../models/user_model.dart';
import '../services/api_service.dart';
import '../services/espacio_plano_service.dart';
import '../services/realtime_service.dart';
import '../services/session_closure_notice.dart';
import '../services/session_request_scope.dart';
import 'branding_provider.dart';

String _checkAuthDebugMessage(Object error) {
  var message = error.toString();
  message = message
      .replaceAll(RegExp(r'Bearer\s+[^\s,;]+', caseSensitive: false), 'Bearer [redactado]')
      .replaceAll(
        RegExp(r'(access[_-]?token|refresh[_-]?token|token)\s*[:=]\s*[^\s,;}]+', caseSensitive: false),
        '[credencial redactada]',
      )
      .replaceAll(
        RegExp(r'(authorization|cookie)\s*[:=]\s*[^\s,;}]+', caseSensitive: false),
        '[header redactado]',
      )
      .replaceAll(
        RegExp(r'(https?://[^\s?]+)\?[^\s]+', caseSensitive: false),
        r'$1',
      );
  final payloadStart = message.indexOf(RegExp(r'[\[{]'));
  if (payloadStart >= 0) {
    message = '${message.substring(0, payloadStart)}[contenido omitido]';
  }
  return message.length > 200 ? '${message.substring(0, 199)}…' : message;
}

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
  int _authOperation = 0;
  bool _disposed = false;
  SessionRequestScope? _sessionRequests;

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

  Future<T> _sessionRequest<T>(Future<T> Function() action) async {
    final scope = SessionRequestScope(timeout: _sessionValidationTimeout);
    _sessionRequests = scope;
    try {
      return await ApiService.withSessionRequestScope(
        scope,
        action,
      ).timeout(_sessionValidationTimeout);
    } finally {
      await scope.close();
      if (identical(_sessionRequests, scope)) _sessionRequests = null;
    }
  }

  /// Una operación cancelada por un cierre ya confirmado no debe reaccionar
  /// como ante un fallo transitorio: ese cierre publica el estado real y el
  /// motivo que el usuario tiene que ver, y un segundo `endSession()` aquí
  /// cambiaría el ciclo de vida y lo descartaría. `_sessionEpoch` solo avanza
  /// cuando alguien publica un estado de sesión nuevo, así que distingue
  /// «cancelada por el propio cierre» de una cancelación cualquiera (cambio de
  /// servidor, otra cuenta) que sí debe seguir su camino.
  Future<bool> _closureAlreadyPublished(int epoch) async {
    await _realtime.sessionClosureInProgress;
    return _sessionEpoch != epoch;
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

  Future<void> _closeAutomatically(
    String? reason,
    SessionClosureContext closure,
  ) async {
    final operation = _authOperation;
    if (!closure.isSameLifecycle() ||
        !_apiService.isCurrentSessionIdentity(closure.identity)) {
      return;
    }
    final receipt = await _apiService.deleteTokenIfCurrent(closure.identity);
    bool stillCurrent() =>
        !_disposed &&
        operation == _authOperation &&
        closure.isSameLifecycle() &&
        receipt != null &&
        _apiService.isCurrentSessionIdentity(receipt);
    if (!stillCurrent()) return;
    SessionClosureNotice? notice;
    try {
      notice = await SessionClosureNotice.record(
        reason,
        isCurrent: stillCurrent,
      );
    } catch (_) {
      /* Diagnostics cannot prevent a confirmed local closure. */
    }
    if (!stillCurrent()) return;
    _closureNotice = notice;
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
    } catch (error) {
      if (kDebugMode) {
        debugPrint(
          '[checkAuth] etapa=refreshBranding error=${error.runtimeType}: ${_checkAuthDebugMessage(error)}',
        );
      }
      // Nunca debe impedir que login/checkAuth terminen exitosamente.
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _authOperation++;
    _sessionRequests?.close();
    _realtime.setSessionRevokedHandler(null);
    super.dispose();
  }

  // Login
  Future<bool> login(String email, String password) async {
    final operation = ++_authOperation;
    final epoch = _sessionEpoch;
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      await _apiService.login(email, password);
      if (_disposed || operation != _authOperation) return false;

      // Obtener información del usuario
      final userResponse = await _apiService.getCurrentUser();
      if (_disposed || operation != _authOperation) return false;
      _user = User.fromJson(userResponse);
      await _realtime.startSession();
      if (_disposed || operation != _authOperation) return false;
      await _refreshBrandingSilently();
      if (_disposed || operation != _authOperation) return false;
      await dismissClosureNotice();
      if (_disposed || operation != _authOperation) return false;
      _sessionChecked = true;
      _connectionError = false;
      _sessionEpoch++;

      _isLoading = false;
      notifyListeners();
      return true;
    } catch (e) {
      if (_disposed || operation != _authOperation) return false;
      // A failed storage commit leaves no coherent credentials. Clear the
      // old account from the UI too, rather than keeping a mixed session.
      if (await _apiService.getToken() == null &&
          !await _closureAlreadyPublished(epoch)) {
        if (_disposed || operation != _authOperation) return false;
        _user = null;
        _sessionChecked = true;
        _connectionError = false;
        _sessionEpoch++;
        await _realtime.endSession(clearAccountData: true);
      }
      if (_disposed || operation != _authOperation) return false;
      _error = e.toString();
      _isLoading = false;
      notifyListeners();
      return false;
    }
  }

  // Logout
  Future<void> logout() async {
    final operation = ++_authOperation;
    await _sessionRequests?.close();
    try {
      try {
        await _apiService.waitForSessionRenewal().timeout(
          const Duration(seconds: 16),
        );
      } catch (_) {
        /* El cierre local no depende del servidor. */
      }
      if (_disposed || operation != _authOperation) return;
      try {
        await _apiService.revokePushDevice().timeout(
          const Duration(seconds: 5),
        );
      } catch (_) {
        /* Aun si falla push, intentar revocar la sesión. */
      }
      if (_disposed || operation != _authOperation) return;
      try {
        await _apiService.logoutRemote().timeout(const Duration(seconds: 5));
      } catch (_) {
        /* Sin red, siempre se limpia la sesión local. */
      }
    } finally {
      if (!_disposed && operation == _authOperation) {
        try {
          await _realtime.endSession(clearAccountData: true);
        } finally {
          if (!_disposed && operation == _authOperation) {
            await _apiService.deleteToken();
            if (!_disposed && operation == _authOperation) {
              await dismissClosureNotice();
              if (!_disposed && operation == _authOperation) {
                EspacioPlanoService.instance.limpiar();
                _user = null;
                _sessionChecked = true;
                _connectionError = false;
                _sessionEpoch++;
                notifyListeners();
              }
            }
          }
        }
      }
    }
  }

  // Verificar si hay sesión activa. Solo una respuesta 401/403 del servidor
  // (sesión realmente inválida/revocada) borra el token y manda al login --
  // sin red, timeout o un 5xx/502/503 de un proxy caído conservan el token
  // y dejan `hasConnectionError` en true para que la UI ofrezca reintentar
  // en vez de pedir credenciales de nuevo.
  Future<bool> checkAuth() async {
    final operation = ++_authOperation;
    final epoch = _sessionEpoch;
    bool current() => !_disposed && operation == _authOperation;
    var etapa = 'sessionClosureNotice';
    try {
      _closureNotice = await SessionClosureNotice.load();
      etapa = 'token';
      final token = await _apiService.getToken().timeout(_tokenReadTimeout);
      if (!current()) return false;
      if (token == null) {
        if (_user != null) _sessionEpoch++;
        _user = null;
        _sessionChecked = true;
        _connectionError = false;
        notifyListeners();
        return false;
      }

      etapa = 'captureSessionIdentity';
      final identity = await _apiService.captureSessionIdentity();
      if (!current()) return false;
      etapa = 'validateSession';
      var result = await _sessionRequest(_apiService.validateSession);
      if (!current()) return false;

      if (result == SessionValidationResult.invalid) {
        etapa = 'renew';
        final renewal = await _sessionRequest(_apiService.renewSession);
        if (!current()) return false;
        if (renewal == SessionRenewResult.revoked) {
          if (!current()) return false;
          await _realtime.closeConfirmedSession(
            _apiService.lastSessionRejectionCode,
            identity: _apiService.lastSessionRejectionIdentity ?? identity,
          );
          return false;
        }
        result = renewal == SessionRenewResult.renewed
            ? SessionValidationResult.valid
            : SessionValidationResult.retryableFailure;
      }

      if (result == SessionValidationResult.retryableFailure) {
        if (await _closureAlreadyPublished(epoch) || !current()) return false;
        await _realtime.endSession();
        if (!current()) return false;
        _sessionChecked = true;
        _connectionError = true;
        notifyListeners();
        return false;
      }

      etapa = 'getCurrentUser/User.fromJson';
      final userResponse = await _apiService.getCurrentUser();
      if (!current()) return false;
      _user = User.fromJson(userResponse);
      etapa = 'realtime.startSession';
      await _realtime.startSession();
      etapa = 'refreshBranding';
      await _refreshBrandingSilently();
      if (!current()) return false;
      _sessionChecked = true;
      _connectionError = false;

      notifyListeners();
      return true;
    } catch (e) {
      if (kDebugMode) {
        debugPrint(
          '[checkAuth] etapa=$etapa error=${e.runtimeType}: ${_checkAuthDebugMessage(e)}',
        );
      }
      if (!current()) return false;
      if (await _closureAlreadyPublished(epoch) || !current()) return false;
      // Sin red, timeout u otro fallo transitorio: se conserva el token
      // para reintentar, no se fuerza un nuevo login.
      await _realtime.endSession();
      if (!current()) return false;
      _sessionChecked = true;
      _connectionError = true;
      notifyListeners();
      return false;
    }
  }
}
