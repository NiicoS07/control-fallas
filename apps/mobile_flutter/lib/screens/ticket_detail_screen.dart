import 'package:flutter/material.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import '../services/api_service.dart';
import '../services/espacio_plano_service.dart';
import '../services/realtime_service.dart';
import '../models/ticket_model.dart';
import '../theme/app_theme.dart';
import '../utils/message_helper.dart';
import '../widgets/animated_widgets.dart';
import '../providers/tickets_provider.dart';
import '../tickets/escaneo_equipo.dart';
import '../tickets/orden_equipos.dart';
import '../tickets/plano_equipos.dart';
import '../tickets/reconocer_codigo.dart';
import '../tickets/solicitud_ejecucion.dart' as reglas;
import '../utils/reload_sequence.dart';
import '../widgets/solicitud_cerrar.dart';
import '../widgets/solicitud_equipos.dart';
import '../widgets/solicitud_reabrir.dart';
import '../widgets/solicitud_convertida_aviso.dart';
import '../widgets/ticket_mapa_equipos.dart';
import '../widgets/tipo_reporte_badge.dart';
import '../providers/auth_provider.dart';
import 'qr_scanner_screen.dart';
import 'lab_map_screen.dart';
import 'ticket_chat_screen.dart';
import 'mantencion_detail_screen.dart';

class TicketDetailScreen extends StatelessWidget {
  final Ticket ticket;
  const TicketDetailScreen({super.key, required this.ticket});
  @override
  Widget build(BuildContext context) => ticket.mantencionProgramada
      ? MantencionDetailScreen(ticket: ticket)
      : _TicketDetalleLegacy(ticket: ticket);
}

class _TicketDetalleLegacy extends StatefulWidget {
  final Ticket ticket;

  const _TicketDetalleLegacy({Key? key, required this.ticket}) : super(key: key);

  @override
  State<_TicketDetalleLegacy> createState() => _TicketDetailScreenState();
}

class _TicketDetailScreenState extends State<_TicketDetalleLegacy> {
  final ApiService _apiService = ApiService();
  late Ticket _ticket;
  bool _isLoading = false;
  Map<int, TextEditingController> _notesControllers = {};
  String? _currentUserId;
  bool _isOwner = false;
  int _reloadSequence = 0;

  /// El plano del laboratorio o aula del ticket. No viene dentro del ticket:
  /// se pide aparte y se cachea (ver `EspacioPlanoService`), así que una
  /// recarga en vivo del ticket no vuelve a pedirlo.
  PlanoEspacio? _plano;
  bool _cargandoPlano = false;

  /// El equipo seleccionado: se resalta en el plano y en la lista, y es el
  /// puente entre los dos (tocar el plano selecciona en la lista y al revés).
  int? _equipoSeleccionado;

  /// La sección "Reparados (N)" arranca colapsada.
  bool _reparadosAbiertos = false;

  /// Tras escanear un código que no es de este ticket, el plano resalta solo
  /// los equipos que todavía faltan. Se apaga en cuanto el técnico toca algo.
  bool _resaltarFaltantes = false;

  /// Una clave por item del ticket (no por equipo: dos items podrían apuntar
  /// al mismo equipo y dos GlobalKey iguales revientan el árbol), para poder
  /// desplazar la lista hasta su ficha.
  final Map<int, GlobalKey> _clavesItem = {};

  @override
  void initState() {
    super.initState();
    _ticket = widget.ticket;

    // Cargar usuario actual y verificar si es propietario
    _loadCurrentUser();
    _cargarPlano();

    // Inicializar controladores para cada equipo EN_REVISION
    for (var item in _ticket.itemsEquipo) {
      if (item.estado == 'EN_REVISION') {
        _notesControllers[item.id] = TextEditingController(
          text: item.notasTecnico ?? '',
        );
      }
    }

    RealtimeService.instance.registerInvalidator(
      'ticket-detail-${widget.ticket.id}',
      (queryKeys, dirtyAll) async {
        if (dirtyAll ||
            RealtimeService.invalidatesTicket(queryKeys, widget.ticket.id)) {
          await _reloadTicket(showLoading: false);
        }
      },
    );
    RealtimeService.instance.registerScope(
      'ticket-detail-${widget.ticket.id}',
      'ticket',
      resourceId: widget.ticket.id.toString(),
    );
  }

