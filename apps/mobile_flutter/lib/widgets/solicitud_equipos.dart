import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/tickets_provider.dart';
import 'async_action_button.dart';
import '../models/ticket_model.dart';
import '../services/api_service.dart';
import '../theme/app_theme.dart';
import '../utils/estado_presentacion.dart';
import '../tickets/solicitud_ejecucion.dart' as reglas;

/// Lista de equipos de una SOLICITUD, con su resultado y (solo para el
/// soporte asignado) las acciones para ejecutarla. Sustituye, para este tipo
/// de ticket, a la tarjeta "Equipos" con el flujo de reparación: acá no hay
/// escaneo de QR ni notas técnicas, cada equipo lleva su propio resultado.
///
/// Espejo de `apps/web/src/components/tickets/SolicitudEquipos.tsx`: el
/// color se reserva para el resultado (barra lateral y punto), el resto de
/// la tarjeta queda en gris neutro.
class SolicitudEquipos extends StatelessWidget {
  final String ticketId;
  final ApiService? apiService;
  final Ticket? ticket;
  final bool esMantencion;

  /// Ya ordenados por el detalle (`ordenarEquiposSolicitud`): con falla,
  /// pendientes, omitidos y aplicados.
  final List<TicketEquipmentItem> items;
  final bool alcanceEspacioCompleto;
  final String ubicacion;
  final bool puedeEjecutar;
  final VoidCallback onCambiado;

  /// Por qué no hay botones, cuando no los hay (ver `solicitud_ejecucion.dart`).
  final reglas.MotivoSolicitud motivo;
  final String? asignadoANombre;
  final String estado;
  final String? userRol;

  /// Tomar el ticket desde el aviso, cuando está sin asignar.
  final Future<void> Function()? onTomar;

  /// Dónde está cada equipo en el plano, si el espacio tiene uno.
  final String? Function(int equipoId)? posicionDe;

  /// Puente con el plano: el equipo seleccionado, su clave para desplazar la
  /// lista hasta él, y qué hacer al tocar su tarjeta.
  final int? seleccionado;
  final GlobalKey Function(int itemId)? claveDe;
  final void Function(int equipoId)? onSeleccionar;

