/// Reglas de la ejecución de una SOLICITUD en el móvil: qué botón ofrecer por
/// equipo, cuándo exige el `detalle`, quién puede ejecutar, cerrar o
/// reabrirla, y qué bloquea el cierre.
///
/// Espejo a propósito de `apps/web/src/lib/tickets/solicitud-ejecucion.ts`
/// (que a su vez espeja a `authorize()` y `solicitud-command.ts` del
/// servidor): el servidor sigue siendo quien decide y responde 403/409/400 si
/// algo no calza. Esto solo evita que la pantalla ofrezca un botón que va a
/// fallar, igual que ya hace el resto de la app ocultando controles por rol
/// en vez de validar.
library;

const List<String> resultadosValidos = [
  'PENDIENTE',
  'APLICADO',
  'CON_FALLA',
  'OMITIDO',
];

bool esResultadoSolicitud(String? value) =>
    value != null && resultadosValidos.contains(value);

String resultadoLabel(String? resultado) {
  switch (resultado) {
    case 'APLICADO':
      return 'Aplicado';
    case 'CON_FALLA':
      return 'Con falla';
    case 'OMITIDO':
      return 'Omitido';
    default:
      return 'Pendiente';
  }
}

/// Espejo de `RESULTADOS_QUE_EXIGEN_DETALLE` del servidor.
bool exigeDetalle(String resultado) =>
    resultado == 'CON_FALLA' || resultado == 'OMITIDO';

/// Espejo de `authorize(..., 'SOLICITUD_EXECUTE', ...)`: solo el soporte
/// asignado, nunca el admin ni quien la pidió.
bool puedeEjecutarSolicitud({
  required String? userId,
  required String? userRol,
  required String? asignadoAId,
}) {
  return userId != null && userRol == 'SOPORTE_TECNICO' && asignadoAId == userId;
}

/// Espejo de `authorize(..., 'TICKET_CLOSE', ...)`: admin o soporte asignado.
bool puedeCerrarSolicitud({
  required String? userId,
  required String? userRol,
  required String? asignadoAId,
}) {
  if (userId == null) return false;
  if (userRol == 'ADMIN') return true;
  return userRol == 'SOPORTE_TECNICO' && asignadoAId == userId;
}

/// Espejo de `authorize(..., 'SOLICITUD_REOPEN', ...)`: admin o soporte
/// asignado, nunca la credencial que la pidió (reabrir resetea a PENDIENTE el
/// resultado de cada equipo seleccionado). Mismo predicado que
/// `puedeCerrarSolicitud` -- declarado aparte porque son acciones distintas
/// del servidor y conviene poder leer/probar cada una por su nombre.
bool puedeReabrirSolicitud({
  required String? userId,
  required String? userRol,
  required String? asignadoAId,
}) => puedeCerrarSolicitud(
  userId: userId,
  userRol: userRol,
  asignadoAId: asignadoAId,
);

/// Si corresponde ofrecer el botón "Reabrir solicitud": solo en una
/// SOLICITUD (una FALLA se reabre distinto) y solo cuando está CERRADA
/// (`POST .../reabrir` responde 409 desde cualquier otro estado).
bool muestraBotonReabrir({
  required String? tipo,
  required String estado,
  required String? userId,
  required String? userRol,
  required String? asignadoAId,
}) {
  if (tipo != 'SOLICITUD') return false;
  if (estado != 'CERRADO') return false;
  return puedeReabrirSolicitud(
    userId: userId,
    userRol: userRol,
    asignadoAId: asignadoAId,
  );
}

class ItemResultado {
  final int id;
  final int equipoId;
  final String? resultado;

  const ItemResultado({required this.id, required this.equipoId, this.resultado});
}

class EvaluacionCierreSolicitud {
  final List<ItemResultado> bloqueados;
  final List<ItemResultado> omitidos;

  const EvaluacionCierreSolicitud({required this.bloqueados, required this.omitidos});
}

