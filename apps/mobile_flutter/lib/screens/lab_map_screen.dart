import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/tickets_provider.dart';
import '../services/api_service.dart';
import '../services/realtime_service.dart';
import '../models/laboratorio_model.dart';
import '../models/equipment_model.dart';
import '../models/ticket_model.dart';
import '../theme/app_theme.dart';
import '../theme/app_spacing.dart';
import '../utils/estado_helpers.dart';
import '../utils/estado_presentacion.dart';
import '../utils/icon_mapper.dart';
import '../utils/ticket_list_predicates.dart';
import '../widgets/mini_plano.dart';
import '../widgets/map_skeleton.dart';
import '../widgets/animated_segmented_switch.dart';
import 'equipment_detail_screen.dart';
import 'ticket_detail_screen.dart';

enum _LabTicketCategory { failures, requests, maintenance }

class LabMapScreen extends StatefulWidget {
  final ApiService? apiService;
  final int laboratorioId;
  final int? highlightEquipoId;
  final List<int> highlightEquipoIds;
  final bool marcaFalla;

  /// `true` cuando el id es de un aula: el plano se pide a `GET /aulas/{id}`,
  /// no a `GET /laboratorios/{id}`. Sin esto, el plano de un ticket de aula
  /// se pedía a la ruta de laboratorios con el id del aula, que es otro
  /// espacio (o un 404).
  final bool esAula;

  const LabMapScreen({
    Key? key,
    required this.laboratorioId,
    this.apiService,
    this.highlightEquipoId,
    this.highlightEquipoIds = const [],
    this.marcaFalla = false,
    this.esAula = false,
  }) : super(key: key);

  @override
  State<LabMapScreen> createState() => _LabMapScreenState();
}

class _LabMapScreenState extends State<LabMapScreen> {
  late final ApiService _apiService = widget.apiService ?? ApiService();
  late final String _realtimeOwner = 'lab-map-${identityHashCode(this)}';
  int _labRequest = 0;
  int _ticketsRequest = 0;
  Laboratorio? _laboratorio;
  List<Ticket> _loadedTickets = [];
  List<Ticket> get _tickets {
    final combined = {for (final ticket in _loadedTickets) ticket.id: ticket};
    for (final ticket
        in context.read<TicketsProvider?>()?.tickets ?? <Ticket>[]) {
      final sameSpace = widget.esAula
          ? ticket.aulaId == widget.laboratorioId
          : ticket.laboratorioId == widget.laboratorioId;
      if (!sameSpace) continue;
      final previous = combined[ticket.id];
      if (previous == null || ticket.version >= previous.version) {
        combined[ticket.id] = ticket;
      }
    }
    return combined.values.toList();
  }

  bool _isLoading = true;
  bool _closedTicketsExpanded = false;
  _LabTicketCategory _ticketCategory = _LabTicketCategory.failures;
  String? _error;
  late final Set<int> _marcasActivas = {
    ...widget.highlightEquipoIds,
    if (widget.highlightEquipoId != null) widget.highlightEquipoId!,
  };

  @override
  void initState() {
    super.initState();
    _loadLaboratorio();
    _loadTickets();
    RealtimeService.instance.registerInvalidator(_realtimeOwner, (
      keys,
      dirtyAll,
    ) async {
      final kind = widget.esAula ? 'classroom' : 'lab';
      if (dirtyAll ||
          keys.any(
            (key) =>
                key.contains(':$kind:${widget.laboratorioId}') ||
                key.contains(':equipment:') ||
                key.contains(':tickets:') ||
                key.contains(':ticket:'),
          )) {
        await _refresh();
      }
    });
    RealtimeService.instance.registerScope(
      _realtimeOwner,
      widget.esAula ? 'classroom' : 'lab',
      resourceId: widget.laboratorioId.toString(),
    );
    RealtimeService.instance.registerCacheClearer(_realtimeOwner, (
      isCurrent,
    ) async {
      _labRequest++;
      _ticketsRequest++;
      if (mounted && isCurrent()) {
        setState(() {
          _laboratorio = null;
          _loadedTickets = [];
        });
      }
    });
  }

