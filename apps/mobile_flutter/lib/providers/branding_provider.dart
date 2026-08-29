import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../services/api_service.dart';

/// Snapshot de branding público de una institución (ticket 8).
///
/// Se persiste en `SharedPreferences` (no `FlutterSecureStorage`: este dato
/// es público, lo sirve un endpoint sin auth) junto al ETag devuelto por el
/// backend, para poder revalidar con `If-None-Match` en el próximo
/// login/resume sin volver a descargar nada si no cambió.
class BrandingSnapshot {
  final String? tenantSlug;
  final String displayName;
  final String availability;
  final Color primaryColor;
  final Color accentColor;
  final String? logoUrl;
  final int? brandingVersion;

  const BrandingSnapshot({
    required this.tenantSlug,
    required this.displayName,
    required this.availability,
    required this.primaryColor,
    required this.accentColor,
    required this.logoUrl,
    required this.brandingVersion,
  });

  bool get isSuspended => availability == 'SUSPENDED';

  Map<String, dynamic> toJson() => {
    'tenantSlug': tenantSlug,
    'displayName': displayName,
    'availability': availability,
    'primaryColor': primaryColor.toARGB32(),
    'accentColor': accentColor.toARGB32(),
    'logoUrl': logoUrl,
    'brandingVersion': brandingVersion,
  };

  factory BrandingSnapshot.fromJson(Map<String, dynamic> json) {
    return BrandingSnapshot(
      tenantSlug: json['tenantSlug'] as String?,
      displayName:
          json['displayName'] as String? ?? BrandingProvider.fallback.displayName,
      availability: json['availability'] as String? ?? 'AVAILABLE',
      primaryColor: Color(
        json['primaryColor'] as int? ?? BrandingProvider.fallback.primaryColor.toARGB32(),
      ),
      accentColor: Color(
        json['accentColor'] as int? ?? BrandingProvider.fallback.accentColor.toARGB32(),
      ),
      logoUrl: json['logoUrl'] as String?,
      brandingVersion: json['brandingVersion'] as int?,
    );
  }

  factory BrandingSnapshot.fromApi(Map<String, dynamic> data) {
    Color parseHex(String? hex, Color fallback) {
      if (hex == null) return fallback;
      final cleaned = hex.replaceFirst('#', '');
      final value = int.tryParse(
        cleaned.length == 6 ? 'FF$cleaned' : cleaned,
        radix: 16,
      );
      return value != null ? Color(value) : fallback;
    }

    return BrandingSnapshot(
      tenantSlug: data['slug'] as String?,
      displayName:
          data['displayName'] as String? ?? BrandingProvider.fallback.displayName,
      availability: data['availability'] as String? ?? 'AVAILABLE',
      primaryColor: parseHex(
        data['primaryColor'] as String?,
        BrandingProvider.fallback.primaryColor,
      ),
      accentColor: parseHex(
        data['accentColor'] as String?,
        BrandingProvider.fallback.accentColor,
      ),
      logoUrl: data['logoUrl'] as String?,
      brandingVersion: data['brandingVersion'] as int?,
    );
  }
}

/// Expone el branding dinámico de la institución (color primario/acento,
/// logo, nombre) a toda la app. Independiente del claro/oscuro, que sigue
/// viviendo en [ThemeProvider].
///
/// No corre su propio poller: se refresca puntualmente desde
/// `AuthProvider.login()` y `AuthProvider.checkAuth()`, reusando el ETag
/// cacheado para evitar descargas innecesarias (304 -> conserva snapshot).
class BrandingProvider extends ChangeNotifier {
  static const String _snapshotKey = 'branding_snapshot';
  static const String _etagKey = 'branding_etag';

  /// Branding genérico usado antes de la primera descarga exitosa, o si
  /// nunca se pudo contactar al backend (offline en el primer arranque).
  static const BrandingSnapshot fallback = BrandingSnapshot(
    tenantSlug: null,
    displayName: 'Control de Fallas',
    availability: 'AVAILABLE',
    primaryColor: Color(0xFF18181B), // Zinc 900, igual que AppTheme.lightPalette.primary
    accentColor: Color(0xFFF4F4F5), // Zinc 100, igual que AppTheme.lightPalette.accent
    logoUrl: null,
    brandingVersion: null,
  );

  final ApiService _apiService;

  BrandingSnapshot _snapshot = fallback;
  String? _etag;
  bool _isInitialized = false;

  BrandingProvider({ApiService? apiService})
    : _apiService = apiService ?? ApiService();

  BrandingSnapshot get snapshot => _snapshot;
  bool get isInitialized => _isInitialized;

  /// Carga el snapshot persistido (si existe) desde `SharedPreferences`.
  /// Debe llamarse una vez al arrancar la app, antes o en paralelo con
  /// `AuthProvider.checkAuth()`.
  Future<void> initialize() async {
    if (_isInitialized) return;
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_snapshotKey);
      if (raw != null && raw.isNotEmpty) {
        final decoded = jsonDecode(raw);
        if (decoded is Map) {
          _snapshot = BrandingSnapshot.fromJson(Map<String, dynamic>.from(decoded));
        }
      }
      _etag = prefs.getString(_etagKey);
    } catch (_) {
      // Sin preferencias disponibles: se queda con el fallback genérico.
    } finally {
      _isInitialized = true;
      notifyListeners();
    }
  }

  /// Descarga el branding público de [tenantSlug] y actualiza/persiste el
  /// snapshot. Nunca lanza: cualquier fallo de red deja el último snapshot
  /// conocido intacto, para no romper login/resume por esto.
  Future<void> refresh(String tenantSlug) async {
    try {
      final result = await _apiService.fetchBranding(tenantSlug, etag: _etag);
      if (result.notModified) return;
      final data = result.data;
      if (data == null) return;

      _snapshot = BrandingSnapshot.fromApi(data);
      _etag = result.etag;
      notifyListeners();

      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_snapshotKey, jsonEncode(_snapshot.toJson()));
      if (_etag != null) {
        await prefs.setString(_etagKey, _etag!);
      }
    } catch (_) {
      // Offline o backend caído: se conserva el último snapshot conocido
      // (cacheado o fallback). No debe propagar y tumbar login/checkAuth.
    }
  }
}
