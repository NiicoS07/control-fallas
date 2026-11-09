import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../models/ticket_model.dart';
import '../providers/auth_provider.dart';
import '../providers/tickets_provider.dart';
import '../services/api_service.dart';
import '../services/espacio_plano_service.dart';
import '../services/realtime_service.dart';
import '../theme/app_theme.dart';
import '../tickets/orden_equipos.dart';
import '../tickets/plano_equipos.dart';
import '../tickets/solicitud_ejecucion.dart' as reglas;
import '../widgets/solicitud_equipos.dart';
import '../widgets/ticket_mapa_equipos.dart';
import 'ticket_chat_screen.dart';

/// El flujo de reparación sigue en TicketDetailScreen; esta pantalla solo
/// permite participar y ejecutar una planificación hecha por administración.
class MantencionDetailScreen extends StatefulWidget {
  final Ticket ticket;
  const MantencionDetailScreen({super.key, required this.ticket});
  @override
  State<MantencionDetailScreen> createState() => _MantencionDetailScreenState();
}

class _MantencionDetailScreenState extends State<MantencionDetailScreen> {
  final _api = ApiService();
  late Ticket _ticket;
  bool _ocupado = false;
  bool _actualizada = false;
  String? _error;
  PlanoEspacio? _plano;
  int? _seleccionado;
  int _secuencia = 0;
  final Map<int, GlobalKey> _claves = {};
  String get _clave => 'mantencion-detail-${widget.ticket.id}';

  @override
  void initState() {
    super.initState();
    _ticket = widget.ticket;
    RealtimeService.instance.registerInvalidator(_clave, (keys, dirty) async {
      if (dirty || RealtimeService.invalidatesTicket(keys, _ticket.id)) {
        await _recargar();
      }
    });
    RealtimeService.instance.registerScope(
      _clave,
      'ticket',
      resourceId: _ticket.id,
    );
    _recargar();
    EspacioPlanoService.instance
        .cargar(laboratorioId: _ticket.laboratorioId)
        .then((p) {
          if (mounted) setState(() => _plano = p);
        });
  }

  @override
  void dispose() {
    _secuencia++;
    RealtimeService.instance.unregisterInvalidator(_clave);
    RealtimeService.instance.unregisterScope(_clave);
    super.dispose();
  }

  Future<void> _recargar() async {
    final secuencia = ++_secuencia;
    try {
      final json = await _api.getTicketById(_ticket.id);
      if (!mounted || secuencia != _secuencia) return;
      setState(() {
        _ticket = Ticket.fromJson(json);
        _actualizada = true;
        _error = null;
      });
      context.read<TicketsProvider>().updateTicketLocally(_ticket);
    } catch (e) {
      if (!mounted || secuencia != _secuencia) return;
      setState(() {
        _actualizada = false;
        _error = e.toString().replaceFirst('Exception: ', '');
      });
    }
  }

  Future<void> _participar(bool tomar) async {
    setState(() => _ocupado = true);
    try {
      await _api.participarMantencion(_ticket.id, tomar: tomar);
      await _recargar();
      if (mounted) await context.read<TicketsProvider>().refreshTickets();
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _ocupado = false);
    }
  }

  void _seleccionar(int equipoId) {
    setState(() => _seleccionado = equipoId);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final item = _ticket.itemsEquipo.firstWhere(
        (i) => i.equipoId == equipoId,
      );
      final destino = _claves[item.id]?.currentContext;
      if (destino != null) {
        Scrollable.ensureVisible(
          destino,
          duration: const Duration(milliseconds: 250),
          alignment: .15,
        );
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final usuario = context.watch<AuthProvider>().user;
    final participa = _ticket.participa(usuario?.id);
    final puedeEjecutar =
        _actualizada &&
        _ticket.abierta &&
        participa &&
        usuario?.rol == 'SOPORTE_TECNICO';
    final items = ordenarEquiposSolicitud(
      _ticket.itemsEquipo,
      resultado: (i) => i.resultado,
      id: (i) => i.id,
      posicion: (i) => _plano?.ordenDe(i.equipoId),
    );
    return Scaffold(
      backgroundColor: palette.background,
      appBar: AppBar(
        title: Text('Mantención #${_ticket.id}'),
        actions: [
          IconButton(
            onPressed: _recargar,
            icon: const Icon(Icons.refresh),
            tooltip: 'Actualizar',
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _recargar,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            MantencionCabecera(
              ticket: _ticket,
              usuarioId: usuario?.id,
              rol: usuario?.rol,
              ocupado: _ocupado || !_actualizada,
              onParticipar: _participar,
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.all(12),
                child: Text(
                  _error!,
                  style: TextStyle(color: palette.destructive),
                ),
              ),
            if (!_actualizada && _error == null)
              const LinearProgressIndicator(),
            TicketMapaEquipos(
              plano: _plano,
              laboratorioId: _ticket.laboratorioId,
              seleccionado: _seleccionado,
              onSeleccionar: _seleccionar,
              equipos: items
                  .map(
                    (i) => EquipoEnPlano(
                      equipoId: i.equipoId,
                      nombre: i.equipo?.tipo ?? 'Equipo ${i.equipoId}',
                      codigo: i.equipo?.codigoQR,
                      estado: i.resultado == 'APLICADO'
                          ? 'Listo'
                          : reglas.resultadoLabel(i.resultado),
                      color: i.resultado == 'APLICADO'
                          ? Colors.teal
                          : i.resultado == 'CON_FALLA'
                          ? palette.destructive
                          : palette.mutedForeground,
                    ),
                  )
                  .toList(),
            ),
            SolicitudEquipos(
              ticketId: _ticket.id,
              items: items,
              esMantencion: true,
              alcanceEspacioCompleto: _ticket.alcanceEspacioCompleto,
              ubicacion: 'Laboratorio',
              puedeEjecutar: puedeEjecutar,
              estado: _ticket.estado,
              onCambiado: _recargar,
              seleccionado: _seleccionado,
              onSeleccionar: _seleccionar,
              claveDe: (id) => _claves.putIfAbsent(id, () => GlobalKey()),
              posicionDe: (id) => _plano?.posicionDe(id)?.descripcion,
            ),
            const SizedBox(height: 12),
            OutlinedButton.icon(
              onPressed: () async {
                await Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => TicketChatScreen(ticket: _ticket),
                  ),
                );
                await _recargar();
              },
              icon: const Icon(Icons.chat_outlined),
              label: const Text('Ver conversación'),
            ),
          ],
        ),
      ),
    );
  }
}

