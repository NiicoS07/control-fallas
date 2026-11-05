import 'package:flutter/foundation.dart' show visibleForTesting;

import '../models/laboratorio_model.dart';
import '../tickets/plano_equipos.dart';
import 'api_service.dart';

/// De dónde sale el plano que muestra el detalle de un ticket.
///
/// El ticket no trae el plano: hay que pedirlo aparte (`GET
/// /laboratorios/{id}` o `GET /aulas/{id}`, las mismas rutas que usa
/// `LabMapScreen`). El detalle se recarga seguido -- al reparar un equipo, y
/// solo cuando llega un evento en vivo del ticket -- y el plano no cambia en
/// esos casos, así que se cachea en memoria por un rato en vez de pedirlo en
/// cada refresco. Un plano que sí cambió (alguien movió equipos de puesto) se
/// toma en la siguiente carga, o antes con `refrescar: true`.
class EspacioPlanoService {
  EspacioPlanoService._();

  static final EspacioPlanoService instance = EspacioPlanoService._();

  static const Duration ventanaCache = Duration(minutes: 5);

  final Map<String, _Entrada> _cache = {};
  final Map<String, Future<PlanoEspacio?>> _enVuelo = {};

  final ApiService _apiService = ApiService();

  /// El plano del espacio del ticket. `null` cuando no se pudo cargar (sin
  /// red, 403, 404): el bloque del plano simplemente no se muestra.
  ///
  /// Dos cargas del mismo espacio a la vez comparten la misma petición: el
  /// detalle y el bloque del plano pueden pedirlo casi al mismo tiempo
  /// después de una recarga en vivo.
  Future<PlanoEspacio?> cargar({
    int? laboratorioId,
    int? aulaId,
    bool refrescar = false,
  }) {
    final esLaboratorio = laboratorioId != null;
    final id = laboratorioId ?? aulaId;
    if (id == null) return Future.value(null);
    final clave = claveEspacio(laboratorioId: laboratorioId, aulaId: aulaId)!;

    if (!refrescar) {
      final guardado = _cache[clave];
      if (guardado != null && guardado.vigente) {
        return Future.value(guardado.plano);
      }
      final enVuelo = _enVuelo[clave];
      if (enVuelo != null) return enVuelo;
    }

    final peticion = _pedir(clave, esLaboratorio, id);
    _enVuelo[clave] = peticion;
    return peticion;
  }

  /// El plano ya cacheado, sin pedir nada: lo usa el primer `build` para
  /// pintar el bloque sin un parpadeo de carga al volver al ticket.
  PlanoEspacio? enCache({int? laboratorioId, int? aulaId}) {
    final clave = claveEspacio(laboratorioId: laboratorioId, aulaId: aulaId);
    if (clave == null) return null;
    final guardado = _cache[clave];
    return guardado != null && guardado.vigente ? guardado.plano : null;
  }

  /// La clave de un espacio en la caché. **Lleva el origen del servidor**: el
  /// usuario puede cambiar de servidor desde el login (`ServerConfig`), y
  /// `lab:1` no es el mismo laboratorio en dos servidores distintos. Sin esto,
  /// durante la ventana de caché el detalle podía dibujar el plano del
  /// servidor anterior. Vale para la caché y para las peticiones en vuelo.
  ///
  /// `null` cuando no hay espacio que pedir.
  static String? claveEspacio({int? laboratorioId, int? aulaId}) {
    final id = laboratorioId ?? aulaId;
    if (id == null) return null;
    final tipo = laboratorioId != null ? 'lab' : 'aula';
    return '${ApiService.publicOrigin}|$tipo:$id';
  }

  Future<PlanoEspacio?> _pedir(String clave, bool esLaboratorio, int id) async {
    try {
      final json = esLaboratorio
          ? await _apiService.getLaboratorioById(id)
          : await _apiService.getAulaById(id);
      final plano = PlanoEspacio.desdeLayout(parseLayoutJson(json['layoutJson']));
      _cache[clave] = _Entrada(plano, DateTime.now());
      return plano;
    } catch (_) {
      // Un fallo no se cachea: el próximo intento vuelve a pedirlo.
      return null;
    } finally {
      _enVuelo.remove(clave);
    }
  }

  /// Vacía la caché. La llaman el cambio de servidor (`ServerConfig._apply`)
  /// y el cierre de sesión: la clave ya aísla por origen, pero un plano de
  /// otro servidor -- o de una sesión que ya no tiene permiso para verlo --
  /// no tiene por qué seguir en memoria.
  void limpiar() {
    _cache.clear();
    _enVuelo.clear();
  }

  /// Solo para pruebas: deja un plano en la caché como si lo hubiera traído
  /// el servidor actual, sin pedir nada por red.
  @visibleForTesting
  void sembrarParaPruebas(PlanoEspacio plano, {int? laboratorioId, int? aulaId}) {
    final clave = claveEspacio(laboratorioId: laboratorioId, aulaId: aulaId);
    if (clave == null) return;
    _cache[clave] = _Entrada(plano, DateTime.now());
  }
}

class _Entrada {
  final PlanoEspacio plano;
  final DateTime cargadoEn;

  const _Entrada(this.plano, this.cargadoEn);

  bool get vigente =>
      DateTime.now().difference(cargadoEn) < EspacioPlanoService.ventanaCache;
}