  // Cargar usuario actual y verificar si es propietario del ticket
  Future<void> _verMantencionConvertida(int id) async {
    try {
      final json = await _apiService.getTicketById(id.toString());
      if (!mounted) return;
      await Navigator.of(context).push(MaterialPageRoute(builder: (_) => TicketDetailScreen(ticket: Ticket.fromJson(json))));
    } catch (e) {
      if (mounted) {
        await MessageHelper.showError(context, 'No se pudo abrir la mantención', e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  Future<void> _loadCurrentUser() async {
    try {
      final currentUser = await _apiService.getCurrentUser();
      final userId = currentUser['id'];

      setState(() {
        _currentUserId = userId.toString();
        _isOwner =
            _ticket.asignado != null && _currentUserId == _ticket.asignado!.id;
      });
    } catch (e) {
      // Error al cargar usuario actual
    }
  }

  /// Pide el plano del espacio del ticket (si tiene uno). Sale del caché
  /// cuando ya se cargó hace poco, así que volver al ticket o recargarlo no
  /// cuesta otra petición.
  Future<void> _cargarPlano() async {
    final laboratorioId = _ticket.laboratorioId;
    final aulaId = _ticket.aulaId;
    if (laboratorioId == null && aulaId == null) return;

    final enCache = EspacioPlanoService.instance.enCache(
      laboratorioId: laboratorioId,
      aulaId: aulaId,
    );
    if (enCache != null) {
      setState(() => _plano = enCache);
      return;
    }

    setState(() => _cargandoPlano = true);
    final plano = await EspacioPlanoService.instance.cargar(
      laboratorioId: laboratorioId,
      aulaId: aulaId,
    );
    if (!mounted) return;
    setState(() {
      _plano = plano;
      _cargandoPlano = false;
    });
  }

  GlobalKey _claveItem(int itemId) =>
      _clavesItem.putIfAbsent(itemId, () => GlobalKey());

  TicketEquipmentItem? _itemDeEquipo(int equipoId) {
    for (final item in _ticket.itemsEquipo) {
      if (item.equipoId == equipoId) return item;
    }
    return null;
  }

  /// Selecciona un equipo desde el plano o desde la lista: lo resalta en los
  /// dos lados, abre la sección de reparados si estaba ahí y desplaza la
  /// lista hasta su ficha.
  void _seleccionarEquipo(int equipoId, {bool desplazar = true}) {
    final item = _itemDeEquipo(equipoId);
    final enReparados =
        item != null && grupoFalla(item.estado) == GrupoFalla.reparado;
    setState(() {
      _equipoSeleccionado = _equipoSeleccionado == equipoId ? null : equipoId;
      _resaltarFaltantes = false;
      if (_equipoSeleccionado != null && enReparados) _reparadosAbiertos = true;
    });
    if (!desplazar || _equipoSeleccionado == null || item == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final contexto = _clavesItem[item.id]?.currentContext;
      if (contexto != null) {
        Scrollable.ensureVisible(
          contexto,
          duration: const Duration(milliseconds: 300),
          alignment: 0.1,
        );
      }
    });
  }

  /// Los equipos del ticket tal como los muestra el bloque del plano.
  List<EquipoEnPlano> _equiposParaPlano(AppColorPalette palette) {
    final items = _resaltarFaltantes
        ? _ticket.itemsEquipo
              .where((item) => grupoFalla(item.estado) != GrupoFalla.reparado)
              .toList()
        : _ticket.itemsEquipo;
    return items
        .map(
          (item) => EquipoEnPlano(
            equipoId: item.equipoId,
            nombre: _nombreEquipo(item),
            codigo: item.equipo?.codigoQR,
            estado: _ticket.esSolicitud
                ? reglas.resultadoLabel(item.resultado)
                : item.getEstadoDisplay(),
            color: _ticket.esSolicitud
                ? _getResultadoColor(palette, item.resultado)
                : _getItemStatusColor(palette, item.estado),
          ),
        )
        .toList();
  }

  String _nombreEquipo(TicketEquipmentItem item) {
    final partes = [
      item.equipo?.tipo,
      item.equipo?.marca,
      item.equipo?.modelo,
    ].where((parte) => parte != null && parte.isNotEmpty).toList();
    return partes.isNotEmpty ? partes.join(' ') : 'Equipo #${item.equipoId}';
  }

  Color _getResultadoColor(AppColorPalette palette, String? resultado) {
    switch (resultado) {
      case 'APLICADO':
        return Colors.green.shade600;
      case 'CON_FALLA':
        return Colors.red.shade600;
      case 'OMITIDO':
        return Colors.amber.shade700;
      default:
        return palette.mutedForeground;
    }
  }

  @override
  void dispose() {
    RealtimeService.instance.unregisterInvalidator(
      'ticket-detail-${widget.ticket.id}',
    );
    RealtimeService.instance.unregisterScope(
      'ticket-detail-${widget.ticket.id}',
    );
    // Liberar controladores
    for (var controller in _notesControllers.values) {
      controller.dispose();
    }
    super.dispose();
  }

  Color _getStatusColor(AppColorPalette palette, String estado) {
    switch (estado) {
      case 'PENDIENTE':
        return Colors.amber.shade600; // Ámbar - pendiente
      case 'EN_REVISION':
        return Colors.blue.shade600; // Azul - en revisión
      case 'RESUELTO':
        return Colors.green.shade600; // Verde - resuelto
      case 'CERRADO':
        return Colors.grey.shade600; // Gris - cerrado
      case 'CANCELADO':
        return Colors.grey.shade500; // Gris claro - cancelado
      default:
        return palette.mutedForeground;
    }
  }

  Color _getItemStatusColor(AppColorPalette palette, String estado) {
    switch (estado) {
      case 'PENDIENTE':
        return Colors.amber.shade600; // Ámbar - pendiente
      case 'EN_REVISION':
        return Colors.blue.shade600; // Azul - en revisión
      case 'REPARADO':
        return Colors.green.shade600; // Verde - reparado
      case 'CERRADO':
        return Colors.grey.shade600; // Gris - cerrado
      default:
        return palette.mutedForeground;
    }
  }

  // Recargar ticket desde el servidor
  Future<void> _reloadTicket({bool showLoading = true}) async {
    final reloadSequence = ++_reloadSequence;
    if (showLoading) {
      setState(() {
        _isLoading = true;
      });
      // Una recarga manual es también el reintento del plano si la primera
      // carga falló (sin red, por ejemplo). Si ya está, sale del caché.
      if (_plano == null) _cargarPlano();
    }

    try {
      final tickets = await _apiService.getAssignedTickets();
      if (!mounted || !esRecargaVigente(reloadSequence, _reloadSequence)) {
        return;
      }
      final updatedTicket = tickets.firstWhere(
        (t) => t['id'].toString() == _ticket.id.toString(),
        orElse: () => null,
      );

      if (updatedTicket != null && mounted) {
        var ticket = Ticket.fromJson(updatedTicket);
        // Una SOLICITUD necesita `itemsEquipo[].fallasDerivadas` para saber
        // si un equipo CON_FALLA tiene la falla enlazada todavía abierta
        // (bloquea sus botones); la lista de tickets no lo trae, solo el
        // detalle. Es un best-effort: TICKET_VIEW puede rechazar esta
        // llamada con 403 cuando el ticket está asignado a OTRO soporte (el
        // caso de "Otros Tickets", de solo lectura), y ahí seguimos con los
        // datos de la lista -- sin botones que ofrecer de todos modos.
        if (ticket.esSolicitud) {
          try {
            final detalle = await _apiService.getTicketById(ticket.id);
            ticket = Ticket.fromJson(detalle);
          } catch (_) {
            // Sin detalle extra: se usa el ticket tal como vino de la lista.
          }
        }
        // Repetir la comprobación tras el `await` de arriba (haya tenido
        // éxito o no): mientras esperaba, otra recarga -- otro llamado, un
        // evento en vivo -- pudo haber corrido entera y aplicado datos más
        // nuevos. Sin esto, el `catch` de una petición lenta que finalmente
        // falla pisaría ese resultado más nuevo con el snapshot viejo de la
        // lista (ver esRecargaVigente).
        if (!mounted || !esRecargaVigente(reloadSequence, _reloadSequence)) {
          return;
        }
        setState(() {
          _ticket = ticket;
          // Recalcular si es propietario cuando se actualiza el ticket
          _isOwner =
              _ticket.asignado != null &&
              _currentUserId == _ticket.asignado!.id;
          if (showLoading) {
            _isLoading = false;
          }
        });

        // Actualizar controladores de notas
        for (var item in _ticket.itemsEquipo) {
          if (item.estado == 'EN_REVISION' &&
              !_notesControllers.containsKey(item.id)) {
            _notesControllers[item.id] = TextEditingController(
              text: item.notasTecnico ?? '',
            );
          }
        }
      } else {
        if (showLoading && mounted) {
          setState(() {
            _isLoading = false;
          });
        }
      }
    } catch (e) {
      if (showLoading && mounted) {
        setState(() {
          _isLoading = false;
        });
      }
      // Solo mostrar error si es una recarga manual (con spinner)
      if (showLoading && mounted) {
        MessageHelper.showErrorFromException(
          context,
          e,
          onRetry: () => _reloadTicket(),
        );
      }
    }
  }

  // Escanear (o escribir) el código del equipo e iniciar su reparación.
  Future<void> _scanQRForItem(TicketEquipmentItem item) async {
    final codigo = await Navigator.of(context).push<String>(
      MaterialPageRoute(
        builder: (_) => QRScannerScreen(
          returnCodeOnly: true,
          equipoEsperado: _nombreEquipo(item),
          posicionEsperada: _plano?.posicionDe(item.equipoId)?.descripcion,
          // Solo lo usa el atajo de depuración del escáner.
          codigoEsperado: item.equipo?.codigoQR,
        ),
      ),
    );

    if (codigo == null || !mounted) return;
    await _iniciarReparacionConCodigo(item, codigo);
  }

  Future<void> _iniciarReparacionConCodigo(
    TicketEquipmentItem item,
    String codigoCrudo,
  ) async {
    final codigo = normalizarCodigoEquipo(codigoCrudo);
    final esperado = item.equipo?.codigoQR;

    // Si el ticket ya trae el código del equipo, el desvío se explica sin
    // molestar al servidor: el 400 diría lo mismo con menos detalle.
    if (esperado != null &&
        esperado.isNotEmpty &&
        normalizarCodigoEquipo(esperado) != codigo) {
      await _explicarCodigoAjeno(codigo);
      return;
    }

    setState(() {
      _isLoading = true;
    });

    try {
      final response = await _apiService.startItemRepair(item.id, codigo);

      // Si ya estaba en reparación, solo mostrar mensaje
      if (response['alreadyInRepair'] == true) {
        if (mounted) {
          MessageHelper.showWarning(
            context,
            'Este equipo ya está en reparación',
          );
        }
      } else {
        if (mounted) {
          MessageHelper.showSuccess(
            context,
            'Reparación iniciada. Equipo marcado en reparación.',
          );
        }
      }

      // Recargar ticket con un pequeño delay para asegurar que el servidor actualizó
      await Future.delayed(const Duration(milliseconds: 500));
      await _reloadTicket();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _isLoading = false;
      });
      // Qué significa cada error lo decide `interpretarFalloIniciarReparacion`
      // (probado aparte): el servidor compara el código contra el equipo del
      // item, así que un 400 es "ese código no es de este equipo" y nunca un
      // problema de la app.
      final fallo = interpretarFalloIniciarReparacion(
        statusCode: e.statusCode,
        mensaje: e.message,
        details: e.details,
      );
      switch (fallo) {
        case CodigoNoEsDelEquipo():
          await _explicarCodigoAjeno(codigo);
        case NoAdmiteIniciar(:final mensaje):
          await MessageHelper.showError(
            context,
            'No se puede iniciar la reparación',
            mensaje,
          );
          if (mounted) await _reloadTicket(showLoading: false);
        case FalloInesperado():
          MessageHelper.showErrorFromException(
            context,
            e,
            onRetry: () => _iniciarReparacionConCodigo(item, codigo),
          );
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _isLoading = false;
      });
      MessageHelper.showErrorFromException(
        context,
        e,
        onRetry: () => _iniciarReparacionConCodigo(item, codigo),
      );
    }
  }

