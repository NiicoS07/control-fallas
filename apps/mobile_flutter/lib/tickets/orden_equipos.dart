/// En qué orden se muestran los equipos de un ticket en el móvil.
///
/// Vive aparte de las pantallas, sin depender de Flutter ni de los modelos,
/// porque es la regla que el técnico ve cambiar al reparar un equipo y
/// conviene poder probarla sola (igual que `solicitud_ejecucion.dart`).
///
/// El criterio: primero el grupo (lo que está en curso arriba, lo terminado
/// abajo), después la posición en el plano del laboratorio -- el técnico
/// recorre la sala en ese orden -- y por último el id, para que el orden sea
/// total y la lista no baile entre recargas.
library;

/// Grupos de los equipos de una FALLA, en el orden en que se muestran.
enum GrupoFalla {
  /// `EN_REVISION`: el técnico ya lo tiene abierto, va primero.
  enReparacion,

  /// `PENDIENTE` (y cualquier estado que la app no conozca): falta repararlo.
  conFalla,

  /// `REPARADO` / `CERRADO`: terminado, va al final y colapsado.
  reparado,
}

/// Grupos de los equipos de una SOLICITUD, en el orden en que se muestran.
enum GrupoSolicitud {
  /// `CON_FALLA`: lo que salió mal, lo primero que hay que mirar.
  conFalla,

  /// `PENDIENTE` (o sin resultado todavía): falta ejecutarlo.
  pendiente,

  /// `OMITIDO`: decidido, pero deja el cierre "con excepciones".
  omitido,

  /// `APLICADO`: listo.
  aplicado,
}

/// Un estado desconocido se trata como pendiente a propósito: es algo que
/// todavía pide atención, así que no se esconde al final con lo terminado.
GrupoFalla grupoFalla(String estado) {
  switch (estado) {
    case 'EN_REVISION':
      return GrupoFalla.enReparacion;
    case 'REPARADO':
    case 'CERRADO':
      return GrupoFalla.reparado;
    default:
      return GrupoFalla.conFalla;
  }
}

GrupoSolicitud grupoSolicitud(String? resultado) {
  switch (resultado) {
    case 'CON_FALLA':
      return GrupoSolicitud.conFalla;
    case 'OMITIDO':
      return GrupoSolicitud.omitido;
    case 'APLICADO':
      return GrupoSolicitud.aplicado;
    default:
      return GrupoSolicitud.pendiente;
  }
}

/// Clave de orden de un equipo: grupo, posición en el plano y id.
///
/// `posicion` es `null` cuando el equipo no está ubicado en el plano (o el
/// espacio no tiene plano): esos van al final de su grupo, nunca mezclados
/// entre los ubicados.
class ClaveOrdenEquipo implements Comparable<ClaveOrdenEquipo> {
  final int grupo;
  final int? posicion;
  final int id;

  const ClaveOrdenEquipo({
    required this.grupo,
    required this.id,
    this.posicion,
  });

  @override
  int compareTo(ClaveOrdenEquipo otra) {
    if (grupo != otra.grupo) return grupo.compareTo(otra.grupo);
    final propia = posicion;
    final ajena = otra.posicion;
    if (propia != ajena) {
      if (propia == null) return 1;
      if (ajena == null) return -1;
      return propia.compareTo(ajena);
    }
    return id.compareTo(otra.id);
  }
}

/// Ordena sin tocar la lista original. El comparador es un orden total (el id
/// desempata siempre), así que no depende de que `List.sort` sea estable.
List<T> ordenarEquipos<T>(
  Iterable<T> items,
  ClaveOrdenEquipo Function(T item) clave,
) {
  final ordenados = items.toList();
  ordenados.sort((a, b) => clave(a).compareTo(clave(b)));
  return ordenados;
}

/// Los equipos de una FALLA, repartidos entre los que el técnico todavía
/// trabaja y los ya terminados (que la pantalla muestra colapsados al final).
class EquiposFalla<T> {
  /// En reparación y después con falla, ya ordenados.
  final List<T> enCurso;

  /// Reparados o cerrados, ya ordenados.
  final List<T> reparados;

  const EquiposFalla({required this.enCurso, required this.reparados});

  /// Todos, en el orden en que se muestran si no se colapsa nada.
  List<T> get todos => [...enCurso, ...reparados];
}

EquiposFalla<T> ordenarEquiposFalla<T>(
  Iterable<T> items, {
  required String Function(T item) estado,
  required int Function(T item) id,
  required int? Function(T item) posicion,
}) {
  final ordenados = ordenarEquipos(
    items,
    (item) => ClaveOrdenEquipo(
      grupo: grupoFalla(estado(item)).index,
      posicion: posicion(item),
      id: id(item),
    ),
  );
  return EquiposFalla(
    enCurso: ordenados
        .where((item) => grupoFalla(estado(item)) != GrupoFalla.reparado)
        .toList(),
    reparados: ordenados
        .where((item) => grupoFalla(estado(item)) == GrupoFalla.reparado)
        .toList(),
  );
}

List<T> ordenarEquiposSolicitud<T>(
  Iterable<T> items, {
  required String? Function(T item) resultado,
  required int Function(T item) id,
  required int? Function(T item) posicion,
}) {
  return ordenarEquipos(
    items,
    (item) => ClaveOrdenEquipo(
      grupo: grupoSolicitud(resultado(item)).index,
      posicion: posicion(item),
      id: id(item),
    ),
  );
}
