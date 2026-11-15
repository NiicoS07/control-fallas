import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;

import 'api_service.dart';
import 'espacio_plano_service.dart';
import 'session_request_scope.dart';

String _realtimeDebugMessage(Object error) {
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

String _realtimeDebugUrl(String value) {
  final uri = Uri.parse(value);
  return Uri(
    scheme: uri.scheme,
    host: uri.host,
    port: uri.hasPort ? uri.port : null,
    path: uri.path,
  ).toString();
}

Future<void> _registerPushWithoutBlocking(ApiService api) async {
  try {
    await api.registerOrRenewPushDevice();
  } catch (error) {
    if (kDebugMode) {
      debugPrint(
        '[push] registro del dispositivo falló error=${error.runtimeType}: ${_realtimeDebugMessage(error)}',
      );
    }
  }
}

typedef QueryInvalidator =
    Future<void> Function(Set<String> queryKeys, bool dirtyAll);

class SessionClosureContext {
  SessionClosureContext(this.identity, this.isSameLifecycle);
  final AuthSessionIdentity identity;
  final bool Function() isSameLifecycle;
}

typedef SessionRevokedHandler =
    Future<void> Function(String? reason, SessionClosureContext closure);
/// `isCurrent` dice si el cierre que pidió la limpieza sigue siendo el estado
/// vigente. Un limpiador que espera (leer prefs, tocar la UI) tiene que
/// volver a consultarlo antes de borrar: entre medias puede haber entrado otra
/// cuenta, y su caché no es la que había que limpiar.
typedef SensitiveCacheClearer = Future<void> Function(bool Function() isCurrent);

class _ScopeRegistration {
  _ScopeRegistration(this.scopeType, this.resourceId, this.required);
  final String scopeType;
  final String? resourceId;
  final bool required;
  int references = 1;
  String? canonicalScope;
}

class _PendingSessionConfirmation {
  _PendingSessionConfirmation(this.generation, this.origin, this.reason);
  final int generation;
  final String origin;
  String? token;
  AuthSessionIdentity? authIdentity;
  final String? reason;
  int failures = 0;
  Future<void>? inFlight;
  SessionRequestScope? transport;
}

class RealtimeService with WidgetsBindingObserver {
  RealtimeService._()
    : _api = ApiService(),
      _confirmationRetryInitialDelay = const Duration(seconds: 2),
      _confirmationRetryMaxDelay = const Duration(minutes: 1);
  @visibleForTesting
  RealtimeService.forTesting({
    required ApiService api,
    Duration confirmationRetryInitialDelay = const Duration(seconds: 2),
    Duration confirmationRetryMaxDelay = const Duration(minutes: 1),
  }) : _api = api,
       _confirmationRetryInitialDelay = confirmationRetryInitialDelay,
       _confirmationRetryMaxDelay = confirmationRetryMaxDelay;
  static final RealtimeService instance = RealtimeService._();

  static String origin = const String.fromEnvironment(
    'CF_SOCKET_ORIGIN',
    defaultValue: 'https://control-fallas.dev',
  );
  static const _journalPrefix = 'realtime_event_journal_v1:';
  static const _watermarksKey = 'realtime_aggregate_watermarks_v1';

  final ApiService _api;
  final Duration _confirmationRetryInitialDelay;
  final Duration _confirmationRetryMaxDelay;
  _PendingSessionConfirmation? _pendingConfirmation;
  Timer? _confirmationRetryTimer;
  Object? _activeClosure;
  Future<void>? _confirmedClosure;
  StreamSubscription<void>? _serverChanges;
  int _sessionGeneration = 0;
  final Map<String, QueryInvalidator> _invalidators = {};
  final Map<String, SensitiveCacheClearer> _cacheClearers = {};
  final Map<String, String> _scopeOwners = {};
  final Map<String, _ScopeRegistration> _scopes = {
    'tickets': _ScopeRegistration('tickets', null, true),
  };
  io.Socket? _socket;
  Timer? _configTimer;
  Timer? _effectiveTimer;
  Timer? _pollTimer;
  bool _foreground = true;
  bool _authenticated = false;
  bool _processing = false;
  bool _recoveryRequested = false;
  bool _resyncing = false;
  bool _scopeResyncRequested = false;
  final Set<String> _resyncBufferedKeys = {};
  bool _resyncOverflow = false;
  int _resyncFailureCount = 0;
  int _resyncAttemptEpoch = 0;
  Future<void> _journalQueue = Future<void>.value();
  String _mode = 'rest_only';
  int _configVersion = 0;
  int _pollBackoffSeconds = 30;
  Duration _serverClockOffset = Duration.zero;
  SessionRevokedHandler? _sessionRevokedHandler;

  void setSessionRevokedHandler(SessionRevokedHandler? handler) {
    _sessionRevokedHandler = handler;
  }

  /// No nulo mientras un cierre ya confirmado por la API está publicando el
  /// logout local. Las operaciones que ese cierre cancela lo esperan en vez de
  /// tratar su cancelación como un fallo de red.
  Future<void>? get sessionClosureInProgress => _confirmedClosure;

  void registerInvalidator(String id, QueryInvalidator invalidator) {
    _invalidators[id] = invalidator;
  }

  void unregisterInvalidator(String id) => _invalidators.remove(id);

  void registerCacheClearer(String id, SensitiveCacheClearer clearer) {
    _cacheClearers[id] = clearer;
  }

  void unregisterCacheClearer(String id) => _cacheClearers.remove(id);

  void registerScope(
    String ownerId,
    String scopeType, {
    String? resourceId,
    bool required = false,
  }) {
    final token = '$scopeType:${resourceId ?? ''}';
    final previous = _scopeOwners[ownerId];
    if (previous == token) return;
    if (previous != null) unregisterScope(ownerId);
    _scopeOwners[ownerId] = token;
    final existing = _scopes[token];
    if (existing != null) {
      existing.references++;
    } else {
      _scopes[token] = _ScopeRegistration(scopeType, resourceId, required);
    }
    if (_socket?.connected == true) unawaited(_resyncScopes());
  }

  void unregisterScope(String ownerId) {
    final token = _scopeOwners.remove(ownerId);
    if (token == null) return;
    final registration = _scopes[token];
    if (registration == null) return;
    registration.references--;
    if (registration.references > 0 || token == 'tickets') return;
    _scopes.remove(token);
    final canonical = registration.canonicalScope;
    if (canonical != null && _socket?.connected == true) {
      _socket!.emit('scope.unsubscribe', {
        'schemaVersion': 1,
        'requestId': DateTime.now().microsecondsSinceEpoch.toString(),
        'canonicalScope': canonical,
      });
    }
  }

  Future<void> initialize() async {
    WidgetsBinding.instance.addObserver(this);
  }

  Future<void> startSession() async {
    _cancelPendingConfirmation();
    // Una sesión realmente nueva es lo único que descarta la decisión de un
    // cierre anterior (ver `closeConfirmedSession`).
    _activeClosure = null;
    _sessionGeneration++;
    _authenticated = true;
    _serverChanges ??= ApiService.serverChanges.listen(
      (_) => _cancelPendingConfirmation(),
    );
    var etapa = 'refreshConfig';
    try {
      await refreshConfig();
      etapa = 'recoverJournal';
      await _recoverJournal();
      etapa = 'registerOrRenewPushDevice';
      await _registerPushWithoutBlocking(_api);
    } catch (error) {
      if (kDebugMode) {
        debugPrint(
          '[checkAuth] RealtimeService.startSession etapa=$etapa error=${error.runtimeType}: ${_realtimeDebugMessage(error)} url=${_realtimeDebugUrl(ApiService.publicOrigin)}',
        );
      }
      rethrow;
    }
  }

  /// `clearAccountData` distingue el final real de una cuenta (logout, cierre
  /// confirmado, sesión local sin credenciales coherentes) de un corte
  /// transitorio: solo en el primero se tira el diario de eventos y la caché
  /// de planos, que son trabajo pendiente y no deben perderse por un fallo de
  /// red del que la misma cuenta se recupera.
  Future<void> endSession({bool clearAccountData = false}) async {
    final requestsReleased = ApiService.cancelSessionRequests();
    final transport = _pendingConfirmation?.transport;
    _cancelPendingConfirmation();
    final endingGeneration = ++_sessionGeneration;
    _authenticated = false;
    final serverChanges = _serverChanges;
    _serverChanges = null;
    _configTimer?.cancel();
    _effectiveTimer?.cancel();
    _pollTimer?.cancel();
    _disconnect();
    await transport?.close();
    await requestsReleased;
    await serverChanges?.cancel();
    await _clearSensitiveState(
      isCurrent: () =>
          endingGeneration == _sessionGeneration && !_authenticated,
      clearAccountData: clearAccountData,
    );
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _foreground = true;
      unawaited(_resume());
    } else if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.inactive ||
        state == AppLifecycleState.detached) {
      _foreground = false;
      _disconnect();
      _pollTimer?.cancel();
    }
  }

  Future<void> _resume() async {
    if (!_authenticated) return;
    final generation = _sessionGeneration;
    final identity = await _api.captureSessionIdentity();
    SessionRenewResult renewResult;
    try {
      renewResult = await _api.renewSession();
    } catch (_) {
      renewResult = SessionRenewResult.retryableFailure;
    }
    if (!_authenticated || generation != _sessionGeneration) return;
    if (renewResult == SessionRenewResult.renewed) {
      await refreshConfig();
      await _registerPushWithoutBlocking(_api);
      await _recoverJournal();
    } else if (renewResult == SessionRenewResult.revoked) {
      await closeConfirmedSession(
        _api.lastSessionRejectionCode,
        identity: _api.lastSessionRejectionIdentity ?? identity,
      );
    } else {
      _fallBackToRestOnly();
    }
  }

  Future<void> refreshConfig() async {
    if (!_authenticated) return;
    // Connectivity/config refresh also provides an immediate retry, even
    // when mode remains rest_only and there will be no new socket signal.
    final pending = _pendingConfirmation;
    if (pending != null) await _trySessionConfirmation(pending);
    if (!_authenticated) return;
    final generation = _sessionGeneration;
    try {
      final config = await _api.getRealtimeConfig();
      if (!_authenticated || generation != _sessionGeneration) return;
      if (config['_notModified'] != true) {
        final serverTime = DateTime.tryParse('${config['serverTime'] ?? ''}');
        if (serverTime != null) {
          _serverClockOffset = serverTime.toUtc().difference(
            DateTime.now().toUtc(),
          );
        }
      }
      final version = config['configVersion'] as int? ?? 0;
      if (version >= _configVersion) {
        _configVersion = version;
        final requestedMode = config['mode'] == 'socket'
            ? 'socket'
            : 'rest_only';
        final effectiveAt = DateTime.tryParse('${config['effectiveAt'] ?? ''}');
        final serverNow = DateTime.now().toUtc().add(_serverClockOffset);
        final delay = effectiveAt?.toUtc().difference(serverNow);
        if (delay != null && delay.isNegative == false) {
          _effectiveTimer?.cancel();
          _effectiveTimer = Timer(delay, () {
            _mode = requestedMode;
            unawaited(refreshConfig());
          });
        } else {
          _mode = requestedMode;
        }
      }
    } catch (_) {
      _mode = 'rest_only';
    }
    if (!_authenticated || generation != _sessionGeneration) return;
    _configTimer?.cancel();
    _configTimer = Timer(const Duration(seconds: 60), refreshConfig);
    if (_mode == 'socket' && _foreground) {
      await _connect();
    } else {
      _disconnect();
      _startRestPolling();
    }
  }

  Future<void> _connect() async {
    _pollTimer?.cancel();
    final installationId = await _api.getInstallationId();
    await _api.waitForSessionRenewal();
    final token = await _api.getToken();
    if (token == null || !_foreground || !_authenticated) return;
    _disconnect();
    final socket = io.io(
      origin,
      io.OptionBuilder()
          .setTransports(['websocket'])
          .disableAutoConnect()
          // The app already drives reconnection explicitly (app-lifecycle
          // resume, config refresh, error handlers below), so the library's
          // own auto-reconnect is redundant.
          .disableReconnection()
          // socket_io_client caches one Manager per origin (see
          // socket_io_client.dart's top-level `cache` map) and only reuses
          // it across `io.io()` calls, auth payload included, unless
          // forceNew is set. Without this, every reconnect after the first
          // silently resends the ORIGINAL (by-then-revoked) login token
          // regardless of the fresh token passed here, and the server
          // rejects it with AUTH_REVOKED.
          .enableForceNew()
          .setAuth({
            // The realtime worker reads socket.handshake.auth.token (see
            // apps/realtime-worker/src/index.js authenticate()) — the same
            // key the web client uses in providers/socket.ts.
            'token': token,
            'clientKind': 'flutter',
            'clientVersion': '1.0.0',
            'contractVersion': 1,
            'installationId': installationId,
          })
          .build(),
    );
    _socket = socket;
    socket.onConnect((_) => unawaited(_resyncScopes()));
    socket.on('domain.event', (data) {
      final frame = decodeEventFrame(data);
      if (frame != null) {
        unawaited(ingestEvent(frame, source: 'socket'));
      }
    });
    socket.on('session.revoked', (payload) {
      Map? data;
      if (payload is List && payload.isNotEmpty) {
        if (payload.last is Function) {
          (payload.last as Function).call({
            'schemaVersion': 1,
            'received': true,
          });
        }
        if (payload.first is Map) data = payload.first as Map;
      } else if (payload is Map) {
        data = payload;
      }
      unawaited(handleSessionSignal(data?['reason'] as String?));
    });
    socket.on('realtime.config.changed', (_) => unawaited(refreshConfig()));
    socket.onConnectError((error) {
      if (_isAuthReject(error)) {
        unawaited(handleSessionSignal(error.toString()));
      } else {
        _fallBackToRestOnly();
      }
    });
    socket.onError((_) => _fallBackToRestOnly());
    socket.onDisconnect((_) {
      if (_foreground && _authenticated) {
        _fallBackToRestOnly();
        unawaited(_reconnectAfterRenewal(token));
      }
    });
    socket.connect();
  }

  Future<void> _resyncScopes() async {
    final socket = _socket;
    if (socket == null || !socket.connected) return;
    if (_resyncing) {
      _scopeResyncRequested = true;
      return;
    }
    _resyncing = true;
    final attemptEpoch = ++_resyncAttemptEpoch;
    _scopeResyncRequested = false;
    _resyncBufferedKeys.clear();
    _resyncOverflow = false;
    try {
      await Future.any([
        () async {
          for (final registration in _scopes.values.toList()) {
            if (!identical(_socket, socket) || !socket.connected) return;
            final ack = await _subscribe(socket, registration);
            if (attemptEpoch != _resyncAttemptEpoch) return;
            if (ack['accepted'] != true) {
              if (registration.required)
                throw StateError('REQUIRED_SCOPE_REJECTED');
              continue;
            }
            registration.canonicalScope = ack['canonicalScope']?.toString();
            final ackKeys = ack['queryKeys'];
            if (ackKeys is List)
              _resyncBufferedKeys.addAll(ackKeys.map((e) => e.toString()));
            if (_resyncBufferedKeys.length > 1000) _resyncOverflow = true;
          }
          if (attemptEpoch != _resyncAttemptEpoch ||
              !identical(_socket, socket) ||
              _mode != 'socket')
            return;
          if (_resyncOverflow) throw StateError('RESYNC_OVERFLOW');
          await _invalidateAll();
        }(),
        Future<void>.delayed(
          const Duration(seconds: 30),
          () => throw TimeoutException('RESYNC_TIMEOUT'),
        ),
      ]);
      _resyncFailureCount = 0;
    } catch (error) {
      if (_resyncAttemptEpoch == attemptEpoch) _resyncAttemptEpoch++;
      if (error.toString().contains('REQUIRED_SCOPE_REJECTED')) {
        _fallBackToRestOnly();
      } else {
        _resyncFailureCount++;
        await _invalidateAll();
        if (_resyncFailureCount >= 2) {
          _fallBackToRestOnly();
        } else {
          _scopeResyncRequested = true;
        }
      }
    } finally {
      _resyncing = false;
      await _recoverJournal();
      if (_scopeResyncRequested && _socket?.connected == true) {
        unawaited(_resyncScopes());
      }
    }
  }

  Future<Map<String, dynamic>> _subscribe(
    io.Socket socket,
    _ScopeRegistration registration,
  ) {
    final completer = Completer<Map<String, dynamic>>();
    socket.emitWithAck(
      'scope.subscribe',
      {
        'schemaVersion': 1,
        'requestId': DateTime.now().microsecondsSinceEpoch.toString(),
        'scopeType': registration.scopeType,
        if (registration.resourceId != null)
          'resourceId': registration.resourceId,
      },
      ack: (ack) {
        if (!completer.isCompleted) {
          completer.complete(
            ack is Map ? Map<String, dynamic>.from(ack) : {'accepted': false},
          );
        }
      },
    );
    return completer.future.timeout(const Duration(seconds: 5));
  }

  void _disconnect() {
    _resyncAttemptEpoch++;
    final socket = _socket;
    _socket = null;
    socket?.clearListeners();
    socket?.disconnect();
    socket?.dispose();
  }

  Future<void> _reconnectAfterRenewal(String oldToken) async {
    await _api.waitForSessionRenewal();
    if (_authenticated && _foreground && await _api.getToken() != oldToken) {
      await refreshConfig();
    }
  }

  /// Una señal de socket puede venir de S1 después de guardar S2. La API
  /// confirma siempre el token actual; el socket nunca decide un logout.
  Future<void> handleSessionSignal([String? reason]) async {
    if (reason == 'RENEW') {
      debugPrint('[realtime] session.revoked RENEW descartado');
      return;
    }
    if (!_authenticated) return;
    final generation = _sessionGeneration;
    final origin = ApiService.publicOrigin;
    var pending = _pendingConfirmation;
    if (pending == null ||
        pending.generation != generation ||
        pending.origin != origin) {
      _cancelPendingConfirmation();
      pending = _PendingSessionConfirmation(generation, origin, reason);
      _pendingConfirmation = pending;
    }
    await _trySessionConfirmation(pending);
  }

  void _cancelPendingConfirmation([_PendingSessionConfirmation? pending]) {
    if (pending != null && !identical(_pendingConfirmation, pending)) return;
    _confirmationRetryTimer?.cancel();
    _confirmationRetryTimer = null;
    final transport = _pendingConfirmation?.transport;
    if (transport != null) unawaited(transport.close());
    _pendingConfirmation = null;
  }

  bool _confirmationBelongsToSession(_PendingSessionConfirmation pending) =>
      identical(_pendingConfirmation, pending) &&
      _authenticated &&
      pending.generation == _sessionGeneration &&
      pending.origin == ApiService.publicOrigin;

  Future<bool> _confirmationTokenIsCurrent(
    _PendingSessionConfirmation pending,
  ) async {
    if (!_confirmationBelongsToSession(pending)) return false;
    final identity = await _api.captureSessionIdentity().timeout(
      const Duration(seconds: 5),
    );
    if (!_confirmationBelongsToSession(pending)) return false;
    final token = identity?.token;
    if (identity == null ||
        token == null ||
        (pending.authIdentity != null &&
            !_api.isCurrentSessionIdentity(pending.authIdentity!)) ||
        (pending.token != null && token != pending.token)) {
      _cancelPendingConfirmation(pending);
      return false;
    }
    pending.authIdentity ??= identity;
    pending.token = token;
    return true;
  }

  Future<void> _trySessionConfirmation(_PendingSessionConfirmation pending) {
    final inFlight = pending.inFlight;
    if (inFlight != null) return inFlight;
    _confirmationRetryTimer?.cancel();
    _confirmationRetryTimer = null;
    final transport = SessionRequestScope();
    pending.transport = transport;
    final operation = ApiService.withSessionRequestScope(
      transport,
      () => _confirmSession(pending),
    ).whenComplete(transport.close);
    pending.inFlight = operation.whenComplete(() {
      pending.inFlight = null;
      if (!_confirmationBelongsToSession(pending)) return;
      // Independent of the socket, REST polling and foreground state.
      // A bounded exponential delay prevents busy retries while API is down.
      final multiplier = 1 << (pending.failures > 5 ? 5 : pending.failures);
      final delayMs =
          _confirmationRetryInitialDelay.inMilliseconds * multiplier;
      final cappedMs = delayMs > _confirmationRetryMaxDelay.inMilliseconds
          ? _confirmationRetryMaxDelay.inMilliseconds
          : delayMs;
      pending.failures++;
      _confirmationRetryTimer = Timer(Duration(milliseconds: cappedMs), () {
        _confirmationRetryTimer = null;
        unawaited(_trySessionConfirmation(pending));
      });
    });
    return pending.inFlight!;
  }

  Future<void> _confirmSession(_PendingSessionConfirmation pending) async {
    try {
      if (!await _confirmationTokenIsCurrent(pending)) return;
      final validation = await _api.validateSession().timeout(
        const Duration(seconds: 15),
      );
      if (!await _confirmationTokenIsCurrent(pending)) return;
      if (validation == SessionValidationResult.valid) {
        _cancelPendingConfirmation(pending);
        _fallBackToRestOnly();
        return;
      }
      if (validation == SessionValidationResult.invalid) {
        final renewal = await _api.renewSession().timeout(
          const Duration(seconds: 15),
        );
        if (!_confirmationBelongsToSession(pending)) return;
        if (renewal == SessionRenewResult.revoked) {
          final rejectionIdentity =
              _api.lastSessionRejectionIdentity ?? pending.authIdentity;
          if (rejectionIdentity == null ||
              !_api.isCurrentSessionIdentity(rejectionIdentity)) {
            return;
          }
          final code = _api.lastSessionRejectionCode;
          final reason = pending.reason;
          final detailedReason = const {
            'LOGOUT',
            'PASSWORD_CHANGED',
            'INACTIVE',
            'DELETED',
            'RESET',
            'TENANT_SUSPENDED',
          }.contains(reason);
          await closeConfirmedSession(
            code == 'TENANT_SUSPENDED'
                ? code
                : detailedReason
                ? reason
                : code ?? reason,
            identity: rejectionIdentity,
          );
          return;
        }
        if (renewal == SessionRenewResult.renewed) {
          _cancelPendingConfirmation(pending);
          await refreshConfig();
          return;
        }
      }
    } catch (_) {
      // Keep the signal pending until the API supplies an authoritative result.
    }
    if (_confirmationBelongsToSession(pending)) _fallBackToRestOnly();
  }

  Future<void> closeConfirmedSession(
    String? reason, {
    AuthSessionIdentity? identity,
  }) async {
    final generation = _sessionGeneration;
    identity ??= await _api.captureSessionIdentity();
    if (identity == null ||
        generation != _sessionGeneration ||
        !_api.isCurrentSessionIdentity(identity)) {
      return;
    }
    // El endSession de abajo cancela las operaciones en vuelo, y el `catch`
    // de cualquiera de ellas podía llamar a otro endSession y mover la
    // generación. El ciclo de vida se identifica por eso con este token y no
    // con la generación: una cancelación provocada por el propio cierre no
    // puede descartar una decisión que la API ya confirmó. Solo una sesión
    // realmente nueva (`startSession`) o un cierre posterior lo reemplazan.
    final closure = Object();
    _activeClosure = closure;
    bool sameLifecycle() =>
        identical(_activeClosure, closure) && !_authenticated;
    final publishing = Completer<void>();
    _confirmedClosure = publishing.future;
    try {
      try {
        await endSession(clearAccountData: true);
      } finally {
        if (sameLifecycle() && _api.isCurrentSessionIdentity(identity)) {
          await _sessionRevokedHandler?.call(
            reason,
            SessionClosureContext(identity, sameLifecycle),
          );
        }
      }
    } finally {
      publishing.complete();
      if (identical(_confirmedClosure, publishing.future)) {
        _confirmedClosure = null;
      }
      if (identical(_activeClosure, closure)) _activeClosure = null;
    }
  }

  void _startRestPolling() {
    if (!_foreground || !_authenticated) return;
    _pollTimer?.cancel();
    unawaited(_runRestPoll());
  }

  void _fallBackToRestOnly() {
    _mode = 'rest_only';
    _disconnect();
    _startRestPolling();
  }

  bool _isAuthReject(dynamic error) {
    final text = error.toString();
    return const [
      'AUTH_REQUIRED',
      'AUTH_EXPIRED',
      'AUTH_REVOKED',
      'PRINCIPAL_INACTIVE',
      'CONTRACT_UNSUPPORTED',
      'TENANT_SUSPENDED',
      'TENANT_ACCESS_STALE',
    ].any(text.contains);
  }

  Future<void> _runRestPoll() async {
    if (!_foreground || !_authenticated || _mode != 'rest_only') return;
    try {
      await _invalidateAll();
      _pollBackoffSeconds = 30;
    } catch (_) {
      final nextBackoff = _pollBackoffSeconds * 2;
      _pollBackoffSeconds = nextBackoff > 120 ? 120 : nextBackoff;
    }
    if (!_foreground || !_authenticated || _mode != 'rest_only') return;
    final jitterMs = DateTime.now().millisecondsSinceEpoch % 3000;
    _pollTimer = Timer(
      Duration(seconds: _pollBackoffSeconds, milliseconds: jitterMs),
      () => unawaited(_runRestPoll()),
    );
  }

  Future<bool> ingestPushData(Map<String, dynamic> data) async {
    if (!await _api.matchesPushAudience(data)) return false;
    final eventId = data['eventId']?.toString();
    if (eventId == null || eventId.isEmpty) return false;
    final queryKeysRaw = data['queryKeys'];
    dynamic queryKeys = queryKeysRaw;
    if (queryKeysRaw is String) {
      try {
        queryKeys = jsonDecode(queryKeysRaw);
      } catch (_) {
        queryKeys = const <String>[];
      }
    }
    return ingestEvent({
      'schemaVersion': 1,
      'eventId': eventId,
      'type': data['type'] ?? 'PushInvalidation',
      'aggregate': {
        'type': data['aggregateType'] ?? 'unknown',
        'id': data['aggregateId'] ?? 'unknown',
        'version': int.tryParse('${data['aggregateVersion'] ?? 0}') ?? 0,
      },
      'changeKinds': const <String>[],
      'queryKeys': queryKeys is List && queryKeys.isNotEmpty
          ? queryKeys
          : const <String>['*'],
      'occurredAt':
          data['occurredAt'] ?? DateTime.now().toUtc().toIso8601String(),
    }, source: 'fcm');
  }

  /// ¿Alguna de las claves invalida el detalle de este ticket? El servidor
  /// emite `tenant:T:tickets:detail:ID` (ver `query-keys.ts`); `tenant:T:ticket:ID`
  /// es el scope al que se suscribe la pantalla. Las pantallas deben reaccionar
  /// a ambas: solo mirar el scope dejaba el chat sin actualizarse.
  static bool invalidatesTicket(Iterable<String> queryKeys, Object ticketId) {
    return queryKeys.any(
      (key) =>
          key.endsWith(':ticket:$ticketId') ||
          key.endsWith(':tickets:detail:$ticketId'),
    );
  }

  static bool invalidatesEquipment(Iterable<String> keys, Iterable<int> ids) {
    final suffixes = ids.map((id) => ':equipment:detail:$id').toSet();
    return keys.any((key) => suffixes.any(key.endsWith));
  }

  static bool invalidatesSpace(Iterable<String> keys, {int? laboratorioId, int? aulaId}) {
    final suffix = laboratorioId != null
        ? ':lab:$laboratorioId:layout'
        : aulaId != null ? ':classroom:$aulaId:layout' : null;
    return suffix != null && keys.any((key) => key.endsWith(suffix));
  }

  /// The worker emits `domain.event` as a raw Buffer (see
  /// `apps/realtime-worker/src/index.js` emitBatch, `io.to(...).emit(...,
  /// Buffer.from(...))`), not a JSON object — the same binary frame the web
  /// client decodes in `providers/socket.ts`'s onDomainEvent via
  /// TextDecoder + JSON.parse. socket_io_client's binary reconstruction
  /// (socket_io_common's Binary._reconstructPacket) hands this listener the
  /// raw bytes (Uint8List/ByteBuffer/List<int>), never a Map, so the old `if
  /// (data is Map)` check silently dropped every socket event.
  @visibleForTesting
  static Map<String, dynamic>? decodeEventFrame(dynamic data) {
    try {
      if (data is Map) return Map<String, dynamic>.from(data);
      List<int>? bytes;
      if (data is Uint8List) {
        bytes = data;
      } else if (data is ByteBuffer) {
        bytes = data.asUint8List();
      } else if (data is List<int>) {
        bytes = data;
      }
      if (bytes == null) return null;
      final decoded = jsonDecode(utf8.decode(bytes));
      return decoded is Map ? Map<String, dynamic>.from(decoded) : null;
    } catch (_) {
      return null;
    }
  }

  Future<bool> ingestEvent(
    Map<String, dynamic> frame, {
    required String source,
  }) async {
    if (frame['schemaVersion'] != 1 || frame['eventId'] is! String)
      return false;
    if (_resyncing && frame['queryKeys'] is List) {
      _resyncBufferedKeys.addAll(
        (frame['queryKeys'] as List).map((e) => e.toString()),
      );
      if (_resyncBufferedKeys.length > 1000) _resyncOverflow = true;
    }
    var accepted = false;
    await _withJournalLock(() async {
      final asyncPrefs = SharedPreferencesAsync();
      final id = frame['eventId'] as String;
      final key = '$_journalPrefix$id';
      final current = _readMap(await asyncPrefs.getString(key));
      if (current['state'] == 'APPLIED') return;
      await asyncPrefs.setString(
        key,
        jsonEncode({
          'state': 'RECEIVED',
          'frame': frame,
          'source': source,
          'receivedAt': DateTime.now().toUtc().toIso8601String(),
        }),
      );
      accepted = true;
    });
    if (!accepted) return false;
    await _recoverJournal();
    return true;
  }

  Future<bool> recordPushFromBackground(Map<String, dynamic> data) async {
    if (!await _api.matchesPushAudience(data)) return false;
    final eventId = data['eventId']?.toString();
    if (eventId == null || eventId.isEmpty) return false;
    var accepted = false;
    await _withJournalLock(() async {
      final asyncPrefs = SharedPreferencesAsync();
      final key = '$_journalPrefix$eventId';
      if (await asyncPrefs.containsKey(key)) return;
      await asyncPrefs.setString(
        key,
        jsonEncode({
          'state': 'RECEIVED',
          'source': 'fcm',
          'receivedAt': DateTime.now().toUtc().toIso8601String(),
          'frame': {
            'schemaVersion': 1,
            'eventId': eventId,
            'type': 'PushInvalidation',
            'aggregate': {'type': 'unknown', 'id': 'unknown', 'version': 0},
            'changeKinds': const <String>[],
            'queryKeys': const <String>['*'],
            'occurredAt': DateTime.now().toUtc().toIso8601String(),
          },
        }),
      );
      accepted = true;
    });
    return accepted;
  }

  Future<void> _recoverJournal() async {
    await _withJournalLock(_recoverJournalLocked);
  }

  Future<void> _recoverJournalLocked() async {
    if (_resyncing) {
      _recoveryRequested = true;
      return;
    }
    if (_processing) {
      _recoveryRequested = true;
      return;
    }
    _processing = true;
    try {
      do {
        _recoveryRequested = false;
        final prefs = await SharedPreferences.getInstance();
        final asyncPrefs = SharedPreferencesAsync();
        final watermarks = _readMap(prefs.getString(_watermarksKey));
        final cutoff = DateTime.now().toUtc().subtract(const Duration(days: 7));
        final journalKeys = (await asyncPrefs.getKeys())
            .where((key) => key.startsWith(_journalPrefix))
            .toList();
        for (final journalKey in journalKeys) {
          final record = _readMap(await asyncPrefs.getString(journalKey));
          if (record['state'] == 'APPLIED') {
            final appliedAt = DateTime.tryParse('${record['appliedAt'] ?? ''}');
            if (appliedAt != null && appliedAt.isBefore(cutoff)) {
              await asyncPrefs.remove(journalKey);
            }
            continue;
          }
          if (record['frame'] is! Map) continue;
          try {
            final frame = Map<String, dynamic>.from(record['frame'] as Map);
            record['state'] = 'PENDING';
            await asyncPrefs.setString(journalKey, jsonEncode(record));
            final keys = ((frame['queryKeys'] as List?) ?? const [])
                .map((e) => e.toString())
                .toSet();
            await _invalidate(keys, keys.contains('*'));
            record['state'] = 'INVALIDATIONS_APPLIED';
            await asyncPrefs.setString(journalKey, jsonEncode(record));
            final aggregate = frame['aggregate'];
            if (aggregate is Map) {
              final key = '${aggregate['type']}:${aggregate['id']}';
              final version = aggregate['version'] as int? ?? 0;
              final previous = watermarks[key] as int? ?? 0;
              if (version > previous + 1) await _invalidateAll();
              if (version > previous) watermarks[key] = version;
            }
            record['state'] = 'APPLIED';
            record['appliedAt'] = DateTime.now().toUtc().toIso8601String();
            record.remove('lastError');
            await prefs.setString(_watermarksKey, jsonEncode(watermarks));
            await asyncPrefs.setString(journalKey, jsonEncode(record));
          } catch (error) {
            record['lastError'] = error.toString();
            await asyncPrefs.setString(journalKey, jsonEncode(record));
            break;
          }
        }
      } while (_recoveryRequested);
    } finally {
      _processing = false;
    }
  }

  Future<T> _withJournalLock<T>(Future<T> Function() action) {
    final operation = _journalQueue.then<T>((_) => action());
    _journalQueue = operation.then<void>((_) {}, onError: (_, __) {});
    return operation;
  }

  Future<void> _invalidateAll() => _invalidate(const {'*'}, true);

  Future<void> _invalidate(Set<String> keys, bool dirtyAll) async {
    final invalidators = _invalidators.values.toList();
    for (var index = 0; index < invalidators.length; index += 4) {
      final end = (index + 4 < invalidators.length)
          ? index + 4
          : invalidators.length;
      await Future.wait(
        invalidators.sublist(index, end).map((fn) => fn(keys, dirtyAll)),
      );
    }
  }

  Future<void> _clearSensitiveState({
    bool Function()? isCurrent,
    bool clearAccountData = false,
  }) async {
    bool current() => isCurrent?.call() ?? true;
    for (final clearer in _cacheClearers.values.toList()) {
      if (!current()) return;
      await clearer(current);
    }
    if (!current()) return;
    final prefs = await SharedPreferences.getInstance();
    if (!current()) return;
    await prefs.remove('map_pisos_cache');
    if (!clearAccountData || !current()) return;
    // Lo que quede aquí es de la cuenta que termina: los planos cacheados
    // (los ids de laboratorio y aula se repiten entre instituciones) y el
    // diario de eventos, que `_recoverJournal` reproduciría en el
    // `startSession` de la cuenta siguiente.
    EspacioPlanoService.instance.limpiar();
    await _clearEventJournal(current);
  }

  Future<void> _clearEventJournal(bool Function() isCurrent) async {
    Future<void> purge() async {
      if (!isCurrent()) return;
      final asyncPrefs = SharedPreferencesAsync();
      final journalKeys = (await asyncPrefs.getKeys())
          .where((key) => key.startsWith(_journalPrefix))
          .toList();
      for (final journalKey in journalKeys) {
        if (!isCurrent()) return;
        await asyncPrefs.remove(journalKey);
      }
      if (!isCurrent()) return;
      final prefs = await SharedPreferences.getInstance();
      if (!isCurrent()) return;
      await prefs.remove(_watermarksKey);
    }

    try {
      // Se encola detrás de una recuperación en curso para que no reescriba
      // lo recién borrado, pero con plazo: esa recuperación invalida
      // consultas por red y el cierre de sesión no puede esperarla. Al vencer
      // se borra igual, y la purga encolada corre después; si para entonces
      // entró otra cuenta, `isCurrent` la detiene y conserva lo suyo.
      final queued = _withJournalLock(purge);
      await queued
          .then<void>((_) {}, onError: (_, __) {})
          .timeout(const Duration(seconds: 2), onTimeout: purge);
    } catch (_) {
      /* Limpiar el diario nunca puede impedir ni romper un cierre. */
    }
  }

  Map<String, dynamic> _readMap(String? value) {
    if (value == null) return <String, dynamic>{};
    try {
      return Map<String, dynamic>.from(jsonDecode(value) as Map);
    } catch (_) {
      return <String, dynamic>{};
    }
  }
}