  /// El código leído no es del equipo elegido: decirle al técnico de qué
  /// equipo es (si la app puede saberlo sin salir de la institución) y dejar
  /// resaltados en el plano los que todavía faltan.
  ///
  /// El orden de las preguntas -- primero los equipos del propio ticket,
  /// solo después el servidor -- lo decide `reconocerCodigo`.
  Future<void> _explicarCodigoAjeno(String codigo) async {
    final reconocido = await reconocerCodigo(
      codigo: codigo,
      // No hay equipo elegido en este punto: ya se sabe que el código no es
      // el suyo, así que cualquier coincidencia es "de otro".
      equipoElegidoId: -1,
      equipos: _ticket.itemsEquipo
          .map(
            (item) => EquipoDelTicket(
              equipoId: item.equipoId,
              nombre: _nombreEquipo(item),
              codigo: item.equipo?.codigoQR,
              posicion: _plano?.posicionDe(item.equipoId)?.descripcion,
            ),
          )
          .toList(),
      buscar: (buscado) async {
        // El servidor responde igual para "no existe" y para "es de otra
        // institución": el mensaje no distingue ninguno de los dos casos.
        final equipo = await _apiService.buscarEquipoPorCodigo(buscado);
        if (equipo == null) return null;
        return EquipoConocido(
          tipo: equipo.tipo,
          laboratorio: equipo.ubicacion?.laboratorio?.nombre,
          aula: equipo.ubicacion?.aula?.nombre,
        );
      },
    );
    if (!mounted) return;

    final esDeOtroItem = reconocido is CodigoDeOtroItem;
    final mensaje = switch (reconocido) {
      CodigoDeOtroItem(:final mensaje) => mensaje,
      CodigoDeOtroEquipo(:final mensaje) => mensaje,
      CodigoDesconocido(:final mensaje) => mensaje,
      // No debería llegar acá: se llama justo cuando el código NO es el del
      // equipo elegido. Si llegara, el texto genérico sigue siendo cierto.
      CodigoDelEquipoElegido() => mensajeCodigoDesconocido,
    };

    final faltantes = _ticket.itemsEquipo
        .where((item) => grupoFalla(item.estado) != GrupoFalla.reparado)
        .toList();
    setState(() {
      _resaltarFaltantes = faltantes.isNotEmpty && !esDeOtroItem;
      if (reconocido is CodigoDeOtroItem) {
        _equipoSeleccionado = reconocido.equipoId;
      }
    });

    final listaFaltantes = faltantes
        .map((item) {
          final posicion = _plano?.posicionDe(item.equipoId)?.descripcion;
          return posicion != null
              ? '• ${_nombreEquipo(item)} ($posicion)'
              : '• ${_nombreEquipo(item)}';
        })
        .join('\n');

    await MessageHelper.showError(
      context,
      'Ese no es el equipo',
      faltantes.isEmpty || esDeOtroItem
          ? mensaje
          : '$mensaje\n\nEn este ticket falta:\n$listaFaltantes',
    );
  }

  // Marcar item como resuelto
  Future<void> _markItemResolved(TicketEquipmentItem item) async {
    // Validar que existan notas técnicas
    final notas = _notesControllers[item.id]?.text.trim();
    if (notas == null || notas.isEmpty) {
      if (mounted) {
        MessageHelper.showWarning(
          context,
          'Debes escribir una nota técnica antes de marcar como resuelto',
        );
      }
      return;
    }

    setState(() {
      _isLoading = true;
    });

    try {
      final response = await _apiService.markItemResolved(
        item.id,
        notasTecnico: notas,
      );

      if (mounted) {
        MessageHelper.showSuccess(
          context,
          response['allItemsResolved'] == true
              ? '¡Todos los equipos están reparados!'
              : 'Equipo marcado como resuelto',
        );
      }

      // Recargar ticket con un pequeño delay
      await Future.delayed(const Duration(milliseconds: 500));
      await _reloadTicket();
    } catch (e) {
      setState(() {
        _isLoading = false;
      });
      if (mounted) {
        MessageHelper.showErrorFromException(
          context,
          e,
          onRetry: () => _markItemResolved(item),
        );
      }
    }
  }

  // Liberar ticket (quitar asignación)

  // Liberar ticket para que otro técnico pueda tomarlo
  Future<void> _unassignTicket() async {
    final palette = context.palette;

    // Verificar que el técnico actual sea el asignado al ticket
    try {
      final currentUser = await _apiService.getCurrentUser();
      final currentUserId = currentUser['id'];

      // Si el ticket no está asignado o está asignado a otro técnico
      if (_ticket.asignado == null || _ticket.asignado!.id != currentUserId) {
        if (mounted) {
          MessageHelper.showError(
            context,
            'Acceso denegado',
            'No puedes liberar un ticket que no está asignado a ti',
          );
        }
        return;
      }
    } catch (e) {
      if (mounted) {
        MessageHelper.showErrorFromException(context, e);
      }
      return;
    }

    final confirm = await showDialog<bool>(
      context: context,
      barrierColor: Colors.black.withOpacity(0.6),
      builder: (context) => AlertDialog(
        backgroundColor: palette.card,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(color: palette.border, width: 1),
        ),
        title: Row(
          children: [
            Icon(Icons.lock_open, color: Colors.orange),
            SizedBox(width: 8),
            Text(
              '¿Liberar ticket?',
              style: TextStyle(color: palette.foreground),
            ),
          ],
        ),
        content: Text(
          'Al liberar este ticket, otro técnico podrá tomarlo y trabajar en él. ¿Estás seguro?',
          style: TextStyle(color: palette.mutedForeground),
        ),
        actions: [
          AnimatedScaleButton(
            onTap: () => Navigator.of(context).pop(false),
            child: TextButton(
              onPressed: null,
              child: Text(
                'Cancelar',
                style: TextStyle(color: palette.mutedForeground),
              ),
            ),
          ),
          AnimatedScaleButton(
            onTap: () => Navigator.of(context).pop(true),
            child: ElevatedButton(
              onPressed: null,
              style: ElevatedButton.styleFrom(
                backgroundColor: Colors.orange,
                foregroundColor: Colors.white,
                disabledBackgroundColor: Colors.orange,
                disabledForegroundColor: Colors.white,
              ),
              child: Text('Liberar Ticket'),
            ),
          ),
        ],
      ),
    );

