/// El código de un equipo: cómo se normaliza lo que el técnico escribe a
/// mano y qué se le dice cuando el código no es el del equipo que eligió.
///
/// Los mensajes viven acá, en funciones puras, por la misma razón que el
/// resto de `lib/tickets/`: son texto que el técnico lee en la sala, con el
/// equipo delante, y se prueban sin levantar la pantalla. Nunca llevan
/// códigos crudos del servidor (400/404/409) ni nombres de campo.
library;

import 'estados.dart';

/// Normaliza un código escrito a mano: sin espacios alrededor y en
/// mayúsculas, como lo genera el servidor (`generarCodigoQR` termina en
/// `.toUpperCase()`). También colapsa los espacios internos, que es lo que
/// aparece al dictar un código ("EQP - 123").
String normalizarCodigoEquipo(String valor) =>
    valor.trim().replaceAll(RegExp(r'\s+'), '').toUpperCase();

/// Si el código sirve para intentar algo con el servidor.
bool codigoEquipoUtilizable(String valor) =>
    normalizarCodigoEquipo(valor).isNotEmpty;

/// Cómo se nombra un espacio en los mensajes ("el Laboratorio 3",
/// "el Aula B-12"), con la posición si el plano la tiene.
String ubicacionLegible({
  String? laboratorio,
  String? aula,
  String? posicion,
}) {
  final espacio = (laboratorio?.trim().isNotEmpty ?? false)
      ? laboratorio!.trim()
      : (aula?.trim().isNotEmpty ?? false)
          ? aula!.trim()
          : null;
  final puesto = posicion?.trim();
  if (espacio == null) {
    return puesto != null && puesto.isNotEmpty ? puesto : 'otra ubicación';
  }
  if (puesto == null || puesto.isEmpty) return espacio;
  return '$espacio ($puesto)';
}

/// El código es de un equipo de la institución que NO está en este ticket.
///
/// `tipo` y `ubicacion` salen del equipo que el servidor reconoció; si no se
/// sabe el tipo, el mensaje sigue siendo útil con la ubicación sola.
String mensajeEquipoFueraDelTicket({String? tipo, String? ubicacion}) {
  final queEs = (tipo?.trim().isNotEmpty ?? false) ? tipo!.trim() : 'un equipo';
  final donde = (ubicacion?.trim().isNotEmpty ?? false)
      ? ' de ${ubicacion!.trim()}'
      : '';
  return 'Ese es $queEs$donde, no está en este ticket.';
}

/// El código es de otro equipo del MISMO ticket: el técnico eligió uno y
/// escaneó el de al lado. Ahí no hay nada que corregir salvo la selección.
String mensajeEquipoDeOtroItem({String? tipo, String? posicion}) {
  final queEs = (tipo?.trim().isNotEmpty ?? false) ? tipo!.trim() : 'otro equipo';
  final donde = (posicion?.trim().isNotEmpty ?? false)
      ? ' (${posicion!.trim()})'
      : '';
  return 'Ese código es de $queEs$donde, que también está en este ticket: '
      'selecciónalo en la lista o en el plano para repararlo.';
}

/// El código no corresponde a ningún equipo que esta cuenta pueda ver. El
/// servidor responde igual para "no existe" y para "es de otra institución"
/// (a propósito), así que el mensaje no afirma ninguna de las dos.
String get mensajeCodigoDesconocido =>
    'Ese código no corresponde a ningún equipo de tu institución. '
    'Revisa la etiqueta o escríbelo de nuevo.';

/// El equipo sí es el del ticket, pero ya no admite iniciar reparación
/// (409 del servidor): casi siempre porque alguien ya la inició o porque el
/// ticket cambió de estado mientras el técnico miraba la pantalla.
String mensajeNoAdmiteIniciarReparacion({
  String? estadoItem,
  String? estadoTicket,
}) {
  if (estadoItem == 'EN_REVISION') {
    return 'Este equipo ya está en reparación.';
  }
  if (estadoItem == 'REPARADO' || estadoItem == 'CERRADO') {
    return 'Este equipo ya quedó reparado: no hay reparación que iniciar.';
  }
  if (estadoTicket != null && esTicketCerrado(estadoTicket)) {
    return 'El ticket ya está cerrado: no se puede iniciar una reparación.';
  }
  return 'Este equipo ya no admite iniciar reparación. Recarga el ticket '
      'para ver cómo quedó.';
}

/// Los items usan estados de ticket, el equipo usa estados técnicos.
/// Coincide con PATCH /tickets/items/:id; cerrar normaliza Reparado a OK.
enum AccionReparacion { iniciar, resolver }

AccionReparacion? accionReparacionDisponible({
  required String estadoItem,
  required String estadoTicket,
  required bool esPropietario,
  bool esSolicitud = false,
}) {
  if (!esPropietario || esSolicitud || esTicketCerrado(estadoTicket)) {
    return null;
  }
  if (estadoItem == 'PENDIENTE' &&
      (estadoTicket == 'PENDIENTE' || estadoTicket == 'EN_REVISION')) {
    return AccionReparacion.iniciar;
  }
  if (estadoItem == 'EN_REVISION' && estadoTicket == 'EN_REVISION') {
    return AccionReparacion.resolver;
  }
  return null;
}

String estadoTecnicoDelItem(String estadoItem) => switch (estadoItem) {
  'PENDIENTE' => 'FALLA_REPORTADA',
  'EN_REVISION' => 'EN_REPARACION',
  'REPARADO' => 'REPARADO',
  _ => 'OK',
};
