import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'package:flutter/foundation.dart'
    show defaultTargetPlatform, TargetPlatform, debugPrint, kDebugMode;
import 'package:http/http.dart' as http;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'session_request_scope.dart';
import '../models/equipment_model.dart' show Equipment;
import '../models/ticket_model.dart' show CategoriaMantencion;

bool isExpectedPushAudience(
  Map<String, dynamic> data, {
  required String installationId,
  required int generation,
}) {
  return data['installationId']?.toString() == installationId &&
      int.tryParse('${data['generation'] ?? ''}') == generation;
}

enum SessionRenewResult { renewed, revoked, retryableFailure }

/// Resultado de `validateSession()`. Solo `invalid` (401/403: el servidor
/// confirmó que la sesión ya no sirve) debe borrar el token local --
/// cualquier otro status (502/503/504 de un proxy caído, 500) es un fallo
/// transitorio del servidor, no una sesión inválida, y debe conservarlo.
enum SessionValidationResult { valid, invalid, retryableFailure }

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

String _debugUrlWithoutQuery(Uri uri) => Uri(
  scheme: uri.scheme,
  host: uri.host,
  port: uri.hasPort ? uri.port : null,
  path: uri.path,
).toString();

/// Resultado de una consulta al endpoint público de branding (ticket 8).
/// `notModified` es true cuando el backend respondió 304 (el ETag cacheado
/// sigue vigente) -- en ese caso `data` viene null y el llamador debe
/// conservar el snapshot que ya tenía persistido.
class BrandingFetchResult {
  final bool notModified;
  final Map<String, dynamic>? data;
  final String? etag;

  const BrandingFetchResult({required this.notModified, this.data, this.etag});
}

/// Un error que el servidor contestó con su envoltorio `{error:{code,
/// message, details}}`. Lo necesita el flujo de reparar un equipo del
/// ticket: la pantalla tiene que distinguir "el código no es de este equipo"
/// (400) de "este equipo ya no admite iniciar reparación" (409) para decirlo
/// en español, y eso no se puede sacar de un `Exception` con el texto
/// aplanado.
class ApiException implements Exception {
  final int statusCode;
  final String? code;
  final String message;
  final Map<String, dynamic>? details;

  const ApiException({
    required this.statusCode,
    required this.message,
    this.code,
    this.details,
  });

  /// Solo el mensaje: `ErrorMapper` y los `catch` que ya existían siguen
  /// mostrando algo legible sin saber de esta clase.
  @override
  String toString() => message;
}

/// Identity captured in memory; never persisted or logged.
class _SessionStorageFailure implements Exception {
  _SessionStorageFailure(this.identity);
  final AuthSessionIdentity? identity;
  @override
  String toString() => 'No se pudo guardar la sesión en este dispositivo. Vuelve a iniciar sesión.';
}

class AuthSessionIdentity {
  AuthSessionIdentity(this.generation, this.origin, this.token);
  final int generation;
  final String origin;
  final String? token;
}

class ApiService {
  final http.Client? _pushHttpClient;

  ApiService({http.Client? pushHttpClient})
    : _pushHttpClient = pushHttpClient;

  // Mutable: el usuario puede cambiar de servidor desde el login
  // (ver `ServerConfig`). El valor inicial es el de compilación.
  static String _publicOrigin = const String.fromEnvironment(
    'CF_API_ORIGIN',
    defaultValue: 'https://control-fallas.dev',
  );
  static final _serverChanges = StreamController<void>.broadcast(sync: true);
  static Stream<void> get serverChanges => _serverChanges.stream;
  // Login/manual credential replacement and local logout are cache boundaries.
  // Renewing credentials for the same account is deliberately not one.
  static final _accountChanges = StreamController<void>.broadcast(sync: true);
  static Stream<void> get accountChanges => _accountChanges.stream;
  static String get publicOrigin => _publicOrigin;
  static set publicOrigin(String value) {
    if (_publicOrigin == value) return;
    _publicOrigin = value;
    unawaited(cancelSessionRequests());
    _authGeneration++;
    if (_sessionMutationsPending > 0) _sessionCleared = true;
    _serverChanges.add(null);
  }
  static String get baseUrl => '$publicOrigin/api';
  // Todas las instancias comparten el mismo secure storage.
  static Future<SessionRenewResult>? _renewInFlight;
  Future<void> waitForSessionRenewal() async { await _renewInFlight; }
  static String? _lastSessionRejectionCode;
  static AuthSessionIdentity? _lastSessionRejectionIdentity;
  AuthSessionIdentity? get lastSessionRejectionIdentity => _lastSessionRejectionIdentity;
  String? get lastSessionRejectionCode => _lastSessionRejectionCode;
  static int _authGeneration = 0;
  static bool _sessionCleared = false;
  static int _sessionMutationsPending = 0;
  static Future<void>? _sessionStorageQueue;
  static Future<void> _pushQueue = Future<void>.value();
  final FlutterSecureStorage _storage = const FlutterSecureStorage();
  String? _realtimeEtag;
  Map<String, dynamic>? _realtimeConfigCache;
  DateTime? _realtimeConfigFetchedAt;

  static final Object _sessionRequestZone = Object();
  static final Map<SessionRequestScope, int> _activeSessionRequests = {};
  static Future<T> withSessionRequestScope<T>(SessionRequestScope scope, Future<T> Function() action) =>
      runZoned(action, zoneValues: {_sessionRequestZone: scope});

  static Future<void> cancelSessionRequests() => Future.wait(
    _activeSessionRequests.keys.toList().map((scope) => scope.close()),
  ).then((_) {});

  Future<http.Response> _sessionRequest(String method, Uri uri, {
    required Map<String, String> headers, String? body,
  }) async {
    final inherited = Zone.current[_sessionRequestZone] as SessionRequestScope?;
    final scope = inherited ?? SessionRequestScope();
    _activeSessionRequests.update(scope, (count) => count + 1, ifAbsent: () => 1);
    try { return await scope.send(method, uri, headers: headers, body: body); }
    finally {
      final count = (_activeSessionRequests[scope] ?? 1) - 1;
      if (count == 0) { _activeSessionRequests.remove(scope); }
      else { _activeSessionRequests[scope] = count; }
      if (inherited == null) await scope.close();
    }
  }

  // La API responde `{data, meta}`; las pantallas consumen solo `data`.
  dynamic _unwrap(String body) {
    final decoded = jsonDecode(body);
    return decoded is Map && decoded.containsKey('data') && decoded.containsKey('meta')
        ? decoded['data']
        : decoded;
  }