  @override
  void dispose() {
    RealtimeService.instance.unregisterInvalidator(_realtimeOwner);
    RealtimeService.instance.unregisterScope(_realtimeOwner);
    RealtimeService.instance.unregisterCacheClearer(_realtimeOwner);
    super.dispose();
  }

  Future<void> _refresh() async {
    if (!mounted) return;
    await Future.wait([_loadLaboratorio(showLoading: false), _loadTickets()]);
  }

  Future<void> _loadLaboratorio({bool showLoading = true}) async {
    if (!mounted) return;
    final request = ++_labRequest;
    setState(() {
      if (showLoading) _isLoading = true;
      _error = null;
    });

    try {
      final response = widget.esAula
          ? await _apiService.getAulaById(widget.laboratorioId)
          : await _apiService.getLaboratorioById(widget.laboratorioId);
      if (!mounted || request != _labRequest) return;
      setState(() {
        _laboratorio = Laboratorio.fromJson(response);
        _isLoading = false;
      });
    } catch (e) {
      if (!mounted || request != _labRequest) return;
      setState(() {
        _error = e.toString();
        _isLoading = false;
      });
    }
  }

  Future<void> _loadTickets() async {
    final request = ++_ticketsRequest;
    try {
      final allTickets = await _apiService.getAssignedTickets();
      final labTickets = allTickets
          .where(
            (t) => widget.esAula
                ? t['aulaId'] == widget.laboratorioId
                : t['laboratorioId'] == widget.laboratorioId,
          )
          .map((t) => Ticket.fromJson(t))
          .toList();

      if (!mounted || request != _ticketsRequest) return;
      setState(() {
        _loadedTickets = labTickets;
      });
    } catch (e) {
      // Error cargando tickets - no afecta la UI principal
    }
  }

