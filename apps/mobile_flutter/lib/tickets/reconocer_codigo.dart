/// Qué hacer con el código que el técnico escaneó o escribió cuando no es
/// el del equipo que eligió, y cómo leer el error del servidor al iniciar
/// una reparación.
///
/// Vive aparte de la pantalla para poder probarlo con un servicio simulado:
/// el orden de las preguntas importa (primero los equipos del propio ticket,
/// solo después el servidor) y es justo lo que no se puede comprobar mirando
/// una captura.
library;

import 'escaneo_equipo.dart';

/// Un equipo del ticket, con lo justo para comparar códigos y nombrarlo.
class EquipoDelTicket {
  final int equipoId;
  final String nombre;
  final String? codigo;
  final String? posicion;

  const EquipoDelTicket({
    required this.equipoId,
    required this.nombre,
    this.codigo,
    this.posicion,
  });
}

/// Un equipo que el servidor reconoció, de la misma institución.
class EquipoConocido {
  final String? tipo;
  final String? laboratorio;
  final String? aula;
  final String? posicion;

  const EquipoConocido({this.tipo, this.laboratorio, this.aula, this.posicion});
}

/// De dónde sale "qué equipo es este código". En la app lo resuelve
/// `ApiService.buscarEquipoPorCodigo`, que ya está acotado por institución;
/// en las pruebas, un doble.
typedef BuscadorDeEquipo = Future<EquipoConocido?> Function(String codigo);

sealed class CodigoReconocido {
  const CodigoReconocido();
}

/// El código es el del equipo elegido: se puede iniciar la reparación.
class CodigoDelEquipoElegido extends CodigoReconocido {
  const CodigoDelEquipoElegido();
}

/// Es de otro equipo del MISMO ticket: no hay nada que corregir salvo la
/// selección, así que el mensaje manda a seleccionarlo y la pantalla lo
/// resalta.
class CodigoDeOtroItem extends CodigoReconocido {
  final int equipoId;
  final String mensaje;

  const CodigoDeOtroItem({required this.equipoId, required this.mensaje});
}

/// Es de un equipo de la institución que no está en este ticket.
class CodigoDeOtroEquipo extends CodigoReconocido {
  final String mensaje;

  const CodigoDeOtroEquipo(this.mensaje);
}

/// Ningún equipo que esta cuenta pueda ver. El servidor responde igual para
/// "no existe" y para "es de otra institución", así que acá tampoco se
/// distinguen.
class CodigoDesconocido extends CodigoReconocido {
  final String mensaje;

  const CodigoDesconocido(this.mensaje);
}

/// Reconoce un código leído. Pregunta primero por los equipos del propio
/// ticket -- que la app ya tiene en memoria -- y solo baja al servidor
/// cuando no es ninguno de ellos.
Future<CodigoReconocido> reconocerCodigo({
  required String codigo,
  required int equipoElegidoId,
  required List<EquipoDelTicket> equipos,
  required BuscadorDeEquipo buscar,
}) async {
  final normalizado = normalizarCodigoEquipo(codigo);

  for (final equipo in equipos) {
    final suyo = equipo.codigo;
    if (suyo == null || normalizarCodigoEquipo(suyo) != normalizado) continue;
    if (equipo.equipoId == equipoElegidoId) return const CodigoDelEquipoElegido();
    return CodigoDeOtroItem(
      equipoId: equipo.equipoId,
      mensaje: mensajeEquipoDeOtroItem(
        tipo: equipo.nombre,
        posicion: equipo.posicion,
      ),
    );
  }

  final ajeno = await buscar(normalizado);
  if (ajeno == null) return CodigoDesconocido(mensajeCodigoDesconocido);
  return CodigoDeOtroEquipo(
    mensajeEquipoFueraDelTicket(
      tipo: ajeno.tipo,
      ubicacion: ubicacionLegible(
        laboratorio: ajeno.laboratorio,
        aula: ajeno.aula,
        posicion: ajeno.posicion,
      ),
    ),
  );
}

/// Cómo leer el error del servidor al iniciar la reparación de un equipo
/// (`PATCH /tickets/items/{id}` con `action: start_repair`).
sealed class FalloIniciarReparacion {
  const FalloIniciarReparacion();
}

/// 400: el código no corresponde al equipo del item. La pantalla pasa a
/// reconocer de quién es.
class CodigoNoEsDelEquipo extends FalloIniciarReparacion {
  const CodigoNoEsDelEquipo();
}

/// 409: el equipo es el correcto pero ya no admite iniciar reparación.
class NoAdmiteIniciar extends FalloIniciarReparacion {
  final String mensaje;

  const NoAdmiteIniciar(this.mensaje);
}

/// Cualquier otra cosa (403, 500, sin red): se muestra tal cual la mandó el
/// servidor, que ya viene en español.
class FalloInesperado extends FalloIniciarReparacion {
  final String mensaje;

  const FalloInesperado(this.mensaje);
}

FalloIniciarReparacion interpretarFalloIniciarReparacion({
  required int statusCode,
  required String mensaje,
  Map<String, dynamic>? details,
}) {
  if (statusCode == 400) return const CodigoNoEsDelEquipo();
  if (statusCode == 409) {
    return NoAdmiteIniciar(
      mensajeNoAdmiteIniciarReparacion(
        estadoItem: details?['itemStatus']?.toString(),
        estadoTicket: details?['ticketStatus']?.toString(),
      ),
    );
  }
  return FalloInesperado(mensaje);
}