/// Espejo de `evaluarCierreSolicitud` del servidor.
EvaluacionCierreSolicitud evaluarCierreSolicitud(List<ItemResultado> items) {
  return EvaluacionCierreSolicitud(
    bloqueados: items
        .where((item) =>
            item.resultado == null ||
            item.resultado == 'PENDIENTE' ||
            item.resultado == 'CON_FALLA')
        .toList(),
    omitidos: items.where((item) => item.resultado == 'OMITIDO').toList(),
  );
}

/// El cierre exige comentario en cuanto hay al menos un equipo omitido.
bool requiereComentarioAlCerrar(List<ItemResultado> items) =>
    evaluarCierreSolicitud(items).omitidos.isNotEmpty;

/// Espejo de la rama `if (ticket.laboratorioId)` de `close/route.ts`: una
/// solicitud de aula nunca exige categoría (excepción conocida, documentada
/// en el ticket del servidor); una de laboratorio la exige salvo que ya
/// traiga una desde que se creó.
bool necesitaCategoriaAlCerrar({
  required int? laboratorioId,
  int? categoriaMantencionId,
}) => laboratorioId != null && categoriaMantencionId == null;

sealed class AccionItemSolicitud {
  final String etiqueta;
  const AccionItemSolicitud(this.etiqueta);
}

class AccionResultado extends AccionItemSolicitud {
  final String resultado;
  const AccionResultado(this.resultado, super.etiqueta);
}

class AccionAbrirFalla extends AccionItemSolicitud {
  const AccionAbrirFalla(super.etiqueta);
}

/// Qué botones ofrecer para un equipo, según su resultado actual.
///
/// Una falla enlazada todavía abierta bloquea CUALQUIER cambio de resultado
/// de ese equipo, sea cual sea el resultado actual -- no solo cuando está
/// CON_FALLA (ver el comentario largo en la versión web de esta función para
/// el caso que lo exige: reabrir la falla enlazada y, por separado, reabrir
/// la solicitud repone el equipo a PENDIENTE sin tocar la falla). Lo que
/// corresponde ahí es el enlace a esa falla, nunca un botón.
List<AccionItemSolicitud> accionesDisponibles(
  String? resultado,
  bool tieneFallaAbierta,
) {
  if (tieneFallaAbierta) return const [];
  if (resultado == 'CON_FALLA') {
    return const [
      AccionResultado('PENDIENTE', 'Reintentar'),
      AccionAbrirFalla('Abrir falla enlazada'),
      AccionResultado('OMITIDO', 'Omitir'),
    ];
  }
  if (resultado == 'APLICADO' || resultado == 'OMITIDO') return const [];
  // null (no debería existir en una solicitud) y PENDIENTE: a marcar.
  return const [
    AccionResultado('APLICADO', 'Aplicado'),
    AccionResultado('CON_FALLA', 'Con falla'),
    AccionResultado('OMITIDO', 'Omitido'),
  ];
}

class FallaDerivadaResumen {
  final int id;
  final String estado;

  const FallaDerivadaResumen({required this.id, required this.estado});
}

/// La única falla enlazada todavía abierta de un equipo, si tiene una.
FallaDerivadaResumen? fallaAbiertaDe(List<FallaDerivadaResumen>? fallasDerivadas) {
  if (fallasDerivadas == null) return null;
  for (final falla in fallasDerivadas) {
    if (falla.estado != 'CERRADO' && falla.estado != 'CANCELADO') return falla;
  }
  return null;
}

const String textoCerradoConExcepciones =
    'Cerrada con excepciones: hubo equipos omitidos.';

/// Si corresponde mostrar el aviso de "cerrada con excepciones": solo tiene
/// sentido con la solicitud ya CERRADA y `cerradoConExcepciones` en `true`.
/// Sin color de problema a propósito -- el color se reserva para el estado.
bool muestraAvisoExcepciones({
  required String estado,
  bool? cerradoConExcepciones,
}) => estado == 'CERRADO' && (cerradoConExcepciones ?? false);