  @override
  Widget build(BuildContext context) {
    context.watch<TicketsProvider?>();
    final palette = context.palette;
    final textTheme = Theme.of(context).textTheme;

    return Scaffold(
      backgroundColor: palette.background,
      appBar: AppBar(
        backgroundColor: palette.background,
        surfaceTintColor: Colors.transparent,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Text(
              _laboratorio?.nombre ??
                  (widget.esAula ? 'Mapa del Aula' : 'Mapa del Laboratorio'),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: textTheme.titleMedium?.copyWith(
                fontWeight: FontWeight.w600,
                color: palette.foreground,
              ),
            ),
            if (!_isLoading && _laboratorio != null)
              Text(
                _getEquipmentSummary(),
                style: textTheme.bodySmall?.copyWith(
                  color: palette.mutedForeground,
                ),
              ),
          ],
        ),
        leading: IconButton(
          icon: Icon(Icons.arrow_back, color: palette.foreground),
          onPressed: () => Navigator.of(context).pop(),
        ),
        actions: [
          IconButton(
            icon: Icon(Icons.refresh, color: palette.foreground),
            onPressed: _refresh,
            tooltip: 'Recargar',
          ),
        ],
      ),
      body: _isLoading
          ? SingleChildScrollView(
              physics: const AlwaysScrollableScrollPhysics(),
              child: const MapSkeleton(
                filas: 5,
                columnas: 9,
                mostrarCabecera: true,
                mostrarListaTickets: true,
              ),
            )
          : _error != null
          ? Center(
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(
                    Icons.error_outline,
                    color: palette.destructive,
                    size: 60,
                  ),
                  const SizedBox(height: 16),
                  Text(
                    'Error al cargar el laboratorio',
                    style: textTheme.titleMedium?.copyWith(
                      color: palette.destructive,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 24),
                    child: Text(
                      _error!,
                      style: textTheme.bodyMedium?.copyWith(
                        color: palette.mutedForeground,
                      ),
                      textAlign: TextAlign.center,
                    ),
                  ),
                  const SizedBox(height: 24),
                  FilledButton.icon(
                    onPressed: _refresh,
                    icon: const Icon(Icons.refresh),
                    label: const Text('Reintentar'),
                    style: FilledButton.styleFrom(
                      backgroundColor: palette.primary,
                      foregroundColor: palette.primaryForeground,
                    ),
                  ),
                ],
              ),
            )
          : RefreshIndicator(
              onRefresh: () async {
                await _refresh();
              },
              color: palette.primary,
              backgroundColor: palette.background,
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.all(16),
                children: [
                  Card(
                    color: palette.card,
                    elevation: 0,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(24),
                      side: BorderSide(color: palette.border),
                    ),
                    margin: EdgeInsets.zero,
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: _buildLayoutGrid(palette),
                    ),
                  ),
                  if (_tickets.isNotEmpty) ...[
                    const SizedBox(height: 18),
                    _buildTicketsSection(palette),
                  ],
                  const SizedBox(height: 14),
                  _buildLegend(palette),
                  const SizedBox(height: 20),
                ],
              ),
            ),
    );
  }

  Widget _buildLayoutGrid(AppColorPalette palette) {
    if (_laboratorio == null || _laboratorio!.layoutJson.isEmpty) {
      return Center(
        child: Text(
          'No hay layout disponible',
          style: TextStyle(color: palette.mutedForeground, fontSize: 14),
        ),
      );
    }

    return MiniPlano(
      layout: _laboratorio!.layoutJson,
      tamano: MiniPlanoTamano.grande,
      modo: MiniPlanoModo.ver,
      equiposResaltados: _marcasActivas.toList(),
      tipoMarca: widget.marcaFalla ? 'FALLA' : 'INFO',
      onEquipoTap: (id) {
        if (_marcasActivas.contains(id)) {
          setState(() => _marcasActivas.remove(id));
        }
        Equipment? equipment;
        for (final slot in _laboratorio!.layoutJson.expand((row) => row)) {
          if (slot.equipo?.id == id) {
            equipment = slot.equipo;
            break;
          }
        }
        if (equipment == null) {
          for (final item in _laboratorio!.equipos) {
            if (item.id == id) {
              equipment = item;
              break;
            }
          }
        }
        if (equipment != null) {
          final confirmed = context.read<TicketsProvider?>()?.equipmentById(id);
          _showEquipmentDetails(
            confirmed == null
                ? equipment
                : equipment.withConfirmedState(confirmed),
          );
        }
      },
    );
  }

  String _getEquipmentSummary() {
    if (_laboratorio == null) return '';

    final allSlots = <Slot>[];
    for (var row in _laboratorio!.layoutJson) {
      allSlots.addAll(row);
    }

    final equipment = _laboratorio!.equipos.isNotEmpty
        ? _laboratorio!.equipos
        : allSlots.map((slot) => slot.equipo).whereType<Equipment>().toList();
    final totalEquipment = equipment.map((item) => item.id).toSet().length;
    final activeEquipment = equipment
        .where(
          (item) =>
              item.estadoTecnico != 'FALLA_REPORTADA' &&
              item.estadoOperativo == 'ACTIVO',
        )
        .map((item) => item.id)
        .toSet()
        .length;

    return '$activeEquipment/$totalEquipment equipos activos';
  }

  void _showEquipmentDetails(Equipment equipment) {
    showModalBottomSheet(
      context: context,
      backgroundColor: Colors.transparent,
      isScrollControlled: true,
      builder: (context) {
        final palette = context.palette;
        final textTheme = Theme.of(context).textTheme;

        return Container(
          decoration: BoxDecoration(
            color: palette.background,
            borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
            border: Border.all(color: palette.border),
          ),
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: palette.mutedForeground.withOpacity(0.3),
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
              const SizedBox(height: 24),

              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: palette.secondary,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Icon(
                      IconMapper.getIconForTipo(equipment.iconoTipo),
                      color: palette.primary,
                      size: 32,
                    ),
                  ),
                  const SizedBox(width: 16),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          equipment.tipo,
                          style: textTheme.titleLarge?.copyWith(
                            fontWeight: FontWeight.bold,
                            color: palette.foreground,
                          ),
                        ),
                        if (equipment.marca != null)
                          Text(
                            '${equipment.marca} ${equipment.modelo ?? ''}',
                            style: textTheme.bodyMedium?.copyWith(
                              color: palette.mutedForeground,
                            ),
                          ),
                      ],
                    ),
                  ),
                ],
              ),

              const SizedBox(height: 24),

              // Status Cards
              Row(
                children: [
                  Expanded(
                    child: _buildStatusCard(
                      palette,
                      'Estado Técnico',
                      equipment.getEstadoTecnicoDisplay(),
                      getEstadoTecnicoColor(equipment.estadoTecnico, palette),
                      getEstadoTecnicoIcon(equipment.estadoTecnico),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: _buildStatusCard(
                      palette,
                      'Operativo',
                      equipment.getEstadoOperativoDisplay(),
                      getEstadoOperativoColor(
                        equipment.estadoOperativo,
                        palette,
                      ),
                      getEstadoOperativoIcon(equipment.estadoOperativo),
                    ),
                  ),
                ],
              ),

              const SizedBox(height: 24),

              SizedBox(
                width: double.infinity,
                child: FilledButton.icon(
                  onPressed: () {
                    Navigator.pop(context); // Close modal
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) =>
                            EquipmentDetailScreen(equipoId: equipment.id),
                      ),
                    ).then((_) => _refresh()); // Reload on return
                  },
                  icon: const Icon(Icons.info_outline),
                  label: const Text('Ver Detalles Completos'),
                  style: FilledButton.styleFrom(
                    padding: const EdgeInsets.symmetric(vertical: 16),
                  ),
                ),
              ),

              const SizedBox(height: 16),
            ],
          ),
        );
      },
    );
  }

  Widget _buildStatusCard(
    AppColorPalette palette,
    String title,
    String status,
    Color color,
    IconData icon,
  ) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: color.withOpacity(0.1),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: color.withOpacity(0.3)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, size: 16, color: color),
              const SizedBox(width: 8),
              Text(
                title,
                style: TextStyle(
                  fontSize: 12,
                  color: palette.mutedForeground,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            status,
            style: TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.bold,
              color: color,
            ),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
        ],
      ),
    );
  }

  Widget _buildTicketsSection(AppColorPalette palette) {
    final categorized = _tickets.where((ticket) {
      return switch (_ticketCategory) {
        _LabTicketCategory.failures => TicketListPredicates.matchesCategory(
          ticket,
          TicketListCategory.failures,
        ),
        _LabTicketCategory.requests => TicketListPredicates.matchesCategory(
          ticket,
          TicketListCategory.requests,
        ),
        _LabTicketCategory.maintenance => ticket.mantencionProgramada,
      };
    }).toList();
    final active = categorized.where(TicketListPredicates.isOpen).toList();
    final closed = categorized
        .where((ticket) => !TicketListPredicates.isOpen(ticket))
        .toList();
    final failureCount = _tickets
        .where(
          (ticket) =>
              TicketListPredicates.matchesCategory(
                ticket,
                TicketListCategory.failures,
              ) &&
              TicketListPredicates.isOpen(ticket),
        )
        .length;
    final requestCount = _tickets
        .where(
          (ticket) =>
              TicketListPredicates.matchesCategory(
                ticket,
                TicketListCategory.requests,
              ) &&
              TicketListPredicates.isOpen(ticket),
        )
        .length;
    final maintenanceCount = _tickets
        .where(
          (ticket) =>
              ticket.mantencionProgramada &&
              TicketListPredicates.isOpen(ticket),
        )
        .length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(bottom: AppSpacing.section),
          child: AnimatedSegmentedSwitch<_LabTicketCategory>(
            selected: _ticketCategory,
            onChanged: (category) => setState(() {
              _ticketCategory = category;
              _closedTicketsExpanded = false;
            }),
            segments: [
              AnimatedSegment(
                value: _LabTicketCategory.failures,
                label: 'Fallas',
                semanticsLabel: 'Fallas',
                count: failureCount,
              ),
              AnimatedSegment(
                value: _LabTicketCategory.requests,
                label: 'Solicitudes',
                semanticsLabel: 'Solicitudes',
                count: requestCount,
              ),
              AnimatedSegment(
                value: _LabTicketCategory.maintenance,
                label: 'Mantenciones',
                semanticsLabel: 'Mantenciones',
                count: maintenanceCount,
              ),
            ],
            activeColor: palette.primary,
            countColor: palette.mutedForeground,
            countBackgroundColor: palette.secondary,
          ),
        ),
        if (closed.isNotEmpty) const SizedBox(height: AppSpacing.section),
        Padding(
          padding: const EdgeInsets.fromLTRB(4, 4, 4, 10),
          child: Row(
            children: [
              Icon(
                Icons.assignment_outlined,
                size: 18,
                color: palette.mutedForeground,
              ),
              const SizedBox(width: 8),
              Text(
                'Tickets activos',
                style: Theme.of(context).textTheme.titleSmall?.copyWith(
                  color: palette.foreground,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const Spacer(),
              Text(
                '${active.length}',
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: palette.mutedForeground),
              ),
            ],
          ),
        ),
        ...active.map((ticket) => _buildTicketItem(palette, ticket)),
        if (closed.isNotEmpty) ...[
          Semantics(
            button: true,
            expanded: _closedTicketsExpanded,
            label: 'Cerrados · ${closed.length}',
            child: InkWell(
              onTap: () => setState(
                () => _closedTicketsExpanded = !_closedTicketsExpanded,
              ),
              child: SizedBox(
                height: 48,
                child: Row(
                  children: [
                    Text(
                      'Cerrados · ${closed.length}',
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: palette.mutedForeground,
                      ),
                    ),
                    const Spacer(),
                    AnimatedRotation(
                      turns: _closedTicketsExpanded ? .25 : 0,
                      duration: Duration(
                        milliseconds: MediaQuery.disableAnimationsOf(context)
                            ? 0
                            : 180,
                      ),
                      child: Icon(
                        Icons.chevron_right,
                        color: palette.mutedForeground,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          AnimatedSize(
            duration: Duration(
              milliseconds: MediaQuery.disableAnimationsOf(context) ? 0 : 180,
            ),
            curve: Curves.easeInOut,
            alignment: Alignment.topCenter,
            child: _closedTicketsExpanded
                ? Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: closed
                        .map((ticket) => _buildTicketItem(palette, ticket))
                        .toList(),
                  )
                : const SizedBox(width: double.infinity),
          ),
        ],
      ],
    );
  }

  Widget _buildTicketItem(AppColorPalette palette, Ticket ticket) {
    final isOpen = esTicketAbierto(ticket.estado);
    final statusColor = colorEstadoTicket(
      ticket.estado,
      palette,
      tipo: ticket.tipo,
    );
    final statusLabel = humanizarEstadoTicket(ticket.estado, tipo: ticket.tipo);
    final meta =
        '#${ticket.id} · ${ticket.itemsEquipo.length} equipo${ticket.itemsEquipo.length == 1 ? '' : 's'}';
    return Card(
      color: palette.card,
      elevation: 0,
      margin: const EdgeInsets.only(bottom: 8),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(20),
        side: BorderSide(color: palette.border),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(20),
        onTap: () async {
          await Navigator.push(
            context,
            MaterialPageRoute(
              builder: (_) => TicketDetailScreen(ticket: ticket),
            ),
          );
          await _refresh();
        },
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      ticket.titulo,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        fontWeight: FontWeight.w600,
                        color: isOpen
                            ? palette.foreground
                            : palette.mutedForeground,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      meta,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: palette.mutedForeground,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 10),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 5,
                ),
                decoration: BoxDecoration(
                  color: fondoEstadoTicket(
                    ticket.estado,
                    palette,
                    opacidad: .22,
                  ),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Text(
                  statusLabel,
                  style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    color: statusColor,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildLegend(AppColorPalette palette) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 8),
    child: Wrap(
      spacing: 16,
      runSpacing: 8,
      children: [
        _buildLegendItem(
          palette,
          'Activo',
          colorIndicadorEstadoEquipo('ACTIVO', palette),
        ),
        _buildLegendItem(
          palette,
          'Falla',
          colorIndicadorEstadoEquipo('FALLA_REPORTADA', palette),
        ),
        _buildLegendItem(
          palette,
          'Reparación',
          colorIndicadorEstadoEquipo('EN_REPARACION', palette),
        ),
        _buildLegendItem(
          palette,
          'Reparado',
          colorIndicadorEstadoEquipo('REPARADO', palette),
        ),
      ],
    ),
  );

  Widget _buildLegendItem(AppColorPalette palette, String label, Color color) =>
      Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 8,
            height: 8,
            decoration: BoxDecoration(color: color, shape: BoxShape.circle),
          ),
          const SizedBox(width: 6),
          Text(
            label,
            style: Theme.of(
              context,
            ).textTheme.bodySmall?.copyWith(color: palette.mutedForeground),
          ),
        ],
      );
}