  String _idempotencyKey() {
    final random = Random.secure();
    final bytes = List<int>.generate(16, (_) => random.nextInt(256));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    final hex = bytes
        .map((value) => value.toRadixString(16).padLeft(2, '0'))
        .join();
    return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
  }

  Future<T> _withSessionStorageLock<T>(Future<T> Function() action) {
    _sessionMutationsPending++;
    final previous = _sessionStorageQueue;
    final operation = (previous == null ? action() : previous.then<T>((_) => action()))
        .whenComplete(() { _sessionMutationsPending--; });
    late final Future<void> barrier;
    barrier = operation.then<void>((_) {}, onError: (_, __) {}).whenComplete(() {
      if (identical(_sessionStorageQueue, barrier)) _sessionStorageQueue = null;
    });
    _sessionStorageQueue = barrier;
    return operation;
  }

  bool _sessionMutationIsCurrent(int generation, String origin) =>
      generation == _authGeneration && origin == publicOrigin;

  Future<AuthSessionIdentity?> captureSessionIdentity() async {
    final generation = _authGeneration;
    final origin = publicOrigin;
    final token = await getToken();
    return _sessionMutationIsCurrent(generation, origin)
        ? AuthSessionIdentity(generation, origin, token) : null;
  }

  bool isCurrentSessionIdentity(AuthSessionIdentity identity) =>
      _sessionMutationIsCurrent(identity.generation, identity.origin);

  Future<AuthSessionIdentity?> deleteTokenIfCurrent(AuthSessionIdentity identity) async {
    if (!isCurrentSessionIdentity(identity) || await getToken() != identity.token ||
        !isCurrentSessionIdentity(identity)) { return null; }
    final deleting = deleteToken();
    final receipt = AuthSessionIdentity(_authGeneration, publicOrigin, null);
    try { await deleting; }
    catch (_) { /* The local generation is already invalidated; the queued fence retries native cleanup. */ }
    return isCurrentSessionIdentity(receipt) ? receipt : null;
  }

  Future<void> _deleteNativeSession() async {
    try { await _storage.delete(key: 'auth_token'); }
    finally {
      await _storage.delete(key: 'user_info');
      await _storage.delete(key: 'auth_renew_idempotency');
    }
  }

  // Reads never expose a native write belonging to an invalidated operation.
  Future<String?> getToken() async {
    if (_sessionCleared) return null;
    final generation = _authGeneration;
    final storageQueue = _sessionStorageQueue;
    if (storageQueue != null) await storageQueue;
    if (_sessionCleared || generation != _authGeneration) return null;
    final token = await _storage.read(key: 'auth_token');
    return !_sessionCleared && generation == _authGeneration ? token : null;
  }

  Future<void> saveToken(String token) {
    unawaited(cancelSessionRequests());
    final generation = ++_authGeneration;
    _accountChanges.add(null);
    final origin = publicOrigin;
    _lastSessionRejectionCode = null;
    _lastSessionRejectionIdentity = null;
    return _withSessionStorageLock(() async {
      if (!_sessionMutationIsCurrent(generation, origin)) return;
      await _storage.write(key: 'auth_token', value: token);
      if (!_sessionMutationIsCurrent(generation, origin)) {
        // iOS may finish a native write AFTER a concurrent delete. Clean it
        // inside the queue before a newer login can perform its own write.
        await _deleteNativeSession();
        return;
      }
      _sessionCleared = false;
      await _storage.delete(key: 'auth_renew_idempotency');
    });
  }

  Future<bool> _commitSession({
    required String token,
    required Map<String, dynamic> info,
    required int expectedGeneration,
    required String origin,
    bool replacesAccount = false,
  }) {
    if (!_sessionMutationIsCurrent(expectedGeneration, origin)) return Future.value(false);
    unawaited(cancelSessionRequests());
    final generation = ++_authGeneration;
    if (replacesAccount) _accountChanges.add(null);
    return _withSessionStorageLock(() async {
      if (!_sessionMutationIsCurrent(generation, origin)) return false;
      try {
        await _storage.write(key: 'auth_token', value: token);
        if (!_sessionMutationIsCurrent(generation, origin)) {
          await _deleteNativeSession();
          return false;
        }
        await _storage.write(key: 'user_info', value: jsonEncode(info));
        if (!_sessionMutationIsCurrent(generation, origin)) {
          await _deleteNativeSession();
          return false;
        }
        _sessionCleared = false;
        await _storage.delete(key: 'auth_renew_idempotency');
        _lastSessionRejectionCode = null;
        _lastSessionRejectionIdentity = null;
        return true;
      } catch (_) {
        // The pair is a single commit. Never expose S3 with S1's account
        // metadata after either native write fails. Newer writes are still
        // queued behind this cleanup, so do not invalidate their generation.
        AuthSessionIdentity? invalidatedIdentity;
        if (_sessionMutationIsCurrent(generation, origin)) {
          unawaited(cancelSessionRequests());
          _authGeneration++;
          _sessionCleared = true;
          _accountChanges.add(null);
          invalidatedIdentity = AuthSessionIdentity(_authGeneration, origin, null);
        }
        try { await _deleteNativeSession(); }
        catch (_) { /* Logical invalidation still prevents exposing a partial pair. */ }
        throw _SessionStorageFailure(invalidatedIdentity);
      }
    });
  }

  Future<String> getInstallationId() async {
    final existing = await _storage.read(key: 'installation_id');
    if (existing != null) return existing;
    final created = _idempotencyKey();
    await _storage.write(key: 'installation_id', value: created);
    return created;
  }

  Future<void> saveUserInfo(Map<String, dynamic> user) {
    final generation = _authGeneration;
    final origin = publicOrigin;
    return _withSessionStorageLock(() async {
      if (_sessionCleared || !_sessionMutationIsCurrent(generation, origin)) return;
      await _storage.write(key: 'user_info', value: jsonEncode(user));
      if (!_sessionMutationIsCurrent(generation, origin)) await _deleteNativeSession();
    });
  }

  Future<Map<String, dynamic>?> getUserInfo() async {
    if (_sessionCleared) return null;
    final generation = _authGeneration;
    final storageQueue = _sessionStorageQueue;
    if (storageQueue != null) await storageQueue;
    if (_sessionCleared || generation != _authGeneration) return null;
    final userJson = await _storage.read(key: 'user_info');
    if (_sessionCleared || generation != _authGeneration || userJson == null) return null;
    return jsonDecode(userJson);
  }

