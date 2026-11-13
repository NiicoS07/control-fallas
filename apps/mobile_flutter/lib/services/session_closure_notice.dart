import 'package:shared_preferences/shared_preferences.dart';

/// Solo texto conocido y una fecha: nunca datos del principal ni del token.
class SessionClosureNotice {
  const SessionClosureNotice(this.reason, this.at);
  static const _reasonKey = 'automatic_session_closure_reason';
  static const _atKey = 'automatic_session_closure_at';
  final String reason;
  final DateTime at;

  static int _generation = 0;
  static Future<void>? _queue;
  static Future<T> _serialize<T>(Future<T> Function() action) {
    final previous = _queue;
    final operation = previous == null
        ? action()
        : previous.then((_) => action());
    late final Future<void> barrier;
    barrier = operation.then<void>((_) {}, onError: (_, __) {}).whenComplete(
      () {
        if (identical(_queue, barrier)) _queue = null;
      },
    );
    _queue = barrier;
    return operation;
  }

  static String reasonFor(String? code) {
    if (code?.contains('TENANT_SUSPENDED') == true) {
      return 'Institución no disponible';
    }
    if (code?.contains('PASSWORD') == true) return 'Contraseña cambiada';
    if (code?.contains('INACTIVE') == true ||
        code?.contains('DELETED') == true) {
      return 'Cuenta desactivada';
    }
    if (code?.contains('SERVER_MISCONFIGURED') == true) {
      return 'Error de configuración del servidor';
    }
    if (code == 'SESSION_STORAGE_FAILED') return 'No se pudo guardar la sesión';
    if (code?.contains('AUTH_EXPIRED') == true) return 'Sesión vencida';
    if (code == 'LOGOUT') return 'Revocada por el servidor (cierre de sesión)';
    if (code == 'AUTH_REVOKED') return 'La sesión ya no es válida';
    if (code == 'AUTH_REQUIRED') {
      return 'El servidor requiere autenticar la sesión';
    }
    return 'Revocada por el servidor';
  }

  static Future<SessionClosureNotice?> load() async {
    final prefs = await SharedPreferences.getInstance();
    final reason = prefs.getString(_reasonKey);
    final at = DateTime.tryParse(prefs.getString(_atKey) ?? '');
    return reason != null && at != null
        ? SessionClosureNotice(reason, at)
        : null;
  }

  static Future<SessionClosureNotice> record(
    String? code, {
    bool Function()? isCurrent,
  }) {
    final generation = ++_generation;
    final notice = SessionClosureNotice(
      reasonFor(code),
      DateTime.now().toUtc(),
    );
    bool current() => generation == _generation && isCurrent?.call() != false;
    return _serialize(() async {
      if (!current()) return notice;
      final prefs = await SharedPreferences.getInstance();
      if (!current()) return notice;
      await prefs.setString(_reasonKey, notice.reason);
      if (current()) await prefs.setString(_atKey, notice.at.toIso8601String());
      if (!current()) {
        // Serialized before a newer record/clear, so this cleanup cannot
        // erase a new account's diagnostic.
        await prefs.remove(_reasonKey);
        await prefs.remove(_atKey);
      }
      return notice;
    });
  }

  static Future<void> clear() {
    _generation++;
    return _serialize(() async {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(_reasonKey);
      await prefs.remove(_atKey);
    });
  }

  String label({DateTime? now}) {
    final age = (now ?? DateTime.now()).toUtc().difference(at);
    final elapsed = age.inMinutes < 1
        ? 'ahora'
        : age.inHours < 1
        ? 'hace ${age.inMinutes} min'
        : age.inDays < 1
        ? 'hace ${age.inHours} h'
        : 'hace ${age.inDays} días';
    return 'Tu sesión se cerró: $reason · $elapsed';
  }
}
