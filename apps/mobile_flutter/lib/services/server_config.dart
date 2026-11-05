import 'package:shared_preferences/shared_preferences.dart';

import 'api_service.dart';
import 'espacio_plano_service.dart';
import 'realtime_service.dart';

/// Resultado de validar la URL de un servidor escrita por el usuario.
class ServerUrlResult {
  final String? url;
  final String? error;
  const ServerUrlResult.ok(String this.url) : error = null;
  const ServerUrlResult.error(String this.error) : url = null;
  bool get ok => url != null;
}

/// Servidor al que apunta la app. Por defecto el compilado (producción);
/// el usuario puede cambiarlo desde el login (p. ej. a su PC en la LAN).
class ServerConfig {
  static const _prefsKey = 'server_url_override_v1';
  static const presets = <String, String>{
    'Producción': 'https://control-fallas.dev',
    'Local (emulador Android)': 'http://10.0.2.2:3000',
  };

  static final String defaultUrl = ApiService.publicOrigin;

  /// Misma política que el escritorio: solo http/https, sin credenciales,
  /// ruta ni fragmento; `http` solo para localhost y redes privadas.
  static ServerUrlResult validate(String input) {
    final raw = input.trim();
    final uri = Uri.tryParse(raw);
    if (raw.isEmpty || uri == null || !uri.hasScheme || uri.host.isEmpty) {
      return const ServerUrlResult.error('La dirección no es válida');
    }
    if (uri.scheme != 'http' && uri.scheme != 'https') {
      return const ServerUrlResult.error('Solo se permite http o https');
    }
    if (uri.userInfo.isNotEmpty) {
      return const ServerUrlResult.error('No incluyas usuario ni contraseña');
    }
    if (uri.hasFragment || uri.hasQuery) {
      return const ServerUrlResult.error('No incluyas parámetros ni fragmento');
    }
    if (uri.path.isNotEmpty && uri.path != '/') {
      return const ServerUrlResult.error('No incluyas una ruta');
    }
    if (uri.scheme == 'http' && !_isLocalHost(uri.host)) {
      return const ServerUrlResult.error(
        'http solo se permite en localhost o en una red local; usa https',
      );
    }
    final port = uri.hasPort ? ':${uri.port}' : '';
    return ServerUrlResult.ok('${uri.scheme}://${uri.host}$port');
  }

  static bool _isLocalHost(String host) {
    if (host == 'localhost' || host == '::1' || host.endsWith('.local')) {
      return true;
    }
    final parts = host.split('.');
    if (parts.length != 4) return false;
    final n = parts.map(int.tryParse).toList();
    if (n.any((v) => v == null || v < 0 || v > 255)) return false;
    final a = n[0]!, b = n[1]!;
    return a == 10 ||
        a == 127 ||
        (a == 192 && b == 168) ||
        (a == 172 && b >= 16 && b <= 31);
  }

  /// Aplica la URL guardada. Se llama en `main()` antes de crear servicios.
  static Future<void> load() async {
    try {
      final saved = (await SharedPreferences.getInstance()).getString(_prefsKey);
      if (saved != null && validate(saved).ok) _apply(saved);
    } catch (_) {
      // Sin almacenamiento disponible: se usa el servidor por defecto.
    }
  }

  static String get current => ApiService.publicOrigin;
  static bool get isCustom => current != defaultUrl;

  /// Guarda y aplica la URL (o vuelve a la de fábrica con `null`).
  static Future<void> save(String? url) async {
    final prefs = await SharedPreferences.getInstance();
    if (url == null || url == defaultUrl) {
      await prefs.remove(_prefsKey);
      _apply(defaultUrl);
    } else {
      await prefs.setString(_prefsKey, url);
      _apply(url);
    }
  }

  static void _apply(String url) {
    ApiService.publicOrigin = url;
    RealtimeService.origin = url;
    // Lo cacheado es del servidor anterior: los ids de laboratorio y aula se
    // repiten entre servidores, así que un plano viejo podría dibujarse como
    // si fuera del nuevo.
    EspacioPlanoService.instance.limpiar();
  }
}