  Future<void> deleteToken() {
    unawaited(cancelSessionRequests());
    _authGeneration++;
    _sessionCleared = true;
    _accountChanges.add(null);
    // Do not wait for a stuck native write to finish before allowing local
    // logout. Eager deletion clears current bytes; the queued fence waits
    // for it and clears again after all older writes. Later logins cannot
    // write until this fence finishes, so an old delete cannot erase them.
    final deletion = _deleteNativeSession();
    final fence = _withSessionStorageLock(() async {
      try { await deletion; }
      finally { await _deleteNativeSession(); }
    });
    unawaited(fence.catchError((Object _, StackTrace __) {}));
    return deletion;
  }

  // Headers con autenticación
  Future<Map<String, String>> _getHeaders() async {
    final token = await getToken();
    return {
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token',
    };
  }

  // Login
  Future<Map<String, dynamic>> login(String email, String password) async {
    final generation = _authGeneration;
    final origin = publicOrigin;
    try {
      final response = await _sessionRequest('POST',
        Uri.parse('$origin/api/auth/custom-login'),
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': _idempotencyKey(),
        },
        body: jsonEncode({'email': email, 'password': password}),
      );

      if (response.statusCode == 200) {
        final envelope = jsonDecode(response.body) as Map<String, dynamic>;
        final data = envelope['data'] as Map<String, dynamic>;
        final session = data['session'] as Map<String, dynamic>;

        final user = data['user'] as Map<String, dynamic>?;
        final committed = await _commitSession(token: session['accessToken'] as String,
          expectedGeneration: generation, origin: origin,
          replacesAccount: true, info: {
          'id': session['principalId'],
          'email': user?['email'] ?? email,
          'nombre': user?['nombre'],
          'apellido': user?['apellido'],
          'rol': data['role'],
          'role': data['role'],
          'tenantSlug': data['tenantSlug'],
          'authEpoch': session['authEpoch'],
          'sessionId': session['sessionId'],
          'expiresAt': session['expiresAt'],
        });
        if (!committed) throw Exception('La sesión cambió durante el inicio de sesión');
        return data;
      } else {
        final errorData = jsonDecode(response.body);
        throw Exception(
          errorData['error']?['message'] ??
              'Error de autenticación: ${response.statusCode}',
        );
      }
    } catch (e) {
      throw Exception('Error al iniciar sesión: $e');
    }
  }

  Future<Map<String, dynamic>> getRealtimeConfig() async {
    final uri = Uri.parse('$publicOrigin/realtime/config');
    try {
      // Nginx proxies this path straight to the realtime worker, unlike the
      // rest of the API which lives under /api — it is not under baseUrl.
      final response = await http.get(
        uri,
        headers: {
          ...await _getHeaders(),
          if (_realtimeEtag != null) 'If-None-Match': _realtimeEtag!,
        },
      );
      if (response.statusCode == 304 && _realtimeConfigCache != null) {
        _realtimeConfigFetchedAt = DateTime.now().toUtc();
        return {..._realtimeConfigCache!, '_notModified': true};
      }
      if (response.statusCode != 200)
        throw Exception('Realtime config ${response.statusCode}');
      final decoded = jsonDecode(response.body);
      final config = Map<String, dynamic>.from(
        decoded is Map && decoded['data'] is Map ? decoded['data'] : decoded,
      );
      _realtimeEtag = response.headers['etag'];
      _realtimeConfigCache = config;
      _realtimeConfigFetchedAt = DateTime.now().toUtc();
      return Map<String, dynamic>.from(config);
    } catch (error) {
      if (kDebugMode) {
        debugPrint(
          '[checkAuth] getRealtimeConfig error=${error.runtimeType}: ${_checkAuthDebugMessage(error)} url=${_debugUrlWithoutQuery(uri)}',
        );
      }
      final fetchedAt = _realtimeConfigFetchedAt;
      if (_realtimeConfigCache != null &&
          fetchedAt != null &&
          DateTime.now().toUtc().difference(fetchedAt) <=
              const Duration(minutes: 5)) {
        return {..._realtimeConfigCache!, '_notModified': true};
      }
      rethrow;
    }
  }

  Future<SessionValidationResult> validateSession() async {
    await waitForSessionRenewal();
    final response = await _sessionRequest('GET',
      Uri.parse('$baseUrl/auth/session-state'),
      headers: await _getHeaders(),
    );
    if (response.statusCode == 200) return SessionValidationResult.valid;
    if (response.statusCode == 401 || response.statusCode == 403) {
      _lastSessionRejectionCode = _sessionErrorCode(response.body);
      return SessionValidationResult.invalid;
    }
    // 5xx, 404 de un proxy mal configurado, etc.: no sabemos si la sesión
    // sigue vigente, así que no se trata como inválida.
    if (kDebugMode) {
      debugPrint('[checkAuth] session-state respondió ${response.statusCode}');
    }
    return SessionValidationResult.retryableFailure;
  }

  String? _sessionErrorCode(String body) {
    try { return (jsonDecode(body)['error']['code']) as String?; }
    catch (_) { return null; }
  }

  Future<SessionRenewResult> renewSession() {
    final pending = _renewInFlight;
    if (pending != null) return pending;
    final operation = _renewSession();
    _renewInFlight = operation.whenComplete(() { _renewInFlight = null; });
    return _renewInFlight!;
  }

  Future<SessionRenewResult> _renewSession() async {
    final generation = _authGeneration;
    final origin = publicOrigin;
    try {
      final token = await getToken();
      if (token == null) return SessionRenewResult.retryableFailure;
      // Conservar la clave en Keychain/Keystore hasta confirmar el par nuevo.
      // Si iOS suspende la app tras el commit del servidor, el siguiente
      // arranque reproduce el mismo comando y recupera la respuesta guardada.
      final renewKey = await _withSessionStorageLock(() async {
        if (!_sessionMutationIsCurrent(generation, origin) ||
            await _storage.read(key: 'auth_token') != token) {
          return null;
        }
        final pending = await _storage.read(key: 'auth_renew_idempotency');
        if (pending != null) {
          try {
            final decoded = jsonDecode(pending) as Map<String, dynamic>;
            if (decoded['sessionToken'] == token && decoded['key'] is String) {
              return decoded['key'] as String;
            }
          } catch (_) {
            // Un registro incompleto no debe contaminar un nuevo intento.
          }
        }
        if (!_sessionMutationIsCurrent(generation, origin) ||
            await _storage.read(key: 'auth_token') != token) {
          return null;
        }
        final created = _idempotencyKey();
        await _storage.write(
          key: 'auth_renew_idempotency',
          value: jsonEncode({'sessionToken': token, 'key': created}),
        );
        return created;
      });
      if (renewKey == null) return SessionRenewResult.retryableFailure;
      final info = await getUserInfo();
      final response = await _sessionRequest('POST',
        Uri.parse('$origin/api/auth/renew'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer $token',
          'Idempotency-Key': renewKey,
        },
        body: '{}',
      );
      // Logout, login o cambio de servidor durante la petición: nunca
      // restaurar ni invalidar la sesión nueva con una respuesta vieja.
      if (!_sessionMutationIsCurrent(generation, origin) || await getToken() != token) {
        return SessionRenewResult.retryableFailure;
      }
      if (response.statusCode == 401 || response.statusCode == 403) {
        _lastSessionRejectionCode = _sessionErrorCode(response.body);
        _lastSessionRejectionIdentity = AuthSessionIdentity(generation, origin, token);
        const definitive = {
          'AUTH_EXPIRED', 'AUTH_REVOKED', 'PRINCIPAL_INACTIVE',
          'TENANT_SUSPENDED', 'PASSWORD_CHANGED', 'ACCOUNT_DELETED',
        };
        return definitive.contains(_lastSessionRejectionCode)
            ? SessionRenewResult.revoked
            : SessionRenewResult.retryableFailure;
      }
      if (response.statusCode != 200) return SessionRenewResult.retryableFailure;
      final decoded = jsonDecode(response.body) as Map<String, dynamic>;
      final data = decoded['data'] as Map<String, dynamic>;
      final session = data['session'] as Map<String, dynamic>;
      final committed = await _commitSession(token: session['accessToken'] as String,
        info: {...?info, ...session}, expectedGeneration: generation, origin: origin);
      return committed ? SessionRenewResult.renewed : SessionRenewResult.retryableFailure;
    } on _SessionStorageFailure catch (error) {
      final identity = error.identity;
      if (identity == null || !isCurrentSessionIdentity(identity)) return SessionRenewResult.retryableFailure;
      _lastSessionRejectionCode = 'SESSION_STORAGE_FAILED';
      _lastSessionRejectionIdentity = identity;
      return SessionRenewResult.revoked;
    } catch (_) {
      return SessionRenewResult.retryableFailure;
    }
  }

  /// Branding público de la institución (ticket 8). No requiere auth y
  /// nunca debe tumbar login/resume: los errores se devuelven como
  /// excepción para que el llamador decida conservar el snapshot cacheado.
  Future<BrandingFetchResult> fetchBranding(
    String tenantSlug, {
    String? etag,
  }) async {
    final response = await http.get(
      Uri.parse(
        '$publicOrigin/api/public/institutions/$tenantSlug/branding',
      ),
      headers: {if (etag != null) 'If-None-Match': etag},
    );

    if (response.statusCode == 304) {
      return BrandingFetchResult(notModified: true, etag: etag);
    }
    if (response.statusCode != 200) {
      throw Exception('Branding ${response.statusCode}');
    }

    final decoded = jsonDecode(response.body);
    final data = Map<String, dynamic>.from(
      decoded is Map && decoded['data'] is Map ? decoded['data'] : decoded,
    );
    return BrandingFetchResult(
      notModified: false,
      data: data,
      etag: response.headers['etag'],
    );
  }

  Future<void> logoutRemote() async {
    final generation = _authGeneration;
    final origin = publicOrigin;
    final token = await getToken();
    if (token == null || !_sessionMutationIsCurrent(generation, origin)) return;
    await _sessionRequest('POST', Uri.parse('$origin/api/auth/logout'),
      headers: {'Content-Type': 'application/json', 'Authorization': 'Bearer $token',
        'Idempotency-Key': _idempotencyKey()}, body: '{}');
  }

  Future<void> registerOrRenewPushDevice({String? refreshedToken}) async {
    final operation = _pushQueue.then(
      (_) => _registerOrRenewPushDevice(refreshedToken: refreshedToken),
    );
    _pushQueue = operation.then<void>((_) {}, onError: (_, __) {});
    return operation;
  }

  Future<http.Response> _pushPost(
    Uri uri, {
    required Map<String, String> headers,
    required String body,
  }) {
    final client = _pushHttpClient;
    return client == null
        ? http.post(uri, headers: headers, body: body)
        : client.post(uri, headers: headers, body: body);
  }

  Future<http.Response> _pushPut(
    Uri uri, {
    required Map<String, String> headers,
    required String body,
  }) {
    final client = _pushHttpClient;
    return client == null
        ? http.put(uri, headers: headers, body: body)
        : client.put(uri, headers: headers, body: body);
  }

  Future<void> _registerOrRenewPushDevice({
    String? refreshedToken,
    bool retriedConflict = false,
    bool retriedMissingDevice = false,
  }) async {
    final token =
        refreshedToken ?? await _storage.read(key: 'pending_fcm_token');
    if (token == null) return;
    await _storage.write(key: 'pending_fcm_token', value: token);
    if (await getToken() == null) return;
    final installationId = await getInstallationId();
    final generation = int.tryParse(
      await _storage.read(key: 'push_generation') ?? '',
    );
    final rowVersion = int.tryParse(
      await _storage.read(key: 'push_row_version') ?? '',
    );
    final usingExistingDevice = generation != null && rowVersion != null;
    http.Response response;
    if (generation == null || rowVersion == null) {
      response = await _pushPost(
        Uri.parse('$baseUrl/push-devices'),
        headers: {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()},
        body: jsonEncode({
          'installationId': installationId,
          'platform': defaultTargetPlatform == TargetPlatform.iOS
              ? 'ios'
              : 'android',
          'token': token,
          'appVersion': '1.0.0',
          'expectedGeneration': generation,
          'expectedRowVersion': rowVersion,
        }),
      );
    } else if (refreshedToken != null) {
      response = await _pushPut(
        Uri.parse('$baseUrl/push-devices/$installationId/token'),
        headers: {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()},
        body: jsonEncode({
          'expectedGeneration': generation,
          'expectedRowVersion': rowVersion,
          'token': token,
        }),
      );
    } else {
      response = await _pushPut(
        Uri.parse('$baseUrl/push-devices/$installationId/lease'),
        headers: {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()},
        body: jsonEncode({
          'expectedGeneration': generation,
          'expectedRowVersion': rowVersion,
        }),
      );
    }
    if (response.statusCode >= 200 &&
        response.statusCode < 300 &&
        response.body.isNotEmpty) {
      final decoded = jsonDecode(response.body);
      final data = decoded is Map && decoded['data'] is Map
          ? decoded['data'] as Map
          : decoded as Map;
      await _storage.write(
        key: 'push_generation',
        value: '${data['generation']}',
      );
      await _storage.write(
        key: 'push_row_version',
        value: '${data['rowVersion']}',
      );
      await _storage.write(key: 'pending_fcm_token', value: token);
      return;
    }
    if (!retriedConflict &&
        response.statusCode == 409 &&
        await _applyConflictSnapshot(response)) {
      return _registerOrRenewPushDevice(
        refreshedToken: refreshedToken,
        retriedConflict: true,
        retriedMissingDevice: retriedMissingDevice,
      );
    }
    if (!retriedMissingDevice &&
        usingExistingDevice &&
        response.statusCode == 404) {
      await _storage.delete(key: 'push_generation');
      await _storage.delete(key: 'push_row_version');
      return _registerOrRenewPushDevice(
        refreshedToken: refreshedToken,
        retriedConflict: retriedConflict,
        retriedMissingDevice: true,
      );
    }
    throw Exception('PushDevice ${response.statusCode}');
  }

  Future<bool> matchesPushAudience(Map<String, dynamic> data) async {
    final generation = int.tryParse(
      await _storage.read(key: 'push_generation') ?? '',
    );
    if (generation == null) return false;
    return isExpectedPushAudience(
      data,
      installationId: await getInstallationId(),
      generation: generation,
    );
  }

  Future<void> revokePushDevice() async {
    final operation = _pushQueue.then((_) => _revokePushDevice());
    _pushQueue = operation.then<void>((_) {}, onError: (_, __) {});
    return operation;
  }

  Future<void> _revokePushDevice({bool retried = false}) async {
    final generation = int.tryParse(
      await _storage.read(key: 'push_generation') ?? '',
    );
    final rowVersion = int.tryParse(
      await _storage.read(key: 'push_row_version') ?? '',
    );
    if (generation == null || rowVersion == null) return;
    final installationId = await getInstallationId();
    final response = await http.delete(
      Uri.parse('$baseUrl/push-devices/$installationId'),
      headers: {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()},
      body: jsonEncode({
        'expectedGeneration': generation,
        'expectedRowVersion': rowVersion,
      }),
    );
    if (response.statusCode == 204) {
      await _storage.delete(key: 'push_generation');
      await _storage.delete(key: 'push_row_version');
      return;
    }
    if (!retried &&
        response.statusCode == 409 &&
        await _applyConflictSnapshot(response)) {
      return _revokePushDevice(retried: true);
    }
    throw Exception('PushDevice revoke ${response.statusCode}');
  }

  Future<bool> _applyConflictSnapshot(http.Response response) async {
    try {
      final decoded = jsonDecode(response.body) as Map<String, dynamic>;
      final details = decoded['error']?['details'] as Map<String, dynamic>?;
      final generation = details?['generation'] as int?;
      final rowVersion = details?['rowVersion'] as int?;
      if (generation == null || rowVersion == null) return false;
      await _storage.write(key: 'push_generation', value: '$generation');
      await _storage.write(key: 'push_row_version', value: '$rowVersion');
      return true;
    } catch (_) {
      return false;
    }
  }

  // Obtener información del usuario actual
  Future<Map<String, dynamic>> getCurrentUser() async {
    try {
      final token = await getToken();
      if (token == null) {
        throw Exception('No hay token de autenticación');
      }

      // Obtener información del usuario guardada durante el login
      final userInfo = await getUserInfo();
      if (userInfo != null) {
        return userInfo;
      }

      // Fallback: si no hay info guardada, lanzar error
      throw Exception('No hay información del usuario guardada');
    } catch (e) {
      throw Exception('Error al obtener usuario: $e');
    }
  }

  // Obtener el detalle completo de un ticket (incluye, para una SOLICITUD,
  // `itemsEquipo[].fallasDerivadas`, `categoriaMantencion` y
  // `solicitudItemOrigen`, que la lista `GET /tickets` no trae). Ordena los
  // comentarios ascendente por fecha, igual que la lista, para que el resto
  // de la app (el chat) no tenga que distinguir de dónde vino el ticket.
  //
  // `TICKET_VIEW` deja ver un PENDIENTE sin asignar, lo propio, o un
  // CERRADO/CANCELADO de cualquiera, pero NO un ticket activo asignado a
  // *otro* soporte: a diferencia de la lista, esta ruta puede responder 403
  // en ese caso (ver "Tickets del equipo"). Los llamadores que no sean dueños del
  // ticket deben tratar el error como "sin detalle extra disponible" y
  // seguir con los datos de la lista.
  Future<Map<String, dynamic>> getTicketById(String ticketId) async {
    try {
      final response = await http.get(
        Uri.parse('$baseUrl/tickets/$ticketId'),
        headers: await _getHeaders(),
      );

      if (response.statusCode == 200) {
        final data = _unwrap(response.body) as Map<String, dynamic>;
        final comentarios = data['comentarios'];
        if (comentarios is List) {
          final ordenados = List<dynamic>.from(comentarios)
            ..sort((a, b) => '${a['createdAt']}'.compareTo('${b['createdAt']}'));
          data['comentarios'] = ordenados;
        }
        return data;
      } else {
        final errorData = jsonDecode(response.body);
        final message = errorData['error']?['message'] as String?;
        throw Exception(message ?? 'Error al obtener ticket: ${response.statusCode}');
      }
    } on Exception {
      rethrow;
    } catch (e) {
      throw Exception('Error al obtener ticket: $e');
    }
  }

  // Marcar el resultado de un equipo de una SOLICITUD (Aplicado, Con falla,
  // Omitido, o de vuelta a Pendiente para reintentar). Solo el soporte
  // asignado puede hacerlo (`SOLICITUD_EXECUTE`); el servidor exige
  // `detalle` cuando el resultado es CON_FALLA u OMITIDO.
  Future<Map<String, dynamic>> marcarResultadoItem(
    int itemId, {
    required String resultado,
    String? detalle,
    int? version,
  }) async {
    try {
      final response = await http.patch(
        Uri.parse('$baseUrl/tickets/items/$itemId/resultado'),
        headers: {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()},
        body: jsonEncode({'resultado': resultado, 'detalle': detalle, if (version != null) 'version': version}),
      );

      if (response.statusCode == 200) {
        return _unwrap(response.body) as Map<String, dynamic>;
      } else {
        final errorData = jsonDecode(response.body);
        final message = errorData['error']?['message'] as String?;
        throw Exception(message ?? 'Error al guardar el resultado: ${response.statusCode}');
      }
    } on Exception {
      rethrow;
    } catch (e) {
      throw Exception('Error al guardar el resultado: $e');
    }
  }

  // Abre una falla enlazada desde un equipo CON_FALLA de una solicitud. Solo
  // el soporte asignado puede hacerlo; es el único camino por el que una
  // solicitud mueve el estadoTecnico de un equipo (lo mueve la falla nueva).
  Future<Map<String, dynamic>> abrirFallaEnlazada(
    int itemId, {
    required String descripcion,
  }) async {
    try {
      final response = await http.post(
        Uri.parse('$baseUrl/tickets/items/$itemId/falla'),
        headers: {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()},
        body: jsonEncode({'descripcion': descripcion}),
      );

      if (response.statusCode == 200 || response.statusCode == 201) {
        return _unwrap(response.body) as Map<String, dynamic>;
      } else {
        final errorData = jsonDecode(response.body);
        final message = errorData['error']?['message'] as String?;
        throw Exception(message ?? 'Error al abrir la falla: ${response.statusCode}');
      }
    } on Exception {
      rethrow;
    } catch (e) {
      throw Exception('Error al abrir la falla: $e');
    }
  }

  // Reabre un ticket cerrado. Para una SOLICITUD, `equiposSeleccionados`
  // repone a PENDIENTE el resultado de cada item seleccionado -- la pantalla
  // siempre manda todos los items, porque una solicitud cerrada no tiene
  // ninguno PENDIENTE ni CON_FALLA (eso bloquea el cierre).
  Future<Map<String, dynamic>> reabrirTicket(
    String ticketId, {
    required List<int> equiposSeleccionados,
    String? motivo,
  }) async {
    try {
      final response = await http.post(
        Uri.parse('$baseUrl/tickets/$ticketId/reabrir'),
        headers: {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()},
        body: jsonEncode({
          'equiposSeleccionados': equiposSeleccionados,
          if (motivo != null && motivo.isNotEmpty) 'motivo': motivo,
        }),
      );

      if (response.statusCode == 200) {
        return _unwrap(response.body) as Map<String, dynamic>;
      } else {
        final errorData = jsonDecode(response.body);
        final message = errorData['error']?['message'] as String?;
        throw Exception(message ?? 'Error al reabrir el ticket: ${response.statusCode}');
      }
    } on Exception {
      rethrow;
    } catch (e) {
      throw Exception('Error al reabrir el ticket: $e');
    }
  }

  // Catálogo activo de categorías de mantención (RF040), para el selector al
  // cerrar una SOLICITUD de laboratorio que todavía no trae una.
  Future<List<CategoriaMantencion>> getCategoriasMantencion() async {
    try {
      final response = await http.get(
        Uri.parse('$baseUrl/mantenciones/categorias'),
        headers: await _getHeaders(),
      );

      if (response.statusCode == 200) {
        final data = _unwrap(response.body) as List;
        return data
            .map((item) => CategoriaMantencion.fromJson(item as Map<String, dynamic>))
            .toList();
      } else {
        final errorData = jsonDecode(response.body);
        final message = errorData['error']?['message'] as String?;
        throw Exception(message ?? 'Error al obtener categorías: ${response.statusCode}');
      }
    } on Exception {
      rethrow;
    } catch (e) {
      throw Exception('Error al obtener categorías: $e');
    }
  }

  // Obtener tickets asignados al usuario
  Future<List<dynamic>> getAssignedTickets() async {
    try {
      // Obtener todos los tickets sin filtro de asignación
      // El backend retorna todos los tickets, podemos filtrar por estado
      final response = await http.get(
        Uri.parse('$baseUrl/tickets'),
        headers: await _getHeaders(),
      );

      if (response.statusCode == 200) {
        return _unwrap(response.body);
      } else {
        throw Exception('Error al obtener tickets: ${response.statusCode}');
      }
    } catch (e) {
      throw Exception('Error al obtener tickets: $e');
    }
  }

  /// Lista las mantenciones programadas visibles para el usuario actual.
  /// El endpoint devuelve también laboratorio, asignaciones e indicadores de
  /// avance por equipo, por lo que no hace falta cargar cada ticket aparte.
  Future<List<dynamic>> getMantencionesProgramadas() async {
    final response = await http.get(
      Uri.parse('$baseUrl/mantenciones-programadas'),
      headers: await _getHeaders(),
    );
    if (response.statusCode == 200) {
      final data = _unwrap(response.body);
      if (data is List) return data;
      throw const FormatException('Respuesta inválida de mantenciones');
    }
    final data = jsonDecode(response.body);
    throw Exception(
      data['error']?['message'] ??
          'Error al obtener mantenciones: ${response.statusCode}',
    );
  }

  // Obtener detalles de un equipo por ID
  Future<Map<String, dynamic>> getEquipmentById(int id) async {
    try {
      final response = await http.get(
        Uri.parse('$baseUrl/equipos_api/$id'),
        headers: await _getHeaders(),
      );

      if (response.statusCode == 200) {
        return _unwrap(response.body);
      } else {
        throw Exception('Error al obtener equipo: ${response.statusCode}');
      }
    } catch (e) {
      throw Exception('Error al obtener equipo: $e');
    }
  }

  // Obtener detalles de un equipo por código QR
  Future<Map<String, dynamic>> getEquipmentByQR(String qrCode) async {
    try {
      // Codificar el QR para la URL
      final encodedQR = Uri.encodeComponent(qrCode);
      final url = '$baseUrl/equipos_api/qr/$encodedQR';

      final response = await http.get(
        Uri.parse(url),
        headers: await _getHeaders(),
      );

      if (response.statusCode == 200) {
        return _unwrap(response.body);
      } else {
        // Si no es JSON, mostrar el error HTML truncado
        String errorMsg = 'Error al obtener equipo: ${response.statusCode}';
        try {
          final errorData = jsonDecode(response.body);
          errorMsg = errorData['error'] ?? errorMsg;
        } catch (e) {
          // No es JSON, probablemente HTML
          errorMsg =
              'El servidor retornó HTML (error 404 o 500). Código: ${response.statusCode}';
        }
        throw Exception(errorMsg);
      }
    } catch (e) {
      throw Exception('Error al obtener equipo: $e');
    }
  }

  // Actualizar estado de un ticket
  Future<Map<String, dynamic>> updateTicketStatus(
    String ticketId,
    String newStatus,
  ) async {
    try {
      final response = await http.patch(
        Uri.parse('$baseUrl/tickets/$ticketId/status'),
        headers: {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()},
        body: jsonEncode({'status': newStatus}),
      );

      if (response.statusCode == 200) {
        return _unwrap(response.body);
      } else {
        throw Exception('Error al actualizar estado: ${response.statusCode}');
      }
    } catch (e) {
      throw Exception('Error al actualizar estado: $e');
    }
  }

  // Agregar comentario a un ticket
  Future<Map<String, dynamic>> addComment(
    String ticketId,
    String mensaje,
  ) async {
    try {
      final response = await http.post(
        Uri.parse('$baseUrl/tickets/$ticketId/comentarios'),
        headers: {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()},
        body: jsonEncode({'mensaje': mensaje}),
      );

      if (response.statusCode == 200 || response.statusCode == 201) {
        return _unwrap(response.body);
      } else {
        final errorData = jsonDecode(response.body);
        throw Exception(
          errorData['error'] ??
              'Error al agregar comentario: ${response.statusCode}',
        );
      }
    } catch (e) {
      throw Exception('Error al agregar comentario: $e');
    }
  }

  Future<Map<String, dynamic>> participarMantencion(String ticketId, {required bool tomar}) async {
    final response = await http.post(
      Uri.parse('$baseUrl/mantenciones-programadas/$ticketId/${tomar ? 'tomar' : 'dejar'}'),
      headers: {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()},
      body: jsonEncode({}),
    );
    if (response.statusCode == 200) return _unwrap(response.body);
    final data = jsonDecode(response.body);
    throw Exception(data['error']?['message'] ?? 'No se pudo actualizar la mantención');
  }

  // Asignar ticket a un técnico (tomar ticket)
  Future<Map<String, dynamic>> asignarTicket(String ticketId) async {
    try {
      final response = await http.patch(
        Uri.parse('$baseUrl/tickets/$ticketId/asignar'),
        headers: {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()},
      );

      if (response.statusCode == 200) {
        return _unwrap(response.body);
      } else {
        final errorData = jsonDecode(response.body);
        // error is { code, message }, not a plain string — grab .message so
        // the real backend reason (e.g. "El ticket ya fue asignado") reaches
        // the UI instead of a Map's toString().
        final message = errorData['error']?['message'] as String?;
        throw Exception(message ?? 'Error al asignar ticket: ${response.statusCode}');
      }
    } on Exception {
      rethrow;
    } catch (e) {
      throw Exception('Error al asignar ticket: $e');
    }
  }

  // Liberar ticket (quitar asignación)
  Future<Map<String, dynamic>> liberarTicket(String ticketId) async {
    try {
      final response = await http.patch(
        Uri.parse('$baseUrl/tickets/$ticketId/liberar'),
        headers: {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()},
      );

      if (response.statusCode == 200) {
        return _unwrap(response.body);
      } else {
        final errorData = jsonDecode(response.body);
        throw Exception(
          errorData['error'] ??
              'Error al liberar ticket: ${response.statusCode}',
        );
      }
    } catch (e) {
      throw Exception('Error al liberar ticket: $e');
    }
  }

  // Cerrar ticket con comentario opcional. `categoriaId` solo aplica a una
  // SOLICITUD de laboratorio que todavía no trae categoría (ver
  // `necesitaCategoriaAlCerrar`): el servidor la exige en ese caso y la
  // anota en el registro de mantención.
  Future<Map<String, dynamic>> closeTicket(
    String ticketId, {
    String? comentario,
    int? categoriaId,
  }) async {
    try {
      final url = '$baseUrl/tickets/$ticketId/close';
      final headers = {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()};
      final bodyData = {
        if (comentario != null && comentario.isNotEmpty)
          'comentario': comentario,
        if (categoriaId != null) 'categoriaId': categoriaId,
      };

      final response = await http.post(
        Uri.parse(url),
        headers: headers,
        body: jsonEncode(bodyData),
      );

      if (response.statusCode == 200) {
        return _unwrap(response.body);
      } else {
        String errorMsg = 'Error al cerrar ticket: ${response.statusCode}';
        try {
          final errorData = jsonDecode(response.body);
          // `error` es {code, message}, no un string: tomar .message para
          // que llegue la razon real (p. ej. "Para cerrar con equipos
          // omitidos hay que dejar un comentario de cierre") en vez de
          // reventar al asignar un Map a un String.
          errorMsg = errorData['error']?['message'] as String? ?? errorMsg;
        } catch (e) {
          errorMsg = 'Error ${response.statusCode}: ${response.body}';
        }
        throw Exception(errorMsg);
      }
    } on Exception {
      rethrow;
    } catch (e) {
      throw Exception('Error al cerrar ticket: $e');
    }
  }

  // Obtener laboratorio con layout
  Future<Map<String, dynamic>> getLaboratorioById(int id) async {
    try {
      final response = await http.get(
        Uri.parse('$baseUrl/laboratorios/$id'),
        headers: await _getHeaders(),
      );

      if (response.statusCode == 200) {
        return _unwrap(response.body);
      } else {
        throw Exception('Error al obtener laboratorio: ${response.statusCode}');
      }
    } catch (e) {
      throw Exception('Error al obtener laboratorio: $e');
    }
  }

  // Obtener todos los pisos
  Future<List<dynamic>> getFloors() async {
    try {
      final response = await http.get(
        Uri.parse('$baseUrl/pisos'),
        headers: await _getHeaders(),
      );

      if (response.statusCode == 200) {
        return _unwrap(response.body);
      } else {
        throw Exception('Error al obtener pisos: ${response.statusCode}');
      }
    } catch (e) {
      throw Exception('Error al obtener pisos: $e');
    }
  }

  // Actualizar estado de equipo
  Future<Map<String, dynamic>> updateEquipmentStatus(
    int equipoId,
    String newStatus,
  ) async {
    try {
      final url = '$baseUrl/equipos_api/$equipoId/status';

      final response = await http.patch(
        Uri.parse(url),
        headers: {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()},
        body: jsonEncode({'estadoTecnico': newStatus}),
      );

      if (response.statusCode == 200) {
        return _unwrap(response.body);
      } else {
        String errorMsg = 'Error al actualizar estado del equipo';
        try {
          final errorData = jsonDecode(response.body);
          errorMsg = errorData['error'] ?? errorMsg;
        } catch (e) {
          errorMsg = 'Error ${response.statusCode}: ${response.body}';
        }
        throw Exception(errorMsg);
      }
    } catch (e) {
      throw Exception('Error al actualizar estado del equipo: $e');
    }
  }

  // Comenzar reparación (escanear QR y actualizar estados)
  Future<Map<String, dynamic>> startRepair(
    String ticketId,
    String qrCode,
  ) async {
    try {
      final url = '$baseUrl/tickets/$ticketId/start-repair';

      final response = await http.post(
        Uri.parse(url),
        headers: {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()},
        body: jsonEncode({'qrCode': qrCode}),
      );

      if (response.statusCode == 200) {
        return _unwrap(response.body);
      } else {
        String errorMsg = 'Error al iniciar reparación';
        try {
          final errorData = jsonDecode(response.body);
          errorMsg = errorData['error'] ?? errorMsg;
        } catch (e) {
          errorMsg =
              'El servidor retornó un error (${response.statusCode}). Body: ${response.body.substring(0, response.body.length > 100 ? 100 : response.body.length)}';
        }
        throw Exception(errorMsg);
      }
    } catch (e) {
      throw Exception('Error al iniciar reparación: $e');
    }
  }

  // NUEVOS MÉTODOS PARA SEGUIMIENTO INDIVIDUAL POR EQUIPO

  // Iniciar reparación de un item específico escaneando QR.
  //
  // Lanza `ApiException` con el status y el `details` del servidor: la
  // pantalla del ticket traduce 400 ("el código no es de este equipo") y 409
  // ("ya no admite iniciar reparación") a mensajes propios en español. Antes
  // leía `errorData['error']` como si fuera un String -- el envoltorio es
  // `{code, message, details}` -- así que asignar el Map reventaba y el
  // mensaje real nunca llegaba a la pantalla.
  Future<Map<String, dynamic>> startItemRepair(
    int itemId,
    String qrCode,
  ) async {
    final url = '$baseUrl/tickets/items/$itemId';

    final response = await http.patch(
      Uri.parse(url),
      headers: {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()},
      body: jsonEncode({'action': 'start_repair', 'qrCode': qrCode}),
    );

    if (response.statusCode == 200) {
      return _unwrap(response.body) as Map<String, dynamic>;
    }
    throw _apiException(response, 'Error al iniciar reparación del equipo');
  }

  /// Convierte una respuesta de error en `ApiException`, con el mensaje del
  /// servidor cuando viene en el envoltorio y `respaldo` cuando no (una
  /// respuesta HTML de Next, por ejemplo).
  ApiException _apiException(http.Response response, String respaldo) {
    String? code;
    String? message;
    Map<String, dynamic>? details;
    try {
      final decoded = jsonDecode(response.body);
      final error = decoded is Map ? decoded['error'] : null;
      if (error is Map) {
        code = error['code']?.toString();
        message = error['message']?.toString();
        final raw = error['details'];
        if (raw is Map) details = Map<String, dynamic>.from(raw);
      }
    } catch (_) {
      // Cuerpo que no es JSON: queda el mensaje de respaldo.
    }
    return ApiException(
      statusCode: response.statusCode,
      code: code,
      message: message?.isNotEmpty == true ? message! : respaldo,
      details: details,
    );
  }

  /// Qué equipo es un código, para explicarle al técnico qué escaneó cuando
  /// no es el equipo que había elegido.
  ///
  /// `null` cuando el código no corresponde a ningún equipo que esta cuenta
  /// pueda ver: el servidor responde 404 tanto si no existe como si es de
  /// otra institución (`authorize()` convierte el cruce de tenant en 404),
  /// así que desde acá son indistinguibles -- y así tiene que quedar, para
  /// no filtrar nada de otra institución.
  Future<Equipment?> buscarEquipoPorCodigo(String codigo) async {
    try {
      final response = await http.get(
        Uri.parse('$baseUrl/equipos_api/qr/${Uri.encodeComponent(codigo)}'),
        headers: await _getHeaders(),
      );
      if (response.statusCode != 200) return null;
      return Equipment.fromJson(_unwrap(response.body) as Map<String, dynamic>);
    } catch (_) {
      // Sin red o con una respuesta que no se puede leer: la pantalla cae al
      // mensaje genérico, nunca se queda sin decir nada.
      return null;
    }
  }

  // Obtener un aula con su layout. Misma forma que `getLaboratorioById` (el
  // servidor hidrata `layoutJson` con los equipos en las dos rutas), para que
  // el plano del detalle de un ticket sirva en laboratorio y en aula.
  Future<Map<String, dynamic>> getAulaById(int id) async {
    final response = await http.get(
      Uri.parse('$baseUrl/aulas/$id'),
      headers: await _getHeaders(),
    );
    if (response.statusCode == 200) {
      return _unwrap(response.body) as Map<String, dynamic>;
    }
    throw _apiException(response, 'Error al obtener el aula');
  }

  // Marcar un item específico como resuelto con notas del técnico
  Future<Map<String, dynamic>> markItemResolved(
    int itemId, {
    String? notasTecnico,
  }) async {
    try {
      final url = '$baseUrl/tickets/items/$itemId';

      final response = await http.patch(
        Uri.parse(url),
        headers: {...await _getHeaders(), 'Idempotency-Key': _idempotencyKey()},
        body: jsonEncode({
          'action': 'mark_resolved',
          if (notasTecnico != null && notasTecnico.isNotEmpty)
            'notasTecnico': notasTecnico,
        }),
      );

      if (response.statusCode == 200) {
        return _unwrap(response.body);
      } else {
        String errorMsg = 'Error al marcar equipo como resuelto';
        try {
          final errorData = jsonDecode(response.body);
          errorMsg = errorData['error'] ?? errorMsg;
        } catch (e) {
          errorMsg = 'Error ${response.statusCode}: ${response.body}';
        }
        throw Exception(errorMsg);
      }
    } catch (e) {
      throw Exception('Error al marcar equipo como resuelto: $e');
    }
  }
}
