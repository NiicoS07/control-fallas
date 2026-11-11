import 'dart:async';
import 'dart:io' show HttpClient;

import 'package:flutter/foundation.dart' show debugPrint;
import 'package:http/http.dart' as http;
import 'package:http/io_client.dart' show IOClient;

class _ActiveSessionRequest {
  // El transporte es propio (no el `http.Client()` por defecto) para poder
  // volver a cerrarlo: ver `closeTransport`.
  _ActiveSessionRequest() : _httpClient = HttpClient() {
    client = IOClient(_httpClient);
  }

  // Escalera de reintentos del cierre, en milisegundos. Agotada, se repite en
  // la última demora mientras el transporte siga sin terminar.
  static const _recloseDelays = <int>[10, 25, 50, 100, 200, 400, 800, 1600];

  final HttpClient _httpClient;
  late final http.Client client;
  final aborted = Completer<http.Response>();
  final released = Completer<void>();
  late final Future<void> _transport;
  bool _settled = false;
  int _recloseAttempt = 0;
  Timer? _reclose;

  Future<http.Response> start(
    String method,
    Uri uri,
    Map<String, String> headers,
    String? body,
  ) {
    final response = method == 'GET'
        ? client.get(uri, headers: headers)
        : client.post(uri, headers: headers, body: body);
    // El transporte real se observa aquí, no solo el Future que espera la
    // respuesta: el llamador puede abandonarla por la cancelación.
    _transport = response.then<void>(
      (_) => _settle(),
      onError: (_, __) => _settle(),
    );
    return response;
  }

  void abort(Object error) {
    closeTransport();
    if (!aborted.isCompleted) aborted.completeError(error);
  }

  /// `HttpClient.close(force: true)` solo cancela las conexiones que ya
  /// existen, y `Socket.startConnect` resuelve de forma asíncrona: una
  /// cancelación puede caer antes de que el socket nazca, y entonces nadie lo
  /// cierra y la respuesta queda pendiente para siempre. Por eso el cierre se
  /// repite —con la escalera de demoras primero y después cada
  /// `_recloseDelays.last`— mientras el transporte no termine: esa conexión
  /// tardía puede tardar segundos en nacer en una red móvil, y rendirse
  /// dejaría vivo su socket y su cliente. El reintento se detiene en cuanto el
  /// transporte asienta (`_settle`), que es lo que ocurre al cerrarlo.
  void closeTransport() {
    _reclose?.cancel();
    _reclose = null;
    client.close();
    if (_settled) return;
    _httpClient.close(force: true);
    final index = _recloseAttempt < _recloseDelays.length
        ? _recloseAttempt++
        : _recloseDelays.length - 1;
    _reclose = Timer(
      Duration(milliseconds: _recloseDelays[index]),
      closeTransport,
    );
  }

  /// Espera a que el transporte termine, pero con un plazo acotado: liberar el
  /// scope no puede depender de una petición colgada porque `logout()` y
  /// `endSession()` esperan aquí.
  Future<void> awaitTransport(Duration limit) async {
    if (_settled) return;
    final expired = Completer<void>();
    final timer = Timer(limit, () {
      if (!expired.isCompleted) expired.complete();
    });
    final finished = await Future.any([
      _transport.then((_) => true),
      expired.future.then((_) => false),
    ]);
    timer.cancel();
    if (!finished) {
      debugPrint(
        '[session] transporte cancelado sin cerrar en ${limit.inMilliseconds} ms: '
        'scope liberado igualmente',
      );
    }
  }

  void release() {
    if (!released.isCompleted) released.complete();
  }

  void _settle() {
    _settled = true;
    _reclose?.cancel();
    _reclose = null;
  }
}

/// Owns auth transports, not merely the Futures awaiting their responses.
/// On mobile Client.close force-closes the underlying IOClient/HttpClient.
class SessionRequestScope {
  SessionRequestScope({this.timeout = const Duration(seconds: 15)});
  final Duration timeout;
  // Plazo de seguridad para dar por liberada una petición ya cancelada.
  static const _cancelledTransportLimit = Duration(seconds: 1);
  final Set<_ActiveSessionRequest> _active = {};
  bool _closed = false;

  Future<http.Response> send(
    String method,
    Uri uri, {
    required Map<String, String> headers,
    String? body,
  }) async {
    if (_closed) throw http.ClientException('Session request cancelled');
    final request = _ActiveSessionRequest();
    _active.add(request);
    final response = request.start(method, uri, headers, body);
    final deadline = Timer(
      timeout,
      () => request.abort(TimeoutException('Session request timeout', timeout)),
    );
    try {
      return await Future.any([response, request.aborted.future]);
    } finally {
      deadline.cancel();
      request.closeTransport();
      await request.awaitTransport(_cancelledTransportLimit);
      _active.remove(request);
      request.release();
    }
  }

  Future<void> close() {
    _closed = true;
    final requests = _active.toList();
    for (final request in requests) {
      request.abort(http.ClientException('Session request cancelled'));
    }
    return Future.wait(requests.map((request) => request.released.future));
  }
}