    if (confirm == true) {
      setState(() {
        _isLoading = true;
      });

      try {
        await _apiService.liberarTicket(_ticket.id);

        if (mounted) {
          // Recargar el ticket para reflejar el cambio (sin mostrar loading extra)
          await _reloadTicket(showLoading: false);

          setState(() {
            _isLoading = false;
          });

          MessageHelper.showSuccess(context, 'Ticket liberado exitosamente');
        }
      } catch (e) {
        setState(() {
          _isLoading = false;
        });
        if (mounted) {
          MessageHelper.showErrorFromException(context, e);
        }
      }
    }
  }

  // Tomar ticket (asignar al técnico actual)
  Future<void> _tomarTicket() async {
    final palette = context.palette;

    // Mostrar confirmación
    final confirm = await showDialog<bool>(
      context: context,
      barrierColor: Colors.black.withOpacity(0.6),
      builder: (context) => AlertDialog(
        backgroundColor: palette.card,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(color: palette.border, width: 1),
        ),
        title: Row(
          children: [
            Icon(Icons.add_task, color: palette.chart2),
            SizedBox(width: 8),
            Text(
              '¿Tomar este ticket?',
              style: TextStyle(color: palette.foreground),
            ),
          ],
        ),
        content: Text(
          'Se te asignará este ticket y serás responsable de resolverlo.',
          style: TextStyle(color: palette.mutedForeground),
        ),
        actions: [
          AnimatedScaleButton(
            onTap: () => Navigator.of(context).pop(false),
            child: TextButton(
              onPressed: null,
              child: Text(
                'Cancelar',
                style: TextStyle(color: palette.mutedForeground),
              ),
            ),
          ),
          AnimatedScaleButton(
            onTap: () => Navigator.of(context).pop(true),
            child: ElevatedButton(
              onPressed: null,
              style: ElevatedButton.styleFrom(
                backgroundColor: palette.chart2,
                foregroundColor: Colors.white,
                disabledBackgroundColor: palette.chart2,
                disabledForegroundColor: Colors.white,
              ),
              child: Text('Tomar Ticket'),
            ),
          ),
        ],
      ),
    );

    if (confirm != true) return;

    setState(() {
      _isLoading = true;
    });

    try {
      await _apiService.asignarTicket(_ticket.id.toString());

      if (mounted) {
        // Refrescar lista de tickets
        final ticketsProvider = Provider.of<TicketsProvider>(
          context,
          listen: false,
        );
        ticketsProvider.refreshTickets();

        // Actualizar este mismo ticket en la pantalla actual, sin cerrarla ni
        // abrir una nueva instancia: hacer pop() y luego reusar el mismo
        // BuildContext para push()/showSnackBar() opera sobre un widget que
        // ya se está desmontando y deja la app en un estado inconsistente
        // (overlays que no responden a toques).
        await _reloadTicket(showLoading: false);
        setState(() {
          _isLoading = false;
        });

        if (mounted) {
          MessageHelper.showSuccess(context, 'Ticket asignado exitosamente');
        }
      }
    } catch (e) {
      setState(() {
        _isLoading = false;
      });
      if (mounted) {
        MessageHelper.showErrorFromException(context, e, onRetry: _tomarTicket);
      }
    }
  }

  // Cerrar ticket (solo cuando todos los items están REPARADO)
  Future<void> _closeTicket() async {
    final palette = context.palette;

    // Verificar que el técnico actual sea el asignado al ticket
    if (!_isOwner) {
      if (mounted) {
        showDialog(
          context: context,
          barrierColor: Colors.black.withOpacity(0.6),
          builder: (context) => AlertDialog(
            backgroundColor: palette.card,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(20),
              side: BorderSide(color: palette.border, width: 1),
            ),
            title: Row(
              children: [
                Icon(Icons.lock, color: Colors.orange),
                SizedBox(width: 8),
                Text(
                  'Ticket asignado',
                  style: TextStyle(color: palette.foreground),
                ),
              ],
            ),
            content: Text(
              _ticket.asignado != null
                  ? 'Este ticket está asignado a ${_ticket.asignado!.nombre}. Solo ese técnico puede cerrar el ticket.\n\nSi necesitas trabajar en este ticket, solicita que lo liberen primero.'
                  : 'No puedes cerrar este ticket porque no está asignado a ti.',
              style: TextStyle(color: palette.mutedForeground),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(context).pop(),
                child: Text(
                  'Entendido',
                  style: TextStyle(color: palette.primary),
                ),
              ),
            ],
          ),
        );
      }
      return;
    }

    final confirm = await showDialog<bool>(
      context: context,
      barrierColor: Colors.black.withOpacity(0.6),
      builder: (context) => AlertDialog(
        backgroundColor: palette.card,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(color: palette.border, width: 1),
        ),
        title: Text(
          '¿Cerrar ticket?',
          style: TextStyle(color: palette.foreground),
        ),
        content: Text(
          'Esta acción marcará el ticket como cerrado y los equipos como activos. ¿Deseas continuar?',
          style: TextStyle(color: palette.mutedForeground),
        ),
        actions: [
          AnimatedScaleButton(
            onTap: () => Navigator.of(context).pop(false),
            child: TextButton(
              onPressed: null,
              child: Text(
                'Cancelar',
                style: TextStyle(color: palette.mutedForeground),
              ),
            ),
          ),
          AnimatedScaleButton(
            onTap: () => Navigator.of(context).pop(true),
            child: ElevatedButton(
              onPressed: null,
              style: ElevatedButton.styleFrom(
                backgroundColor: palette.primary,
                foregroundColor: palette.primaryForeground,
                disabledBackgroundColor: palette.primary,
                disabledForegroundColor: palette.primaryForeground,
              ),
              child: Text('Cerrar Ticket'),
            ),
          ),
        ],
      ),
    );

    if (confirm == true) {
      setState(() {
        _isLoading = true;
      });

      try {
        // Refrescar ticket antes de cerrar para asegurar datos actualizados
        await _reloadTicket(showLoading: false);

        await _apiService.closeTicket(_ticket.id);

        if (mounted) {
          // Refrescar lista de tickets
          final ticketsProvider = Provider.of<TicketsProvider>(
            context,
            listen: false,
          );
          ticketsProvider.refreshTickets();

          MessageHelper.showSuccess(context, 'Ticket cerrado exitosamente');
          // Volver a la pantalla anterior
          Navigator.of(context).pop();
        }
      } catch (e) {
        setState(() {
          _isLoading = false;
        });
        if (mounted) {
          MessageHelper.showErrorFromException(
            context,
            e,
            onRetry: _closeTicket,
          );
        }
      }
    }
  }

  void _viewEquipmentOnMap() {
    final espacioId = _ticket.laboratorioId ?? _ticket.aulaId;
    if (espacioId != null && _ticket.itemsEquipo.isNotEmpty) {
      Navigator.of(context).push(
        MaterialPageRoute(
          // Un ticket de aula lleva el plano del aula, no el del laboratorio
          // que tuviera ese mismo id.
          builder: (_) => LabMapScreen(
            laboratorioId: espacioId,
            esAula: _ticket.laboratorioId == null,
            highlightEquipoId:
                _equipoSeleccionado ?? _ticket.itemsEquipo.first.equipoId,
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final textTheme = Theme.of(context).textTheme;
    final usuarioActual = context.watch<AuthProvider>().user;
    // Verificar si todos los items están REPARADO
    final allItemsResolved =
        _ticket.itemsEquipo.isNotEmpty &&
        _ticket.itemsEquipo.every((item) => item.estado == 'REPARADO');

    // Verificar si hay equipos en reparación activa o ya reparados
    final hasItemsInRepair = _ticket.itemsEquipo.any(
      (item) => item.estado == 'EN_REVISION',
    );
    final hasItemsRepaired = _ticket.itemsEquipo.any(
      (item) => item.estado == 'REPARADO',
    );
    final hasAnyWorkDone = hasItemsInRepair || hasItemsRepaired;

    final motivoSolicitud = _ticket.solicitudConvertida ? reglas.MotivoSolicitud.terminada : reglas.motivoSolicitud(
      userId: usuarioActual?.id,
      userRol: usuarioActual?.rol,
      asignadoAId: _ticket.asignado?.id,
      estado: _ticket.estado,
    );
    final tomarDentroDelAviso =
        _ticket.esSolicitud &&
        !_ticket.solicitudConvertida &&
        _ticket.itemsEquipo.isNotEmpty &&
        reglas.muestraTomarSolicitud(
          motivo: motivoSolicitud,
          userRol: usuarioActual?.rol,
        );

    return Scaffold(
      backgroundColor: palette.background,
      appBar: AppBar(
        backgroundColor: palette.background,
        surfaceTintColor: Colors.transparent,
        title: Text(
          _ticket.estado == 'PENDIENTE' && _ticket.asignado == null
              ? 'Detalles del Ticket Disponible'
              : 'Detalles del Ticket',
          style: textTheme.titleLarge?.copyWith(
            fontWeight: FontWeight.bold,
            color: palette.foreground,
          ),
        ),
        leading: IconButton(
          icon: Icon(Icons.arrow_back, color: palette.foreground),
          onPressed: () => Navigator.of(context).pop(),
        ),
        actions: [
          IconButton(
            icon: Icon(Icons.refresh, color: palette.foreground),
            onPressed: _reloadTicket,
            tooltip: 'Recargar',
          ),
        ],
      ),
      body: _isLoading
          ? Center(
              child: SpinKitRing(
                color: palette.primary,
                size: 50.0,
                lineWidth: 3,
              ),
            )
          : SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // Header compacto con título y estado
                  Hero(
                    tag: 'ticket-${_ticket.id}',
                    flightShuttleBuilder:
                        (
                          flightContext,
                          animation,
                          flightDirection,
                          fromHeroContext,
                          toHeroContext,
                        ) {
                          return Material(
                            type: MaterialType.transparency,
                            child: SingleChildScrollView(
                              physics: const NeverScrollableScrollPhysics(),
                              child: toHeroContext.widget,
                            ),
                          );
                        },
                    child: Material(
                      color: Colors.transparent,
                      child: Card(
                        color: palette.card,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(16),
                          side: BorderSide(color: palette.border, width: 1),
                        ),
                        child: Padding(
                          padding: const EdgeInsets.all(16),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              // Título con badge de estado inline
                              Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Expanded(
                                    child: Text(
                                      _ticket.titulo,
                                      style: GoogleFonts.inter(
                                        color: palette.foreground,
                                        fontSize: 18,
                                        fontWeight: FontWeight.bold,
                                        height: 1.3,
                                      ),
                                    ),
                                  ),
                                  SizedBox(width: 8),
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 10,
                                      vertical: 5,
                                    ),
                                    decoration: BoxDecoration(
                                      color: _getStatusColor(
                                        palette,
                                        _ticket.estado,
                                      ),
                                      borderRadius: BorderRadius.circular(8),
                                    ),
                                    child: Text(
                                      _ticket.getEstadoDisplay(),
                                      style: TextStyle(
                                        color: Colors.white,
                                        fontSize: 11,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              SizedBox(height: 12),
                              // Chips de información clave
                              Wrap(
                                spacing: 8,
                                runSpacing: 8,
                                children: [
                                  if (_ticket.esSolicitud)
                                    TipoReporteBadge(tipo: _ticket.tipo),
                                  _buildInfoChip(
                                    icon: Icons.access_time,
                                    label:
                                        '${_ticket.fechaCreacion.day}/${_ticket.fechaCreacion.month}/${_ticket.fechaCreacion.year}',
                                    palette: palette,
                                  ),
                                  if (_ticket.reportadoPorNombre != null)
                                    _buildInfoChip(
                                      icon: Icons.person_outline,
                                      label: _ticket.reportadoPorNombre!,
                                      palette: palette,
                                    ),
                                  _buildInfoChip(
                                    icon: Icons.devices,
                                    label:
                                        '${_ticket.itemsEquipo.length} equipo${_ticket.itemsEquipo.length != 1 ? 's' : ''}',
                                    palette: palette,
                                  ),
                                ],
                              ),
                              if (_ticket.esSolicitud &&
                                  _ticket.estado == 'CERRADO' &&
                                  _ticket.cerradoConExcepciones) ...[
                                SizedBox(height: 10),
                                Text(
                                  reglas.textoCerradoConExcepciones,
                                  style: TextStyle(
                                    color: palette.mutedForeground,
                                    fontSize: 12,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),

                  SizedBox(height: 16),

                  // Resumen visual de progreso (solo si el ticket ya está tomado)
                  if (_ticket.itemsEquipo.isNotEmpty &&
                      _ticket.asignado != null)
                    Container(
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        gradient: LinearGradient(
                          colors: [
                            palette.primary.withOpacity(0.1),
                            palette.chart2.withOpacity(0.1),
                          ],
                          begin: Alignment.topLeft,
                          end: Alignment.bottomRight,
                        ),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: palette.primary.withOpacity(0.2),
                          width: 1,
                        ),
                      ),
                      child: Row(
                        children: [
                          // Indicador circular de progreso
                          SizedBox(
                            width: 60,
                            height: 60,
                            child: Stack(
                              fit: StackFit.expand,
                              children: [
                                CircularProgressIndicator(
                                  value: _ticket.itemsEquipo.isEmpty
                                      ? 0
                                      : _ticket.itemsEquipo
                                                .where(
                                                  (i) => i.estado == 'REPARADO',
                                                )
                                                .length /
                                            _ticket.itemsEquipo.length,
                                  strokeWidth: 6,
                                  backgroundColor: palette.border,
                                  valueColor: AlwaysStoppedAnimation(
                                    allItemsResolved
                                        ? Colors.green.shade600
                                        : palette.primary,
                                  ),
                                ),
                                Center(
                                  child: Text(
                                    '${_ticket.itemsEquipo.where((i) => i.estado == 'REPARADO').length}/${_ticket.itemsEquipo.length}',
                                    style: TextStyle(
                                      color: palette.foreground,
                                      fontSize: 14,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          SizedBox(width: 16),
                          // Información de progreso
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  allItemsResolved
                                      ? '¡Todos los equipos reparados!'
                                      : 'Progreso de reparación',
                                  style: TextStyle(
                                    color: palette.foreground,
                                    fontSize: 14,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                SizedBox(height: 4),
                                Text(
                                  allItemsResolved
                                      ? 'Puedes cerrar el ticket'
                                      : '${_ticket.itemsEquipo.where((i) => i.estado == 'EN_REVISION').length} en revisión, ${_ticket.itemsEquipo.where((i) => i.estado == 'PENDIENTE').length} pendientes',
                                  style: TextStyle(
                                    color: palette.mutedForeground,
                                    fontSize: 12,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          if (allItemsResolved)
                            Icon(
                              Icons.check_circle,
                              color: Colors.green.shade600,
                              size: 32,
                            ),
                        ],
                      ),
                    ),

                  if (_ticket.itemsEquipo.isNotEmpty &&
                      _ticket.asignado != null)
                    SizedBox(height: 16),

                  // Banner informativo si NO es propietario
                  if (!_isOwner && _ticket.asignado != null)
                    Container(
                      padding: const EdgeInsets.all(14),
                      margin: const EdgeInsets.only(bottom: 16),
                      decoration: BoxDecoration(
                        color: Colors.blue.withOpacity(0.1),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: Colors.blue.withOpacity(0.3),
                          width: 1.5,
                        ),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.info_outline,
                            color: Colors.blue,
                            size: 24,
                          ),
                          SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Vista de Solo Lectura',
                                  style: TextStyle(
                                    color: Colors.blue[900],
                                    fontSize: 14,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                SizedBox(height: 4),
                                Text(
                                  'Este ticket está asignado a ${_ticket.asignado!.nombre}. Solo puedes ver el estado, no realizar acciones.',
                                  style: TextStyle(
                                    color: Colors.blue[800],
                                    fontSize: 12,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),

                  // Descripción general
                  if (_ticket.descripcion != null &&
                      _ticket.descripcion!.isNotEmpty)
                    Card(
                      color: palette.card,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                        side: BorderSide(color: palette.border, width: 1),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Notas Generales',
                              style: TextStyle(
                                color: palette.foreground,
                                fontSize: 15,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                            SizedBox(height: 10),
                            Text(
                              _ticket.descripcion!,
                              style: TextStyle(
                                color: palette.mutedForeground,
                                fontSize: 14,
                                height: 1.5,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),

                  SizedBox(height: 16),

                  // Historial de Reaperturas
                  if (_ticket.reaperturas.isNotEmpty)
                    Card(
                      color: palette.card,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                        side: BorderSide(color: palette.border, width: 1),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Icon(
                                  Icons.history,
                                  color: Colors.orange[700],
                                  size: 20,
                                ),
                                SizedBox(width: 8),
                                Text(
                                  'Historial de Reaperturas',
                                  style: TextStyle(
                                    color: palette.foreground,
                                    fontSize: 16,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                SizedBox(width: 8),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 4,
                                  ),
                                  decoration: BoxDecoration(
                                    color: Colors.orange[100],
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                  child: Text(
                                    '${_ticket.reaperturas.length}',
                                    style: TextStyle(
                                      color: Colors.orange[900],
                                      fontSize: 12,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            SizedBox(height: 16),
                            // Lista de reaperturas
                            ListView.separated(
                              shrinkWrap: true,
                              physics: NeverScrollableScrollPhysics(),
                              itemCount: _ticket.reaperturas.length,
                              separatorBuilder: (context, index) =>
                                  SizedBox(height: 12),
                              itemBuilder: (context, index) {
                                final reapertura = _ticket.reaperturas[index];
                                return Container(
                                  padding: const EdgeInsets.all(14),
                                  decoration: BoxDecoration(
                                    color: Colors.orange[50],
                                    borderRadius: BorderRadius.circular(12),
                                    border: Border.all(
                                      color: Colors.orange[200]!,
                                      width: 1.5,
                                    ),
                                  ),
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      // Header con número y fecha
                                      Row(
                                        mainAxisAlignment:
                                            MainAxisAlignment.spaceBetween,
                                        children: [
                                          Row(
                                            children: [
                                              Container(
                                                padding:
                                                    const EdgeInsets.symmetric(
                                                      horizontal: 10,
                                                      vertical: 4,
                                                    ),
                                                decoration: BoxDecoration(
                                                  color: Colors.orange[700],
                                                  borderRadius:
                                                      BorderRadius.circular(6),
                                                ),
                                                child: Text(
                                                  'Reapertura #${index + 1}',
                                                  style: TextStyle(
                                                    color: Colors.white,
                                                    fontSize: 11,
                                                    fontWeight: FontWeight.bold,
                                                  ),
                                                ),
                                              ),
                                            ],
                                          ),
                                          Row(
                                            children: [
                                              Icon(
                                                Icons.access_time,
                                                size: 14,
                                                color: Colors.orange[800],
                                              ),
                                              SizedBox(width: 4),
                                              Text(
                                                '${reapertura.fechaReapertura.day}/${reapertura.fechaReapertura.month}/${reapertura.fechaReapertura.year} ${reapertura.fechaReapertura.hour}:${reapertura.fechaReapertura.minute.toString().padLeft(2, '0')}',
                                                style: TextStyle(
                                                  color: Colors.orange[800],
                                                  fontSize: 11,
                                                  fontWeight: FontWeight.w600,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ],
                                      ),
                                      SizedBox(height: 10),
                                      // Reabierto por
                                      Row(
                                        children: [
                                          Icon(
                                            Icons.person,
                                            size: 16,
                                            color: Colors.orange[700],
                                          ),
                                          SizedBox(width: 6),
                                          Text(
                                            'Reabierto por: ${reapertura.reabiertoPorNombre ?? 'Desconocido'}',
                                            style: TextStyle(
                                              color: palette.foreground,
                                              fontSize: 13,
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                        ],
                                      ),
                                      SizedBox(height: 8),
                                      // Motivo
                                      Container(
                                        width: double.infinity,
                                        padding: const EdgeInsets.all(10),
                                        decoration: BoxDecoration(
                                          color: Colors.white,
                                          borderRadius: BorderRadius.circular(
                                            8,
                                          ),
                                          border: Border.all(
                                            color: Colors.orange[200]!,
                                          ),
                                        ),
                                        child: Column(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              'MOTIVO:',
                                              style: TextStyle(
                                                color: Colors.orange[700],
                                                fontSize: 10,
                                                fontWeight: FontWeight.bold,
                                                letterSpacing: 0.5,
                                              ),
                                            ),
                                            SizedBox(height: 4),
                                            Text(
                                              reapertura.motivo,
                                              style: TextStyle(
                                                color: palette.foreground,
                                                fontSize: 13,
                                                height: 1.4,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                      SizedBox(height: 8),
                                      // Equipos afectados
                                      Row(
                                        children: [
                                          Icon(
                                            Icons.devices,
                                            size: 16,
                                            color: Colors.orange[700],
                                          ),
                                          SizedBox(width: 6),
                                          Text(
                                            '${reapertura.equiposReabiertos.length} equipo${reapertura.equiposReabiertos.length != 1 ? 's' : ''} reabierto${reapertura.equiposReabiertos.length != 1 ? 's' : ''}',
                                            style: TextStyle(
                                              color: palette.mutedForeground,
                                              fontSize: 12,
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ],
                                  ),
                                );
                              },
                            ),
                          ],
                        ),
                      ),
                    ),

                  if (_ticket.reaperturas.isNotEmpty) SizedBox(height: 16),

                  // Equipos de una SOLICITUD: cada uno lleva su propio
                  // resultado, no el flujo de reparación por QR/notas de una
                  // FALLA. El cierre y la reapertura de una solicitud también
                  // son distintos (ver lib/tickets/solicitud_ejecucion.dart).
                  // Bloque "Dónde están": el plano del espacio con los
                  // equipos del ticket resaltados. Va antes de la lista para
                  // que tocar un puesto desplace la lista hasta su ficha.
                  if (_ticket.itemsEquipo.isNotEmpty) ...[
                    TicketMapaEquipos(
                      plano: _plano,
                      cargando: _cargandoPlano,
                      equipos: _equiposParaPlano(palette),
                      seleccionado: _equipoSeleccionado,
                      onSeleccionar: _seleccionarEquipo,
                      laboratorioId: _ticket.laboratorioId,
                      aulaId: _ticket.aulaId,
                      nota: _resaltarFaltantes
                          ? 'Resaltados los equipos que todavía faltan en este ticket.'
                          : null,
                    ),
                    if (_plano?.tienePlano == true || _cargandoPlano)
                      SizedBox(height: 16),
                  ],

                  if (_ticket.esSolicitud) ...[
                    if (_ticket.solicitudConvertida) SolicitudConvertidaAviso(
                      mantenciones: _ticket.mantencionesDerivadas,
                      onVerMantencion: _verMantencionConvertida,
                    ),
                    SolicitudEquipos(
                      ticketId: _ticket.id,
                      items: ordenarEquiposSolicitud(
                        _ticket.itemsEquipo,
                        resultado: (item) => item.resultado,
                        id: (item) => item.id,
                        posicion: (item) => _plano?.ordenDe(item.equipoId),
                      ),
                      alcanceEspacioCompleto: _ticket.alcanceEspacioCompleto,
                      ubicacion: _ticket.laboratorioId != null
                          ? 'Laboratorio'
                          : 'Aula',
                      puedeEjecutar: !_ticket.solicitudConvertida && reglas.puedeEjecutarSolicitud(
                        userId: usuarioActual?.id,
                        userRol: usuarioActual?.rol,
                        asignadoAId: _ticket.asignado?.id,
                      ),
                      motivo: motivoSolicitud,
                      asignadoANombre: _ticket.asignado?.nombre,
                      estado: _ticket.estado,
                      userRol: usuarioActual?.rol,
                      onTomar: _ticket.solicitudConvertida ? null : _tomarTicket,
                      posicionDe: (equipoId) =>
                          _plano?.posicionDe(equipoId)?.descripcion,
                      seleccionado: _equipoSeleccionado,
                      claveDe: _claveItem,
                      onSeleccionar: _seleccionarEquipo,
                      onCambiado: () => _reloadTicket(showLoading: false),
                    ),
                    SizedBox(height: 16),
                    SolicitudCerrar(
                      ticket: _ticket,
                      onCambiado: () {
                        final ticketsProvider = Provider.of<TicketsProvider>(
                          context,
                          listen: false,
                        );
                        ticketsProvider.refreshTickets();
                        _reloadTicket(showLoading: false);
                      },
                    ),
                    SizedBox(height: 16),
                    SolicitudReabrir(
                      ticket: _ticket,
                      onCambiado: () {
                        final ticketsProvider = Provider.of<TicketsProvider>(
                          context,
                          listen: false,
                        );
                        ticketsProvider.refreshTickets();
                        _reloadTicket(showLoading: false);
                      },
                    ),
                  ]
                  // EQUIPOS con seguimiento individual (FALLA)
                  else if (_ticket.itemsEquipo.isNotEmpty)
                    Card(
                      color: palette.card,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                        side: BorderSide(color: palette.border, width: 1),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  'Equipos',
                                  style: TextStyle(
                                    color: palette.foreground,
                                    fontSize: 16,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 4,
                                  ),
                                  decoration: BoxDecoration(
                                    color: palette.primary,
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                  child: Text(
                                    '${_ticket.itemsEquipo.length}',
                                    style: TextStyle(
                                      color: palette.primaryForeground,
                                      fontSize: 12,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            SizedBox(height: 16),
                            ..._buildListaEquiposFalla(palette),
                          ],
                        ),
                      ),
                    ),

                  SizedBox(height: 20),

                  // Chat con profesor (solo para propietario)
                  if (_isOwner)
                    Card(
                      color: palette.card,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                        side: BorderSide(color: palette.border, width: 1),
                      ),
                      child: InkWell(
                        onTap: () {
                          Navigator.of(context).push(
                            MaterialPageRoute(
                              builder: (_) => TicketChatScreen(ticket: _ticket),
                            ),
                          );
                          // No es necesario recargar: el polling ya mantiene actualizado el ticket
                        },
                        borderRadius: BorderRadius.circular(16),
                        child: Padding(
                          padding: const EdgeInsets.all(20),
                          child: Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: palette.secondary,
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: Icon(
                                  Icons.chat_bubble_outline,
                                  color: palette.foreground,
                                  size: 24,
                                ),
                              ),
                              SizedBox(width: 16),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'Chat con Profesor',
                                      style: TextStyle(
                                        color: palette.foreground,
                                        fontSize: 16,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                    SizedBox(height: 4),
                                    Text(
                                      _ticket.comentarios.isNotEmpty
                                          ? '${_ticket.comentarios.length} mensaje${_ticket.comentarios.length == 1 ? '' : 's'}'
                                          : 'Sin mensajes aún',
                                      style: TextStyle(
                                        color: palette.mutedForeground,
                                        fontSize: 14,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              Icon(
                                Icons.arrow_forward_ios,
                                color: palette.mutedForeground,
                                size: 16,
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),

                  SizedBox(height: 16),

                  // Ver en mapa
                  if (_ticket.laboratorioId != null || _ticket.aulaId != null)
                    Card(
                      color: palette.secondary,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                        side: BorderSide(color: palette.border, width: 1),
                      ),
                      child: InkWell(
                        onTap: _viewEquipmentOnMap,
                        borderRadius: BorderRadius.circular(12),
                        child: Padding(
                          padding: const EdgeInsets.all(20),
                          child: Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: palette.primary.withOpacity(0.2),
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: Icon(
                                  Icons.map,
                                  color: palette.primary,
                                  size: 28,
                                ),
                              ),
                              SizedBox(width: 16),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'Ver Ubicación en Mapa',
                                      style: TextStyle(
                                        color: palette.foreground,
                                        fontSize: 18,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                    SizedBox(height: 4),
                                    Text(
                                      _ticket.laboratorioId != null
                                          ? 'Ver equipos en el layout del laboratorio'
                                          : 'Ver equipos en el layout del aula',
                                      style: TextStyle(
                                        color: palette.mutedForeground,
                                        fontSize: 14,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              Icon(
                                Icons.arrow_forward_ios,
                                color: palette.mutedForeground,
                                size: 20,
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),

                  SizedBox(height: 16),

                  // Botón "Tomar Ticket" (solo si el ticket está PENDIENTE y no tiene asignado).
                  // En una SOLICITUD sin asignar el botón ya va dentro del
                  // aviso, arriba y junto a los equipos, donde el técnico lo
                  // busca; acá abajo sería el mismo botón repetido.
                  if (!_ticket.solicitudConvertida && _ticket.estado == 'PENDIENTE' &&
                      _ticket.asignado == null &&
                      !tomarDentroDelAviso)
                    SizedBox(
                      width: double.infinity,
                      child: AnimatedScaleButton(
                        onTap: _tomarTicket,
                        child: ElevatedButton.icon(
                          onPressed: null,
                          icon: Icon(Icons.add_task),
                          label: Text('Tomar Ticket'),
                          style: ElevatedButton.styleFrom(
                            backgroundColor: palette.chart2,
                            foregroundColor: Colors.white,
                            disabledBackgroundColor: palette.chart2,
                            disabledForegroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(10),
                            ),
                          ),
                        ),
                      ),
                    ),

                  // Botón cerrar ticket (solo si soy propietario y todos están REPARADO).
                  // Una SOLICITUD usa SolicitudCerrar en vez de este botón:
                  // sus reglas de cierre son distintas (comentario si hay
                  // omitidos, categoría de mantención si corresponde).
                  if (!_ticket.esSolicitud &&
                      _isOwner &&
                      allItemsResolved &&
                      _ticket.estado != 'CERRADO')
                    SizedBox(
                      width: double.infinity,
                      child: AnimatedScaleButton(
                        onTap: _closeTicket,
                        child: ElevatedButton.icon(
                          onPressed: null,
                          icon: Icon(Icons.check_circle),
                          label: Text('Cerrar Ticket'),
                          style: ElevatedButton.styleFrom(
                            backgroundColor: Colors.green,
                            foregroundColor: Colors.white,
                            disabledBackgroundColor: Colors.green,
                            disabledForegroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(10),
                            ),
                          ),
                        ),
                      ),
                    ),

                  // Botón liberar ticket (solo si soy propietario, no está cerrado, NO todos reparados, y NO hay trabajo realizado)
                  if (!_ticket.solicitudConvertida && _isOwner &&
                      _ticket.estado != 'CERRADO' &&
                      _ticket.estado != 'CANCELADO' &&
                      !allItemsResolved &&
                      !hasAnyWorkDone) ...[
                    SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      child: AnimatedScaleButton(
                        onTap: _unassignTicket,
                        child: OutlinedButton.icon(
                          onPressed: null,
                          icon: Icon(Icons.lock_open),
                          label: Text('Liberar Ticket'),
                          style: OutlinedButton.styleFrom(
                            foregroundColor: Colors.orange[700],
                            disabledForegroundColor: Colors.orange[700],
                            side: BorderSide(color: Colors.orange[700]!),
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(10),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],

                  SizedBox(height: 80),
                ],
              ),
            ),
    );
  }

  // Helper para chips de información en el header
  Widget _buildInfoChip({
    required IconData icon,
    required String label,
    required AppColorPalette palette,
  }) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: palette.secondary,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: palette.border, width: 1),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 14, color: palette.mutedForeground),
          SizedBox(width: 4),
          Text(
            label,
            style: TextStyle(
              color: palette.foreground,
              fontSize: 12,
              fontWeight: FontWeight.w500,
            ),
          ),
        ],
      ),
    );
  }

  /// La lista de equipos de una FALLA: en reparación, después los que
  /// todavía tienen falla, y al final los reparados bajo un encabezado que se
  /// despliega al tocarlo. El criterio está en `orden_equipos.dart`.
  List<Widget> _buildListaEquiposFalla(AppColorPalette palette) {
    final equipos = ordenarEquiposFalla(
      _ticket.itemsEquipo,
      estado: (item) => item.estado,
      id: (item) => item.id,
      posicion: (item) => _plano?.ordenDe(item.equipoId),
    );

    return [
      ...equipos.enCurso.map((item) => _buildEquipmentItemCard(palette, item)),
      if (equipos.reparados.isNotEmpty) ...[
        InkWell(
          onTap: () => setState(() => _reparadosAbiertos = !_reparadosAbiertos),
          borderRadius: BorderRadius.circular(10),
          child: Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              color: palette.secondary,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: palette.border),
            ),
            child: Row(
              children: [
                Icon(
                  Icons.check_circle_outline,
                  size: 18,
                  color: Colors.green.shade600,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Reparados (${equipos.reparados.length})',
                    style: TextStyle(
                      color: palette.foreground,
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                Icon(
                  _reparadosAbiertos ? Icons.expand_less : Icons.expand_more,
                  color: palette.mutedForeground,
                ),
              ],
            ),
          ),
        ),
        if (_reparadosAbiertos) ...[
          const SizedBox(height: 12),
          ...equipos.reparados.map(
            (item) => _buildEquipmentItemCard(palette, item),
          ),
        ] else
          const SizedBox(height: 4),
      ],
    ];
  }

  // Widget para cada item de equipo con su estado y acciones
  Widget _buildEquipmentItemCard(
    AppColorPalette palette,
    TicketEquipmentItem item,
  ) {
    final statusColor = _getItemStatusColor(palette, item.estado);
    final seleccionado = _equipoSeleccionado == item.equipoId;
    final posicion = _plano?.posicionDe(item.equipoId);

    return Container(
      // La clave la usa el plano para desplazar la lista hasta este equipo, y
      // de paso mantiene viva la tarjeta cuando la lista se reordena (el
      // texto de las notas vive en `_notesControllers`, por item).
      key: _claveItem(item.id),
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(
        color: palette.card,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: seleccionado ? palette.primary : palette.border,
          width: seleccionado ? 2 : 1,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Header del equipo - más compacto. Tocarlo lo selecciona, que es
          // lo mismo que tocar su puesto en el plano.
          InkWell(
            onTap: () => _seleccionarEquipo(item.equipoId, desplazar: false),
            borderRadius: const BorderRadius.only(
              topLeft: Radius.circular(11),
              topRight: Radius.circular(11),
            ),
            child: Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  colors: [
                    statusColor.withOpacity(0.15),
                    statusColor.withOpacity(0.05),
                  ],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: const BorderRadius.only(
                  topLeft: Radius.circular(11),
                  topRight: Radius.circular(11),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      // Badge de número con icono
                      Container(
                        width: 36,
                        height: 36,
                        decoration: BoxDecoration(
                          color: statusColor,
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Center(
                          child: Icon(
                            Icons.computer,
                            color: Colors.white,
                            size: 20,
                          ),
                        ),
                      ),
                      SizedBox(width: 10),
                      // Info del equipo
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              item.equipo?.tipo ?? 'Equipo #${item.equipoId}',
                              style: TextStyle(
                                color: palette.foreground,
                                fontSize: 14,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                            if (item.equipo?.marca != null ||
                                item.equipo?.modelo != null)
                              Text(
                                [
                                  item.equipo?.marca,
                                  item.equipo?.modelo,
                                ].where((e) => e != null).join(' • '),
                                style: TextStyle(
                                  color: palette.mutedForeground,
                                  fontSize: 11,
                                ),
                              ),
                          ],
                        ),
                      ),
                      SizedBox(width: 12),
                      // Badge de estado más pequeño
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: statusColor,
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Text(
                          item.getEstadoDisplay(),
                          style: TextStyle(
                            color: Colors.white,
                            fontSize: 10,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                    ],
                  ),
                  // Dónde está y su código: debajo y a todo el ancho de la
                  // tarjeta, no apretados contra el badge de estado. En una
                  // pantalla angosta (320 dp) ahí se cortaban con elipsis
                  // justo donde está el dato que el técnico necesita leer.
                  if (posicion != null || item.equipo?.codigoQR != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Row(
                        children: [
                          if (posicion != null) ...[
                            Icon(
                              Icons.place_outlined,
                              size: 13,
                              color: palette.mutedForeground,
                            ),
                            const SizedBox(width: 3),
                            Flexible(
                              child: Text(
                                posicion.descripcion,
                                style: TextStyle(
                                  color: palette.mutedForeground,
                                  fontSize: 11,
                                  fontWeight: FontWeight.w500,
                                ),
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ],
                          if (posicion != null && item.equipo?.codigoQR != null)
                            Text(
                              '  ·  ',
                              style: TextStyle(
                                color: palette.mutedForeground,
                                fontSize: 11,
                              ),
                            ),
                          if (item.equipo?.codigoQR != null)
                            Flexible(
                              child: Text(
                                item.equipo!.codigoQR!,
                                style: TextStyle(
                                  color: palette.mutedForeground,
                                  fontSize: 10,
                                  fontFamily: 'monospace',
                                ),
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ),

          // Contenido del equipo
          Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Descripción de la falla
                if (item.descripcionFalla != null &&
                    item.descripcionFalla!.isNotEmpty)
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: Colors.red.withOpacity(0.1),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(
                        color: Colors.red.withOpacity(0.3),
                        width: 1,
                      ),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(
                          Icons.warning_rounded,
                          color: Colors.red,
                          size: 20,
                        ),
                        SizedBox(width: 8),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              if (item.tipoFalla != null)
                                Text(
                                  item.tipoFalla!.nombre,
                                  style: TextStyle(
                                    color: Colors.red,
                                    fontSize: 14,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              SizedBox(height: 4),
                              Text(
                                item.descripcionFalla!,
                                style: TextStyle(
                                  color: Colors.red[200],
                                  fontSize: 13,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),

                SizedBox(height: 10),

                // Acciones según el estado del item (solo para propietario)
                if (_isOwner && item.estado == 'PENDIENTE') ...[
                  // Botón escanear QR
                  SizedBox(
                    width: double.infinity,
                    child: AnimatedScaleButton(
                      onTap: () => _scanQRForItem(item),
                      child: ElevatedButton.icon(
                        onPressed: null,
                        icon: Icon(Icons.qr_code_scanner, size: 18),
                        // El escáner también acepta el código escrito a mano,
                        // y así se puede marcar un equipo sin cámara.
                        label: Text('Escanear o escribir el código'),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: palette.primary,
                          foregroundColor: palette.primaryForeground,
                          disabledBackgroundColor: palette.primary,
                          disabledForegroundColor: palette.primaryForeground,
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(8),
                          ),
                        ),
                      ),
                    ),
                  ),
                ] else if (_isOwner && item.estado == 'EN_REVISION') ...[
                  // Campo de notas y botón marcar resuelto
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: Colors.blue.withOpacity(0.1),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(
                        color: Colors.blue.withOpacity(0.3),
                        width: 1,
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Icon(Icons.build, color: Colors.blue, size: 18),
                            SizedBox(width: 8),
                            Text(
                              'Notas del Técnico',
                              style: TextStyle(
                                color: Colors.blue,
                                fontSize: 14,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ],
                        ),
                        SizedBox(height: 10),
                        TextField(
                          controller: _notesControllers[item.id],
                          maxLines: 3,
                          style: TextStyle(color: palette.foreground),
                          decoration: InputDecoration(
                            hintText: 'Describe las acciones realizadas...',
                            hintStyle: TextStyle(
                              color: palette.mutedForeground,
                              fontSize: 13,
                            ),
                            filled: true,
                            fillColor: palette.secondary,
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(8),
                              borderSide: BorderSide(color: palette.border),
                            ),
                            enabledBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(8),
                              borderSide: BorderSide(color: palette.border),
                            ),
                            focusedBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(8),
                              borderSide: BorderSide(
                                color: Colors.blue,
                                width: 2,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  SizedBox(height: 10),
                  SizedBox(
                    width: double.infinity,
                    child: AnimatedScaleButton(
                      onTap: () => _markItemResolved(item),
                      child: ElevatedButton.icon(
                        onPressed: null,
                        icon: Icon(Icons.check_circle, size: 18),
                        label: Text('Marcar Resuelto'),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: Colors.green.shade600,
                          foregroundColor: Colors.white,
                          disabledBackgroundColor: Colors.green.shade600,
                          disabledForegroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(8),
                          ),
                        ),
                      ),
                    ),
                  ),
                ] else if (item.estado == 'REPARADO' ||
                    item.estado == 'CERRADO') ...[
                  // Mostrar check verde y notas si existen
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: Colors.green.withOpacity(0.1),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(
                        color: Colors.green.withOpacity(0.3),
                        width: 1,
                      ),
                    ),
                    child: Row(
                      children: [
                        Icon(Icons.check_circle, color: Colors.green, size: 24),
                        SizedBox(width: 12),
                        Expanded(
                          child: Text(
                            item.estado == 'CERRADO'
                                ? 'Equipo Cerrado'
                                : 'Equipo Reparado',
                            style: TextStyle(
                              color: Colors.green,
                              fontSize: 16,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                        if (item.fechaResolucion != null)
                          Text(
                            '${item.fechaResolucion!.day}/${item.fechaResolucion!.month}',
                            style: TextStyle(
                              color: Colors.green[300],
                              fontSize: 12,
                            ),
                          ),
                      ],
                    ),
                  ),
                  if (item.notasTecnico != null &&
                      item.notasTecnico!.isNotEmpty) ...[
                    SizedBox(height: 8),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: palette.secondary,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Notas del Técnico:',
                            style: TextStyle(
                              color: palette.mutedForeground,
                              fontSize: 12,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          SizedBox(height: 4),
                          Text(
                            item.notasTecnico!,
                            style: TextStyle(
                              color: palette.mutedForeground,
                              fontSize: 12,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ] else ...[
                  // Estado desconocido - mostrar info de debug
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: Colors.orange.withOpacity(0.1),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(
                        color: Colors.orange.withOpacity(0.3),
                        width: 1,
                      ),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          Icons.help_outline,
                          color: Colors.orange,
                          size: 20,
                        ),
                        SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'Estado: ${item.estado}',
                            style: TextStyle(
                              color: Colors.orange,
                              fontSize: 14,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
