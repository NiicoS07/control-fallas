import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../models/ticket_model.dart';
import '../providers/auth_provider.dart';
import '../providers/tickets_provider.dart';
import '../services/api_service.dart';
import '../services/espacio_plano_service.dart';
import '../services/realtime_service.dart';
import '../theme/app_theme.dart';
import '../utils/estado_presentacion.dart';
import '../tickets/orden_equipos.dart';
import '../tickets/plano_equipos.dart';
import '../tickets/solicitud_ejecucion.dart' as reglas;
import '../widgets/solicitud_equipos.dart';
import '../widgets/async_action_button.dart';
import '../widgets/ticket_mapa_equipos.dart';
import 'ticket_chat_screen.dart';

/// El flujo de reparación sigue en TicketDetailScreen; esta pantalla solo
/// permite participar y ejecutar una planificación hecha por administración.
class MantencionDetailScreen extends StatefulWidget {
  final Ticket ticket;
  final ApiService? apiService;
  const MantencionDetailScreen({
    super.key,
    required this.ticket,
    this.apiService,
  });
  @override
  State<MantencionDetailScreen> createState() => _MantencionDetailScreenState();
}

class _MantencionDetailScreenState extends State<MantencionDetailScreen> {
  late final _api = widget.apiService ?? ApiService();
  TicketsProvider? _ticketsProvider;
  TicketCacheSession? _cacheSession;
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
  void didChangeDependencies() {
    super.didChangeDependencies();
    final provider = context.read<TicketsProvider?>();
    if (identical(provider, _ticketsProvider)) return;
    _ticketsProvider?.removeListener(_syncCachedTicket);
    _ticketsProvider = provider;
    _cacheSession = provider?.cacheSession;
    provider?.addListener(_syncCachedTicket);
  }

  void _syncCachedTicket() {
    if (!mounted) return;
    final session = _ticketsProvider?.cacheSession;
    if (!identical(session, _cacheSession)) {
      _cacheSession = session;
      _secuencia++;
      setState(() => _actualizada = false);
      return;
    }
    final cached = _ticketsProvider?.ticketById(_ticket.id);
    if (!mounted || cached == null || identical(cached, _ticket)) return;
    _secuencia++;
    setState(() {
      _ticket = cached;
      _actualizada = true;
    });
  }

  @override
  void dispose() {
    _ticketsProvider?.removeListener(_syncCachedTicket);
    _secuencia++;
    RealtimeService.instance.unregisterInvalidator(_clave);
    RealtimeService.instance.unregisterScope(_clave);
    super.dispose();
  }

  Future<void> _recargar() async {
    final provider = context.read<TicketsProvider?>();
    final session = provider?.cacheSession;
    final secuencia = ++_secuencia;
    try {
      final json = await _api.getTicketById(_ticket.id);
      if (!mounted ||
          secuencia != _secuencia ||
          (provider != null && !provider.isSessionCurrent(session!))) {
        return;
      }
      final accepted =
          provider?.applyTicketJson(
            json,
            session: session!,
            fallback: _ticket,
            invalidatePendingReads: false,
          ) ??
          (provider == null ? _ticket.mergeServerJson(json) : null);
      if (accepted == null) return;
      setState(() {
        _ticket = accepted;
        _actualizada = true;
        _error = null;
      });
    } catch (e) {
      if (!mounted ||
          secuencia != _secuencia ||
          (provider != null && !provider.isSessionCurrent(session!))) {
        return;
      }
      setState(() {
        _actualizada = false;
        _error = e.toString().replaceFirst('Exception: ', '');
      });
    }
  }