  const SolicitudEquipos({
    super.key,
    required this.ticketId,
    this.apiService,
    this.ticket,
    this.esMantencion = false,
    required this.items,
    required this.alcanceEspacioCompleto,
    required this.ubicacion,
    required this.puedeEjecutar,
    required this.onCambiado,
    this.motivo = reglas.MotivoSolicitud.ninguno,
    this.asignadoANombre,
    this.estado = 'PENDIENTE',
    this.userRol,
    this.onTomar,
    this.posicionDe,
    this.seleccionado,
    this.claveDe,
    this.onSeleccionar,
  });

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Card(
      color: palette.card,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(24),
        side: BorderSide(color: palette.border, width: 1),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              spacing: 8,
              runSpacing: 8,
              children: [
                Text(
                  esMantencion
                      ? 'Equipos de la mantención'
                      : 'Equipos de la solicitud',
                  style: TextStyle(
                    color: palette.foreground,
                    fontSize: 16,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                if (alcanceEspacioCompleto)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 4,
                    ),
                    decoration: BoxDecoration(
                      color: palette.secondary,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: palette.border),
                    ),
                    child: Text(
                      '$ubicacion completo',
                      style: TextStyle(
                        color: palette.mutedForeground,
                        fontSize: 11,
                      ),
                    ),
                  ),
              ],
            ),
            // Por qué no hay botones. Sin esto la pantalla se veía muerta:
            // ni acciones por equipo, ni cierre, ni explicación.
            if (motivo != reglas.MotivoSolicitud.ninguno) ...[
              const SizedBox(height: 4),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: palette.secondary,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: palette.border),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(
                          Icons.info_outline,
                          size: 16,
                          color: palette.mutedForeground,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            reglas.textoMotivoSolicitud(
                              motivo,
                              asignadoANombre: asignadoANombre,
                              estado: estado,
                            ),
                            style: TextStyle(
                              color: palette.mutedForeground,
                              fontSize: 13,
                            ),
                          ),
                        ),
                      ],
                    ),
                    if (onTomar != null &&
                        reglas.muestraTomarSolicitud(
                          motivo: motivo,
                          userRol: userRol,
                        )) ...[
                      const SizedBox(height: 10),
                      SizedBox(
                        width: double.infinity,
                        child: AsyncActionButton(
                          onPressed: onTomar,
                          icon: const Icon(Icons.add_task, size: 18),
                          label: const Text('Tomar ticket'),
                          style: ElevatedButton.styleFrom(
                            backgroundColor: palette.chart2,
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 12),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(10),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
            const SizedBox(height: 12),
            ...items.map(
              (item) => Padding(
                key: claveDe?.call(item.id),
                padding: const EdgeInsets.only(bottom: 10),
                child: _SolicitudEquipoItem(
                  ticketId: ticketId,
                  apiService: apiService,
                  ticket: ticket,
                  esMantencion: esMantencion,
                  item: item,
                  puedeEjecutar: puedeEjecutar,
                  posicion: posicionDe?.call(item.equipoId),
                  seleccionado: seleccionado == item.equipoId,
                  onSeleccionar: onSeleccionar == null
                      ? null
                      : () => onSeleccionar!(item.equipoId),
                  onCambiado: onCambiado,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

Color _resultadoColor(AppColorPalette palette, String? resultado) =>
    colorEstadoTicket(resultado ?? 'PENDIENTE', palette);

String _nombreEquipo(TicketEquipmentItem item) {
  final partes = [
    item.equipo?.tipo,
    item.equipo?.marca,
    item.equipo?.modelo,
  ].where((e) => e != null && e.isNotEmpty).toList();
  return partes.isNotEmpty ? partes.join(' ') : 'Equipo #${item.equipoId}';
}

class _SolicitudEquipoItem extends StatefulWidget {
  final String ticketId;
  final ApiService? apiService;
  final Ticket? ticket;
  final bool esMantencion;
  final TicketEquipmentItem item;
  final bool puedeEjecutar;
  final VoidCallback onCambiado;
  final String? posicion;
  final bool seleccionado;
  final VoidCallback? onSeleccionar;

  const _SolicitudEquipoItem({
    required this.ticketId,
    this.apiService,
    this.ticket,
    this.esMantencion = false,
    required this.item,
    required this.puedeEjecutar,
    required this.onCambiado,
    this.posicion,
    this.seleccionado = false,
    this.onSeleccionar,
  });

  @override
  State<_SolicitudEquipoItem> createState() => _SolicitudEquipoItemState();
}

class _SolicitudEquipoItemState extends State<_SolicitudEquipoItem> {
  late final ApiService _apiService = widget.apiService ?? ApiService();
  reglas.AccionItemSolicitud? _accionAbierta;
  late TextEditingController _textoController;
  bool _guardando = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _textoController = TextEditingController(text: widget.item.detalle ?? '');
  }

  @override
  void dispose() {
    _textoController.dispose();
    super.dispose();
  }

  void _abrir(reglas.AccionItemSolicitud accion) {
    setState(() {
      _accionAbierta = accion;
      _textoController.text = widget.item.detalle ?? '';
      _error = null;
    });
  }

  void _cancelar() {
    setState(() {
      _accionAbierta = null;
      _error = null;
    });
  }

  Future<void> _confirmar() async {
    final provider = context.read<TicketsProvider?>();
    final session = provider?.cacheSession;
    if (_guardando) return;
    final accion = _accionAbierta;
    if (accion == null) return;
    final texto = _textoController.text.trim();

    if (accion is reglas.AccionAbrirFalla) {
      if (texto.isEmpty) {
        setState(
          () => _error = 'Describe la falla que encontraste en el equipo',
        );
        return;
      }
      setState(() {
        _guardando = true;
        _error = null;
      });
      try {
        final response = await _apiService.abrirFallaEnlazada(
          widget.item.id,
          descripcion: texto,
        );
        if (!mounted ||
            (provider != null && !provider.isSessionCurrent(session!))) {
          return;
        }
        await _applyResponse(response, provider, session);
        if (!mounted ||
            (provider != null && !provider.isSessionCurrent(session!))) {
          return;
        }
        setState(() => _accionAbierta = null);
        widget.onCambiado();
      } catch (e) {
        if (!mounted ||
            (provider != null && !provider.isSessionCurrent(session!))) {
          return;
        }
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      } finally {
        if (mounted) setState(() => _guardando = false);
      }
      return;
    }

    final resultadoNuevo = (accion as reglas.AccionResultado).resultado;
    if (reglas.exigeDetalle(resultadoNuevo) && texto.isEmpty) {
      setState(() {
        _error =
            'Un equipo ${reglas.resultadoLabel(resultadoNuevo).toLowerCase()} necesita un detalle que explique por qué';
      });
      return;
    }
    setState(() {
      _guardando = true;
      _error = null;
    });
    try {
      final response = await _apiService.marcarResultadoItem(
        widget.item.id,
        resultado: resultadoNuevo,
        detalle: texto,
        version: widget.esMantencion ? widget.item.version : null,
      );
      if (!mounted ||
          (provider != null && !provider.isSessionCurrent(session!))) {
        return;
      }
      await _applyResponse(response, provider, session);
      if (!mounted ||
          (provider != null && !provider.isSessionCurrent(session!))) {
        return;
      }
      setState(() => _accionAbierta = null);
      widget.onCambiado();
    } catch (e) {
      if (!mounted ||
          (provider != null && !provider.isSessionCurrent(session!))) {
        return;
      }
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      if (widget.esMantencion) widget.onCambiado();
    } finally {
      if (mounted) setState(() => _guardando = false);
    }
  }

  Future<void> _applyResponse(
    Map<String, dynamic> response,
    TicketsProvider? provider,
    TicketCacheSession? session,
  ) async {
    final previous = provider?.ticketById(widget.ticketId) ?? widget.ticket;
    if (provider == null || previous == null) return;
    await provider.applyMutationResponse(
      previous,
      response,
      session: session!,
      apiService: _apiService,
    );
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final item = widget.item;
    final resultado = item.resultado;
    final fallaAbierta = reglas.fallaAbiertaDe(
      item.fallasDerivadas
          .map((f) => reglas.FallaDerivadaResumen(id: f.id, estado: f.estado))
          .toList(),
    );
    final acciones = widget.puedeEjecutar
        ? reglas.accionesDisponibles(resultado, fallaAbierta != null)
        : const <reglas.AccionItemSolicitud>[];
    final color = _resultadoColor(palette, resultado);

    // La barra de color del resultado va como hijo clipado, no como
    // `Border(left: ...)`: un borde de colores distintos con `borderRadius`
    // revienta al pintar ("A borderRadius can only be given on borders with
    // uniform colors") y la tarjeta entera desaparecía.
    return ClipRRect(
      borderRadius: BorderRadius.circular(12),
      child: Container(
        decoration: BoxDecoration(
          color: palette.card,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(
            color: widget.seleccionado
                ? const Color(0x997AA7E8)
                : palette.border,
            width: widget.seleccionado ? 1.5 : 1,
          ),
        ),
        child: IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(width: 4, color: color),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      // Tocar la ficha la selecciona, igual que tocar su puesto en el plano.
                      InkWell(
                        onTap: widget.onSeleccionar,
                        borderRadius: BorderRadius.circular(8),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    _nombreEquipo(item),
                                    style: TextStyle(
                                      color: palette.foreground,
                                      fontSize: 14,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                  if (widget.posicion != null)
                                    Row(
                                      children: [
                                        Icon(
                                          Icons.place_outlined,
                                          size: 12,
                                          color: palette.mutedForeground,
                                        ),
                                        const SizedBox(width: 3),
                                        Flexible(
                                          child: Text(
                                            widget.posicion!,
                                            style: TextStyle(
                                              color: palette.mutedForeground,
                                              fontSize: 11,
                                              fontWeight: FontWeight.w500,
                                            ),
                                            overflow: TextOverflow.ellipsis,
                                          ),
                                        ),
                                      ],
                                    ),
                                  if (item.equipo?.codigoQR != null)
                                    Text(
                                      item.equipo!.codigoQR!,
                                      style: TextStyle(
                                        color: palette.mutedForeground,
                                        fontSize: 11,
                                        fontFamily: 'monospace',
                                      ),
                                    ),
                                ],
                              ),
                            ),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 4,
                              ),
                              decoration: BoxDecoration(
                                color: color.withValues(alpha: .14),
                                borderRadius: BorderRadius.circular(20),
                              ),
                              child: Text(
                                widget.esMantencion && resultado == 'APLICADO'
                                    ? 'Listo'
                                    : reglas.resultadoLabel(resultado),
                                style: TextStyle(
                                  color: color,
                                  fontSize: 10,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),

                      if (widget.esMantencion &&
                          item.resultadoPorNombre != null) ...[
                        const SizedBox(height: 6),
                        Text(
                          'Marcado por ${item.resultadoPorNombre}',
                          style: TextStyle(
                            color: palette.mutedForeground,
                            fontSize: 12,
                          ),
                        ),
                      ],
                      if (item.detalle != null &&
                          item.detalle!.isNotEmpty &&
                          _accionAbierta == null) ...[
                        const SizedBox(height: 8),
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(8),
                          decoration: BoxDecoration(
                            color: palette.secondary,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(
                            item.detalle!,
                            style: TextStyle(
                              color: palette.mutedForeground,
                              fontSize: 12,
                            ),
                          ),
                        ),
                      ],

                      if (fallaAbierta != null) ...[
                        const SizedBox(height: 8),
                        if (widget.puedeEjecutar)
                          Text(
                            'Este equipo tiene una falla abierta; ciérrala o resuélvela para continuar.',
                            style: TextStyle(
                              color: palette.mutedForeground,
                              fontSize: 12,
                            ),
                          ),
                        const SizedBox(height: 4),
                        Text(
                          'Ver falla enlazada #${fallaAbierta.id}',
                          style: TextStyle(
                            color: palette.primary,
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            decoration: TextDecoration.underline,
                          ),
                        ),
                      ],

                      if (widget.puedeEjecutar &&
                          acciones.isNotEmpty &&
                          _accionAbierta == null) ...[
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: acciones.map((accion) {
                            return OutlinedButton(
                              onPressed: () => _abrir(accion),
                              style: OutlinedButton.styleFrom(
                                foregroundColor: palette.foreground,
                                side: BorderSide(color: palette.border),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                  vertical: 6,
                                ),
                                minimumSize: context.botonEnFila,
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(8),
                                ),
                              ),
                              child: Text(
                                widget.esMantencion &&
                                        accion is reglas.AccionResultado &&
                                        accion.resultado == 'APLICADO'
                                    ? 'Listo'
                                    : accion.etiqueta,
                                style: const TextStyle(fontSize: 12),
                              ),
                            );
                          }).toList(),
                        ),
                      ],

                      if (_accionAbierta != null) ...[
                        const SizedBox(height: 10),
                        Text(
                          _accionAbierta is reglas.AccionAbrirFalla
                              ? 'Describe la falla que encontraste'
                              : reglas.exigeDetalle(
                                  (_accionAbierta as reglas.AccionResultado)
                                      .resultado,
                                )
                              ? 'Detalle (obligatorio): ${(_accionAbierta as reglas.AccionResultado).resultado == 'CON_FALLA' ? 'el síntoma' : 'por qué se omite'}'
                              : 'Detalle (opcional): versión o método que usaste',
                          style: TextStyle(
                            color: palette.mutedForeground,
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 6),
                        TextField(
                          controller: _textoController,
                          maxLines: 2,
                          maxLength: 1000,
                          enabled: !_guardando,
                          style: TextStyle(
                            color: palette.foreground,
                            fontSize: 13,
                          ),
                          decoration: InputDecoration(
                            filled: true,
                            fillColor: palette.secondary,
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(8),
                              borderSide: BorderSide(color: palette.border),
                            ),
                            contentPadding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 8,
                            ),
                          ),
                        ),
                        if (_error != null) ...[
                          const SizedBox(height: 6),
                          Text(
                            _error!,
                            style: TextStyle(
                              color: palette.destructive,
                              fontSize: 12,
                            ),
                          ),
                        ],
                        const SizedBox(height: 8),
                        // Wrap y no Row: en una pantalla angosta "Guardar" y
                        // "Cancelar" pasan a la línea siguiente en vez de
                        // salirse del borde (un botón recortado tampoco se
                        // puede tocar).
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            AsyncActionButton(
                              onPressed: _guardando ? null : _confirmar,
                              style: ElevatedButton.styleFrom(
                                backgroundColor: palette.primary,
                                foregroundColor: palette.primaryForeground,
                                // Sin esto el botón pide ancho infinito
                                // dentro del Row y no se pinta: ver
                                // `botonEnFila`.
                                minimumSize: context.botonEnFila,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 14,
                                  vertical: 8,
                                ),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(8),
                                ),
                              ),
                              label: Text(
                                _accionAbierta is reglas.AccionAbrirFalla
                                    ? 'Abrir falla'
                                    : 'Guardar',
                              ),
                            ),
                            TextButton(
                              onPressed: _guardando ? null : _cancelar,
                              style: TextButton.styleFrom(
                                minimumSize: context.botonEnFila,
                              ),
                              child: Text(
                                'Cancelar',
                                style: TextStyle(
                                  color: palette.mutedForeground,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