/// Cabecera sin servicios: mantiene Tomar/Dejar y el progreso legibles en
/// pantallas angostas y con tamaños de texto de accesibilidad.
class MantencionCabecera extends StatelessWidget {
  final Ticket ticket;
  final String? usuarioId;
  final String? rol;
  final bool ocupado;
  final ValueChanged<bool> onParticipar;
  const MantencionCabecera({
    super.key,
    required this.ticket,
    required this.usuarioId,
    required this.rol,
    required this.onParticipar,
    this.ocupado = false,
  });
  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final participa = ticket.participa(usuarioId);
    final listos = ticket.itemsEquipo
        .where((i) => i.resultado == 'APLICADO')
        .length;
    final resueltos = ticket.itemsEquipo
        .where((i) => i.resultado == 'APLICADO' || i.resultado == 'OMITIDO')
        .length;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(ticket.titulo, style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 8),
            Text(
              'Período: ${ticket.periodo ?? '—'} · ${ticket.getEstadoDisplay()}',
            ),
            if (ticket.categoriaMantencion != null)
              Text(ticket.categoriaMantencion!.nombre),
            const SizedBox(height: 12),
            Text(ticket.descripcion ?? ''),
            const SizedBox(height: 12),
            LinearProgressIndicator(
              value: ticket.itemsEquipo.isEmpty
                  ? 0
                  : resueltos / ticket.itemsEquipo.length,
            ),
            const SizedBox(height: 6),
            Text(
              '$listos listos · $resueltos/${ticket.itemsEquipo.length} resueltos',
            ),
            const SizedBox(height: 8),
            Text(
              ticket.asignaciones.isEmpty
                  ? 'Sin soportes asignados'
                  : 'La tomaron: ${ticket.asignaciones.map((a) => a.nombre).join(', ')}',
            ),
            if (ticket.solicitudOrigenId != null)
              Text('Desde solicitud #${ticket.solicitudOrigenId}'),
            if (ticket.abierta) ...[
              const SizedBox(height: 12),
              Text(
                rol == 'ADMIN'
                    ? 'La ejecución se registra por soporte desde la app móvil.'
                    : participa
                    ? 'Marca Listo en cada equipo al terminar. Se cerrará al resolverlos todos.'
                    : 'Toma esta mantención para marcar equipos. Pueden trabajar varios soportes a la vez.',
                style: TextStyle(color: palette.mutedForeground),
              ),
              if (rol == 'SOPORTE_TECNICO')
                Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      ElevatedButton.icon(
                        onPressed: ocupado
                            ? null
                            : () => onParticipar(!participa),
                        style: ElevatedButton.styleFrom(
                          minimumSize: context.botonEnFila,
                        ),
                        icon: Icon(participa ? Icons.logout : Icons.add_task),
                        label: Text(
                          participa ? 'Dejar mantención' : 'Tomar mantención',
                        ),
                      ),
                    ],
                  ),
                ),
            ] else ...[
              const SizedBox(height: 8),
              Text(
                ticket.estado == 'CANCELADO'
                    ? 'Mantención cancelada. Se conserva el avance registrado.'
                    : ticket.cerradoConExcepciones
                    ? 'Cerrada con excepciones. Consulta los comentarios.'
                    : 'Mantención completada.',
              ),
            ],
          ],
        ),
      ),
    );
  }
}
