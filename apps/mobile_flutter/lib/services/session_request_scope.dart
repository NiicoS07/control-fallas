import 'dart:async';
import 'package:http/http.dart' as http;

class _ActiveSessionRequest {
  final http.Client client = http.Client();
  final aborted = Completer<http.Response>();
  final released = Completer<void>();
  void abort(Object error) {
    client.close();
    if (!aborted.isCompleted) aborted.completeError(error);
  }
}

/// Owns auth transports, not merely the Futures awaiting their responses.
/// On mobile Client.close force-closes the underlying IOClient/HttpClient.
class SessionRequestScope {
  SessionRequestScope({this.timeout = const Duration(seconds: 15)});
  final Duration timeout;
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
    final response = method == 'GET'
        ? request.client.get(uri, headers: headers)
        : request.client.post(uri, headers: headers, body: body);
    final deadline = Timer(
      timeout,
      () => request.abort(TimeoutException('Session request timeout', timeout)),
    );
    try {
      return await Future.any([response, request.aborted.future]);
    } finally {
      deadline.cancel();
      request.client.close();
      // Await the actual transport completion before releasing the scope or
      // letting a retry start. The response future is observed on both paths.
      await response.then<void>((_) {}, onError: (_, __) {});
      _active.remove(request);
      request.released.complete();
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