  Future<void> _participar(bool tomar) async {
    if (_ocupado) return;
    final session = _ticketsProvider!.cacheSession;
    setState(() => _ocupado = true);
    try {
      final response = await _api.participarMantencion(
        _ticket.id,
        tomar: tomar,
      );
      if (!mounted || !_ticketsProvider!.isSessionCurrent(session)) return;
      _secuencia++;
      await _ticketsProvider!.applyMutationResponse(
        _ticket,
        response,
        session: session,
        apiService: _api,
      );
    } catch (e) {
      if (mounted && _ticketsProvider!.isSessionCurrent(session)) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted && _ticketsProvider!.isSessionCurrent(session)) {
        setState(() => _ocupado = false);
      }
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
                      color: colorEstadoTicket(
                        i.resultado ?? 'PENDIENTE',
                        palette,
                      ),
                    ),
                  )
                  .toList(),
            ),
            SolicitudEquipos(
              ticketId: _ticket.id,
              ticket: _ticket,
              apiService: _api,
              items: items,
              esMantencion: true,
              alcanceEspacioCompleto: _ticket.alcanceEspacioCompleto,
              ubicacion: 'Laboratorio',
              puedeEjecutar: puedeEjecutar,
              estado: _ticket.estado,
              onCambiado: _syncCachedTicket,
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
  final Future<void> Function(bool) onParticipar;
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
    final description = ticket.descripcion?.trim();
    final showDescription =
        description != null &&
        description.length > 1 &&
        description.toLowerCase() != 'n/a' &&
        description.toLowerCase() != ticket.titulo.trim().toLowerCase();
    final statusColor = colorEstadoTicket(
      ticket.estado,
      palette,
      tipo: 'MANTENCION',
    );
    return Card(
      color: palette.card,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(24),
        side: BorderSide(color: palette.border),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              ticket.titulo,
              style: Theme.of(context).textTheme.titleLarge?.copyWith(
                color: palette.foreground,
                fontSize: 21,
                fontWeight: FontWeight.w600,
                letterSpacing: -0.3,
              ),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                _MantencionPill(
                  label: ticket.periodo ?? 'Sin período',
                  color: palette.mutedForeground,
                  background: palette.secondary,
                ),
                _MantencionPill(
                  label: humanizarEstadoTicket(
                    ticket.estado,
                    tipo: 'MANTENCION',
                  ),
                  color: statusColor,
                  background: fondoEstadoTicket(
                    ticket.estado,
                    palette,
                    opacidad: .22,
                  ),
                ),
                if (ticket.categoriaMantencion != null)
                  _MantencionPill(
                    label: ticket.categoriaMantencion!.nombre,
                    color: palette.mutedForeground,
                    background: palette.secondary,
                  ),
              ],
            ),
            if (showDescription) ...[
              const SizedBox(height: 10),
              Text(
                description!,
                style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  color: palette.mutedForeground,
                  height: 1.35,
                ),
              ),
            ],
            const SizedBox(height: 18),
            Row(
              children: [
                Expanded(
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(6),
                    child: LinearProgressIndicator(
                      minHeight: 6,
                      value: ticket.itemsEquipo.isEmpty
                          ? 0
                          : resueltos / ticket.itemsEquipo.length,
                      backgroundColor: palette.secondary,
                      color: palette.primary,
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Text(
                  '$resueltos/${ticket.itemsEquipo.length} resueltos',
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: palette.mutedForeground,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
            if (listos != resueltos) ...[
              const SizedBox(height: 4),
              Text(
                '$listos listos',
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: palette.mutedForeground),
              ),
            ],
            const SizedBox(height: 14),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: palette.secondary,
                borderRadius: BorderRadius.circular(16),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(
                    Icons.groups_outlined,
                    size: 18,
                    color: palette.mutedForeground,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      ticket.asignaciones.isEmpty
                          ? 'Sin soportes asignados'
                          : 'La tomaron: ${ticket.asignaciones.map((a) => a.nombre).join(', ')}',
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: palette.foreground,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            if (ticket.solicitudOrigenId != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  'Desde solicitud #${ticket.solicitudOrigenId}',
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: palette.mutedForeground,
                  ),
                ),
              ),
            if (ticket.abierta) ...[
              const SizedBox(height: 12),
              if (rol == 'ADMIN' || participa)
                Text(
                  rol == 'ADMIN'
                      ? 'La ejecución se registra por soporte desde la app móvil.'
                      : 'Marca Listo en cada equipo al terminar. Se cerrará al resolverlos todos.',
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: palette.mutedForeground,
                  ),
                ),
              if (rol == 'SOPORTE_TECNICO')
                Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: SizedBox(
                    width: double.infinity,
                    child: AsyncActionButton(
                      variant: ActionButtonVariant.filled,
                      busy: ocupado,
                      onPressed: ocupado
                          ? null
                          : () => onParticipar(!participa),
                      icon: Icon(participa ? Icons.logout : Icons.add_task),
                      label: Text(
                        participa ? 'Dejar mantención' : 'Tomar mantención',
                      ),
                      style: FilledButton.styleFrom(
                        minimumSize: const Size.fromHeight(48),
                        backgroundColor: palette.primary,
                        foregroundColor: palette.primaryForeground,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(16),
                        ),
                      ),
                    ),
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

class _MantencionPill extends StatelessWidget {
  final String label;
  final Color color;
  final Color background;
  const _MantencionPill({
    required this.label,
    required this.color,
    required this.background,
  });

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
    decoration: BoxDecoration(
      color: background,
      borderRadius: BorderRadius.circular(20),
    ),
    child: Text(
      label,
      style: Theme.of(context).textTheme.labelSmall?.copyWith(
        color: color,
        fontWeight: FontWeight.w600,
      ),
    ),
  );
}
