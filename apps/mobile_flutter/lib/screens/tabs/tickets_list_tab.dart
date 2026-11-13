import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../providers/tickets_provider.dart';
import '../../providers/auth_provider.dart';
import '../../models/ticket_model.dart';
import '../../theme/app_theme.dart';
import '../../services/api_service.dart';
import '../../utils/message_helper.dart';
import '../../utils/estado_presentacion.dart';
import '../ticket_detail_screen.dart';
import '../../widgets/animated_widgets.dart';
import '../../widgets/tipo_reporte_badge.dart';
import '../../widgets/animated_segmented_switch.dart';
import '../../utils/ticket_novelty_store.dart';
import '../../utils/ticket_list_predicates.dart';

enum TicketViewMode { cards, list }

enum _TipoTicketFiltro { fallas, solicitudes }

enum TicketListMode {
  available, // Tickets disponibles (sin asignar)
  myTickets, // Mis tickets asignados
  teamTickets, // Tickets de otras personas del equipo (solo lectura)
}

class TicketsListTab extends StatefulWidget {
  final TicketListMode mode;
  final TicketNoveltyStore? novelties;
  final ValueChanged<TicketListMode>? onModeChanged;

  const TicketsListTab({Key? key, required this.mode, this.novelties, this.onModeChanged}) : super(key: key);

  // Constructor helper para mantener compatibilidad
  const TicketsListTab.available({Key? key, this.novelties, this.onModeChanged})
    : mode = TicketListMode.available,
      super(key: key);
  const TicketsListTab.myTickets({Key? key, this.novelties, this.onModeChanged})
    : mode = TicketListMode.myTickets,
      super(key: key);
  const TicketsListTab.teamTickets({Key? key, this.novelties, this.onModeChanged})
    : mode = TicketListMode.teamTickets,
      super(key: key);

  @override
  State<TicketsListTab> createState() => TicketsListTabState();
}

class TicketsListTabState extends State<TicketsListTab> {
  TicketViewMode _viewMode = TicketViewMode.cards;
  String? _selectedEstado;
  _TipoTicketFiltro _tipoTicketFiltro = _TipoTicketFiltro.fallas;
  final TextEditingController _searchController = TextEditingController();
  final ScrollController _listScrollController = ScrollController();
  int _lastRealtimeSequence = 0;
  final Map<String, double> _highlightedIds = {};
  String _searchQuery = '';
  late bool _filtersLoaded;

  bool isViewingSegment(String key) => _segmentKey(_tipoTicketFiltro) == key;
  String get currentNoveltySegment => _segmentKey(_tipoTicketFiltro);
  bool get isViewingTeamScope => widget.mode == TicketListMode.teamTickets;

  void clearCurrentScopeNovelty({required bool team}) {
    final segment = _segmentKey(_tipoTicketFiltro);
    widget.novelties?.clear(1, team ? 'team-$segment' : segment);
  }

  void selectTicket(Ticket ticket) {
    final segment = _ticketSegment(ticket);
    if (segment == null) return;
    if (!mounted) return;
    setState(() {
      _tipoTicketFiltro = segment;
      _highlightedIds[ticket.id] = 1;
    });
    Future<void>.delayed(const Duration(milliseconds: 1200), () {
      if (mounted) setState(() => _highlightedIds.remove(ticket.id));
    });
  }

  @override
  void initState() {
    super.initState();
    // Solo cargar filtros guardados para mis tickets
    _filtersLoaded = widget.mode != TicketListMode.myTickets;

    // Solo cargar filtros guardados si es mis tickets
    if (widget.mode == TicketListMode.myTickets) {
      _loadFiltersSync();
    }
  }

  @override
  void dispose() {
    _searchController.dispose();
    _listScrollController.dispose();
    super.dispose();
  }

  void _loadFiltersSync() {
    // Cargar filtros guardados de forma asíncrona
    SharedPreferences.getInstance().then((prefs) {
      final viewModeIndex = prefs.getInt('tickets_view_mode') ?? 0;
      final savedEstado = prefs.getString('tickets_filter_estado');

      if (mounted) {
        setState(() {
          _viewMode = TicketViewMode.values[viewModeIndex];
          _selectedEstado = savedEstado;
          _filtersLoaded = true;
        });
      }
    });
  }

  Future<void> _saveViewMode(TicketViewMode mode) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt('tickets_view_mode', mode.index);
  }

  Future<void> _saveFilterEstado(String? estado) async {
    final prefs = await SharedPreferences.getInstance();
    if (estado == null) {
      await prefs.remove('tickets_filter_estado');
    } else {
      await prefs.setString('tickets_filter_estado', estado);
    }
  }

  List<Ticket> _filterTickets(
    List<Ticket> source, {
    required String? userId,
    _TipoTicketFiltro? tipo,
  }) {
    final category = switch (tipo ?? _tipoTicketFiltro) {
      _TipoTicketFiltro.fallas => TicketListCategory.failures,
      _TipoTicketFiltro.solicitudes => TicketListCategory.requests,
    };
    final scope = switch (widget.mode) {
      TicketListMode.available => TicketListScope.available,
      TicketListMode.myTickets => TicketListScope.mine,
      TicketListMode.teamTickets => TicketListScope.team,
    };
    var tickets = source
        .where((ticket) => TicketListPredicates.matchesScope(
              ticket,
              scope: scope,
              userId: userId,
            ))
        .where((ticket) => TicketListPredicates.matchesCategory(ticket, category))
        .toList();
    // Solo aplicar filtros en las vistas asignadas (propias y del equipo).
    if (widget.mode == TicketListMode.available) {
      return tickets;
    }

    return tickets.where((ticket) {
      // Filtro por estado
      if (_selectedEstado != null && ticket.estado != _selectedEstado) {
        return false;
      }

      // Filtro por búsqueda
      if (_searchQuery.isNotEmpty) {
        final query = _searchQuery.toLowerCase();
        return ticket.titulo.toLowerCase().contains(query) ||
            (ticket.descripcion?.toLowerCase().contains(query) ?? false) ||
            (ticket.asignado?.nombre.toLowerCase().contains(query) ?? false) ||
            ticket.asignaciones.any(
              (a) => a.nombre.toLowerCase().contains(query),
            );
      }

      return true;
    }).toList();
  }

  // ignore: unused_element
  Future<void> _tomarTicket(BuildContext context, String ticketId) async {
    final ticketsProvider = Provider.of<TicketsProvider>(
      context,
      listen: false,
    );
    final palette = context.palette;
    final apiService = ApiService();

    // Mostrar confirmación primero
    final confirmar = await showDialog<bool>(
      context: context,
      barrierColor: Colors.black.withOpacity(0.6),
      builder: (context) => AlertDialog(
        backgroundColor: palette.card,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(color: palette.border, width: 1),
        ),
        title: Text(
          '¿Tomar este ticket?',
          style: GoogleFonts.inter(fontWeight: FontWeight.bold),
        ),
        content: Text(
          'Se te asignará este ticket y serás responsable de resolverlo.',
          style: GoogleFonts.inter(),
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
            child: FilledButton(
              onPressed: null,
              style: FilledButton.styleFrom(
                backgroundColor: palette.chart2,
                disabledBackgroundColor: palette.chart2,
                disabledForegroundColor: Colors.white,
              ),
              child: const Text('Tomar'),
            ),
          ),
        ],
      ),
    );

    if (confirmar != true) return;

    try {
      showDialog(
        context: context,
        barrierDismissible: false,
        builder: (context) => Center(
          child: SpinKitRing(color: palette.primary, size: 50.0, lineWidth: 3),
        ),
      );

      await ticketsProvider.asignarTicket(ticketId);

      if (!context.mounted) return;

      // Obtener el ticket actualizado desde la API
      final tickets = await apiService.getAssignedTickets();

      // Buscar el ticket
      Map<String, dynamic>? ticketData;
      try {
        ticketData = tickets.firstWhere((t) => t['id'].toString() == ticketId);
      } catch (e) {
        // No se encontró el ticket
        ticketData = null;
      }

      if (!context.mounted) return;

      // Cerrar loading siempre
      Navigator.of(context).pop();

      if (ticketData != null) {
        final ticket = Ticket.fromJson(ticketData);

        // Refrescar lista de tickets
        ticketsProvider.refreshTickets();

        // Navegar automáticamente a TicketDetailScreen
        if (context.mounted) {
          Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => TicketDetailScreen(ticket: ticket),
            ),
          );

          MessageHelper.showSuccess(context, 'Ticket asignado exitosamente');
        }
      } else {
        // Si no se encontró el ticket actualizado
        if (context.mounted) {
          MessageHelper.showError(
            context,
            'Error',
            'No se pudo obtener el ticket actualizado. Por favor, revisa "Mis Tickets".',
          );
        }
      }
    } catch (e) {
      if (context.mounted) {
        Navigator.of(context).pop(); // Cerrar loading
        MessageHelper.showErrorFromException(
          context,
          e,
          onRetry: () => _tomarTicket(context, ticketId),
        );
      }
    }
  }

  Color _getStatusColor(AppColorPalette palette, String estado) {
    return colorEstadoTicket(estado, palette);
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final textTheme = Theme.of(context).textTheme;

    // Mostrar loading hasta que los filtros se carguen (solo en mis tickets)
    if (widget.mode != TicketListMode.available && !_filtersLoaded) {
      return Center(
        child: SpinKitDoubleBounce(color: palette.primary, size: 50.0),
      );
    }

    return Consumer2<TicketsProvider, AuthProvider>(
      builder: (context, ticketsProvider, authProvider, child) {
        final currentUserId = authProvider.user?.id;
        if (ticketsProvider.realtimeSequence != _lastRealtimeSequence) {
          _lastRealtimeSequence = ticketsProvider.realtimeSequence;
          final added = ticketsProvider.realtimeAddedTickets;
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted) _handleRealtimeTickets(added, currentUserId);
          });
        }

        final allTickets = ticketsProvider.tickets;
        final tickets = _filterTickets(allTickets, userId: currentUserId);
        final isLoading = ticketsProvider.isLoading;
        final error = ticketsProvider.error;

        if (isLoading && !ticketsProvider.hasCache) {
          return Center(
            child: SpinKitDoubleBounce(color: palette.primary, size: 50.0),
          );
        }

        if (error != null && !ticketsProvider.hasCache) {
          return RefreshIndicator(
            onRefresh: () => ticketsProvider.refreshTickets(),
            color: palette.primary,
            backgroundColor: palette.background,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              children: [SizedBox(height: MediaQuery.sizeOf(context).height * 0.72, child: Center(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Container(
                  padding: const EdgeInsets.all(20),
                  decoration: BoxDecoration(
                    color: palette.destructive.withOpacity(0.1),
                    shape: BoxShape.circle,
                  ),
                  child: Icon(
                    Icons.error_outline,
                    color: palette.destructive,
                    size: 40,
                  ),
                ),
                const SizedBox(height: 16),
                Text(
                  'Error al cargar tickets',
                  style: textTheme.titleMedium?.copyWith(
                    color: palette.foreground,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                const SizedBox(height: 8),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 40),
                  child: Text(
                    error,
                    style: textTheme.bodyMedium?.copyWith(
                      color: palette.mutedForeground,
                    ),
                    textAlign: TextAlign.center,
                  ),
                ),
                const SizedBox(height: 24),
                AnimatedScaleButton(
                  onTap: () => ticketsProvider.refreshTickets(),
                  child: FilledButton.icon(
                    onPressed: null,
                    icon: const Icon(Icons.refresh),
                    label: const Text('Reintentar'),
                    style: FilledButton.styleFrom(
                      disabledBackgroundColor: palette.primary,
                      disabledForegroundColor: palette.primaryForeground,
                    ),
                  ),
                ),
              ],
            ),
              ))],
            ),
          );
        }

        return Column(
          children: [
            _buildTypeSelector(allTickets, currentUserId, palette),
            // Toolbar con filtros - solo mostrar en mis tickets y otros tickets, y solo cuando los filtros están cargados
            if (widget.mode != TicketListMode.available && _filtersLoaded)
              _buildToolbar(palette, allTickets, currentUserId),

            // Lista de tickets
            Expanded(
              child: tickets.isEmpty
                  ? RefreshIndicator(
                      onRefresh: () => ticketsProvider.refreshTickets(),
                      color: palette.primary,
                      backgroundColor: palette.background,
                      child: LayoutBuilder(
                        builder: (context, constraints) => ListView(
                          physics: const AlwaysScrollableScrollPhysics(),
                          children: [SizedBox(height: constraints.maxHeight, child: _buildEmptyState(palette, textTheme))],
                        ),
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: () => ticketsProvider.refreshTickets(),
                      color: palette.primary,
                      backgroundColor: palette.background,
                      child: Stack(
                        children: [
                          _viewMode == TicketViewMode.cards
                              ? _buildCardsView(tickets, palette, textTheme)
                              : _buildListView(tickets, palette, textTheme),
                          if (isLoading && ticketsProvider.hasCache)
                            Positioned(
                              top: 0,
                              left: 0,
                              right: 0,
                              child: LinearProgressIndicator(
                                backgroundColor: Colors.transparent,
                                valueColor: AlwaysStoppedAnimation(
                                  palette.primary,
                                ),
                                minHeight: 2,
                              ),
                            ),
                        ],
                      ),
                    ),
            ),
          ],
        );
      },
    );
  }

  Widget _buildTypeSelector(
    List<Ticket> tickets,
    String? userId,
    AppColorPalette palette,
  ) {
    final d1Style = widget.mode != TicketListMode.available;
    int abiertos(_TipoTicketFiltro tipo) => _filterTickets(
      tickets,
      userId: userId,
      tipo: tipo,
    ).where((ticket) => TicketListPredicates.isOpen(ticket)).length;
    final opciones = <AnimatedSegment<_TipoTicketFiltro>>[
      AnimatedSegment(
        value: _TipoTicketFiltro.fallas,
        label: 'Fallas',
        semanticsLabel: 'Fallas',
        count: abiertos(_TipoTicketFiltro.fallas),
        newCount: widget.novelties?.count(_noveltyTab, _isTeamScope ? 'team-fallas' : 'fallas') ?? 0,
      ),
      AnimatedSegment(
        value: _TipoTicketFiltro.solicitudes,
        label: 'Solicitudes',
        semanticsLabel: 'Solicitudes',
        count: abiertos(_TipoTicketFiltro.solicitudes),
        newCount: widget.novelties?.count(_noveltyTab, _isTeamScope ? 'team-solicitudes' : 'solicitudes') ?? 0,
      ),
    ];
    if (!opciones.any((option) => option.value == _tipoTicketFiltro)) {
      _tipoTicketFiltro = _TipoTicketFiltro.fallas;
    }
    return Padding(
      padding: EdgeInsets.fromLTRB(d1Style ? 16 : 12, d1Style ? 14 : 8, d1Style ? 16 : 12, 4),
      child: AnimatedSegmentedSwitch<_TipoTicketFiltro>(
        segments: opciones,
        selected: _tipoTicketFiltro,
        trackColor: d1Style ? palette.card : null,
        activeColor: d1Style ? palette.foreground : null,
        activeTextColor: d1Style ? palette.background : null,
        inactiveTextColor: d1Style ? palette.mutedForeground : null,
        countColor: d1Style ? palette.mutedForeground : null,
        countBackgroundColor: d1Style ? palette.secondary : null,
        onChanged: (selection) {
          widget.novelties?.clear(_noveltyTab, _isTeamScope ? 'team-${_segmentKey(selection)}' : _segmentKey(selection));
          setState(() {
            _tipoTicketFiltro = selection;
            _closedExpanded = false;
          });
        },
      ),
    );
  }

  Widget _buildToolbar(AppColorPalette palette, List<Ticket> tickets, String? userId) {
    final activeFilterCount = (_selectedEstado == null ? 0 : 1) + (_isTeamScope ? 1 : 0);
    final statusLabels = <String, String>{
      'PENDIENTE': 'Pendiente',
      'EN_REVISION': 'En revisión',
      'RESUELTO': 'Resuelto',
      'REPARADO': 'Reparado',
      'CERRADO': 'Cerrado',
      'CANCELADO': 'Cancelado',
    };
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
      decoration: BoxDecoration(
        color: palette.background,
      ),
      child: Column(
        children: [
          Row(
            children: [
              Expanded(
                child: SizedBox(
                  height: 48,
                  child: TextField(
                    controller: _searchController,
                    style: TextStyle(color: palette.foreground),
                    decoration: InputDecoration(
                      hintText: 'Buscar tickets...',
                      hintStyle: TextStyle(color: palette.mutedForeground),
                      prefixIcon: Icon(Icons.search, color: palette.mutedForeground),
                      suffixIcon: _searchQuery.isNotEmpty
                          ? IconButton(
                              tooltip: 'Limpiar búsqueda',
                              icon: Icon(Icons.clear, color: palette.mutedForeground),
                              onPressed: () {
                                setState(() {
                                  _searchController.clear();
                                  _searchQuery = '';
                                });
                              },
                            )
                          : null,
                      filled: true,
                      fillColor: palette.secondary,
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
                      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                    ),
                    onChanged: (value) => setState(() => _searchQuery = value),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              SizedBox(
                width: 48,
                height: 48,
                child: Semantics(
                  button: true,
                  label: activeFilterCount > 0 ? 'Filtros, $activeFilterCount activos' : 'Filtros',
                  child: OutlinedButton(
                    key: const ValueKey('tickets-filter-button'),
                    onPressed: () => _openFiltersSheet(palette, tickets, userId),
                    style: OutlinedButton.styleFrom(
                      padding: EdgeInsets.zero,
                      backgroundColor: palette.secondary,
                      foregroundColor: palette.foreground,
                      side: BorderSide(color: palette.border),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    child: Stack(
                      clipBehavior: Clip.none,
                      children: [
                        const Icon(Icons.tune, size: 21),
                        if (activeFilterCount > 0)
                          Positioned(
                            right: -8,
                            top: -8,
                            child: Container(
                              constraints: const BoxConstraints(minWidth: 17, minHeight: 17),
                              padding: const EdgeInsets.symmetric(horizontal: 4),
                              decoration: BoxDecoration(color: palette.primary, shape: BoxShape.circle),
                              alignment: Alignment.center,
                              child: Text('$activeFilterCount', style: TextStyle(color: palette.primaryForeground, fontSize: 10, fontWeight: FontWeight.w700)),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ),
          if (_selectedEstado != null || _isTeamScope) ...[
            const SizedBox(height: 8),
            Align(
              alignment: Alignment.centerLeft,
              child: Wrap(
                spacing: 6,
                runSpacing: 4,
                children: [
                  if (_selectedEstado != null)
                    _activeFilterChip(statusLabels[_selectedEstado] ?? humanizarEstado(_selectedEstado), palette, () {
                      setState(() => _selectedEstado = null);
                      _saveFilterEstado(null);
                    }),
                  if (_isTeamScope)
                    _activeFilterChip('Del equipo', palette, () => widget.onModeChanged?.call(TicketListMode.myTickets)),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _activeFilterChip(String label, AppColorPalette palette, VoidCallback onRemove) => InputChip(
    label: Text(label),
    deleteIcon: const Icon(Icons.close, size: 15),
    onDeleted: onRemove,
    visualDensity: VisualDensity.compact,
    labelStyle: TextStyle(color: palette.foreground, fontSize: 12),
    backgroundColor: palette.secondary,
    side: BorderSide(color: palette.border),
  );

  Future<void> _openFiltersSheet(AppColorPalette palette, List<Ticket> tickets, String? userId) async {
    var draftEstado = _selectedEstado;
    var draftView = _viewMode;
    var draftTeam = _isTeamScope;
    final result = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      backgroundColor: palette.background,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (sheetContext) => StatefulBuilder(
        builder: (context, updateSheet) {
          Widget choice(String key, String label) {
            final selected = draftEstado == key;
            return _buildFilterChip(
              label: label,
              isSelected: selected,
              onTap: () => updateSheet(() => draftEstado = key == 'TODOS' ? null : key),
              palette: palette,
              statusColor: key == 'TODOS' ? null : colorEstadoTicket(key, palette),
            );
          }

          final mineCount = TicketListPredicates.countOpen(tickets, scope: TicketListScope.mine, userId: userId);
          final teamCount = TicketListPredicates.countOpen(tickets, scope: TicketListScope.team, userId: userId);
          return SafeArea(
            child: SingleChildScrollView(
              padding: EdgeInsets.fromLTRB(20, 8, 20, 20 + MediaQuery.viewInsetsOf(context).bottom),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text('Filtros', style: Theme.of(context).textTheme.titleLarge?.copyWith(color: palette.foreground, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 20),
                  Text('Estado', style: Theme.of(context).textTheme.titleSmall?.copyWith(color: palette.mutedForeground, fontWeight: FontWeight.w600)),
                  const SizedBox(height: 10),
                  Wrap(spacing: 8, runSpacing: 8, children: [
                    choice('TODOS', 'Todos'),
                    choice('PENDIENTE', 'Pendiente'),
                    choice('EN_REVISION', 'En revisión'),
                    choice('RESUELTO', 'Resuelto'),
                    choice('REPARADO', 'Reparado'),
                    choice('CERRADO', 'Cerrado'),
                    choice('CANCELADO', 'Cancelado'),
                  ]),
                  const SizedBox(height: 20),
                  Text('Vista', style: Theme.of(context).textTheme.titleSmall?.copyWith(color: palette.mutedForeground, fontWeight: FontWeight.w600)),
                  const SizedBox(height: 10),
                  Wrap(spacing: 8, children: [
                    _buildFilterChip(label: 'Tarjetas', isSelected: draftView == TicketViewMode.cards, onTap: () => updateSheet(() => draftView = TicketViewMode.cards), palette: palette),
                    _buildFilterChip(label: 'Lista', isSelected: draftView == TicketViewMode.list, onTap: () => updateSheet(() => draftView = TicketViewMode.list), palette: palette),
                  ]),
                  const SizedBox(height: 20),
                  Text('Alcance', style: Theme.of(context).textTheme.titleSmall?.copyWith(color: palette.mutedForeground, fontWeight: FontWeight.w600)),
                  const SizedBox(height: 10),
                  Wrap(spacing: 8, runSpacing: 8, children: [
                    _buildFilterChip(label: 'Míos · $mineCount', isSelected: !draftTeam, onTap: () => updateSheet(() => draftTeam = false), palette: palette),
                    _buildFilterChip(label: 'Del equipo · $teamCount', isSelected: draftTeam, onTap: () => updateSheet(() => draftTeam = true), palette: palette),
                  ]),
                  const SizedBox(height: 24),
                  Row(children: [
                    Expanded(child: OutlinedButton(onPressed: () => Navigator.pop(sheetContext, false), child: const Text('Limpiar'))),
                    const SizedBox(width: 12),
                    Expanded(child: FilledButton(onPressed: () => Navigator.pop(sheetContext, true), child: const Text('Aplicar'))),
                  ]),
                ],
              ),
            ),
          );
        },
      ),
    );
    if (!mounted || result == null) return;
    if (result == false) {
      setState(() {
        _selectedEstado = null;
      });
      await _saveFilterEstado(null);
      widget.onModeChanged?.call(TicketListMode.myTickets);
      return;
    }
    setState(() {
      _selectedEstado = draftEstado;
      _viewMode = draftView;
    });
    await _saveFilterEstado(draftEstado);
    await _saveViewMode(draftView);
    widget.onModeChanged?.call(draftTeam ? TicketListMode.teamTickets : TicketListMode.myTickets);
  }

  Widget _buildFilterChip({
    required String label,
    required bool isSelected,
    required VoidCallback onTap,
    required AppColorPalette palette,
    Color? statusColor,
  }) {
    // Si no hay statusColor (botón "Todos"), usar los colores del tema
    final bool isDefaultChip = statusColor == null;

    Color bgColor;
    Color borderColor;
    Color textColor;

    if (isDefaultChip) {
      // Botón "Todos" - usar colores del tema
      bgColor = isSelected ? palette.primary : palette.secondary;
      borderColor = isSelected ? palette.primary : palette.border;
      textColor = isSelected ? palette.primaryForeground : palette.foreground;
    } else if (label == 'Cerrado') {
      bgColor = fondoEstadoTicket('CERRADO', palette);
      borderColor = colorEstadoTicket('CERRADO', palette).withValues(alpha: isSelected ? 0.55 : 0.3);
      textColor = colorEstadoTicket('CERRADO', palette);
    } else {
      // Botones de estado - usar colores específicos
      bgColor = isSelected ? statusColor : statusColor.withOpacity(0.15);
      borderColor = isSelected ? statusColor : statusColor.withOpacity(0.4);
      textColor = isSelected ? Colors.white : statusColor;
    }

    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(20),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        decoration: BoxDecoration(
          color: bgColor,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: borderColor, width: isSelected ? 1.5 : 1),
        ),
        child: Text(
          label,
          style: GoogleFonts.inter(
            color: textColor,
            fontSize: 12,
            fontWeight: isSelected ? FontWeight.w600 : FontWeight.w500,
          ),
        ),
      ),
    );
  }

  Widget _buildEmptyState(AppColorPalette palette, TextTheme textTheme) {
    final hasActiveFilters = _selectedEstado != null || _searchQuery.isNotEmpty;
    final emptyLabel = switch (_tipoTicketFiltro) {
      _TipoTicketFiltro.fallas => _isTeamScope ? 'No hay fallas del equipo' : 'No hay fallas abiertas',
      _TipoTicketFiltro.solicitudes => _isTeamScope ? 'No hay solicitudes del equipo' : 'No hay solicitudes abiertas',
      };
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 72,
              height: 72,
              decoration: BoxDecoration(
                color: palette.secondary,
                shape: BoxShape.circle,
              ),
              child: Icon(
                hasActiveFilters ? Icons.filter_alt_off : Icons.inbox_outlined,
                size: 38,
                color: palette.mutedForeground,
              ),
            ),
            const SizedBox(height: 16),
            Text(
              hasActiveFilters ? 'Ningún ticket coincide con los filtros' : emptyLabel,
              textAlign: TextAlign.center,
              style: textTheme.titleMedium?.copyWith(
                color: palette.foreground,
                fontSize: 19,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              hasActiveFilters
                  ? 'Prueba con otros filtros o limpia la búsqueda.'
                  : 'Cuando llegue un ticket aparecerá aquí.',
              textAlign: TextAlign.center,
              style: textTheme.bodyMedium?.copyWith(color: palette.mutedForeground),
            ),
            if (hasActiveFilters)
              TextButton(
                onPressed: () {
                  setState(() {
                    _selectedEstado = null;
                    _searchController.clear();
                    _searchQuery = '';
                  });
                  _saveFilterEstado(null);
                },
                child: const Text('Limpiar filtros'),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildCardsView(
    List<Ticket> tickets,
    AppColorPalette palette,
    TextTheme textTheme,
  ) {
    final groups = particionarTickets(tickets, (t) => t.estado);
    final closed = groups.cerrados;
    final open = groups.abiertos;
    final showClosedGroup = _selectedEstado == null && _searchQuery.isEmpty;
    final showOpenEmpty = showClosedGroup && open.isEmpty;
    final d1Style = widget.mode != TicketListMode.available;
    return StaggeredListView(
      controller: _listScrollController,
      padding: EdgeInsets.fromLTRB(d1Style ? 16 : 12, 0, d1Style ? 16 : 12, d1Style ? 124 : 100),
      physics: const AlwaysScrollableScrollPhysics(),
      itemCount: showClosedGroup
          ? open.length + (showOpenEmpty ? 1 : 0) + (closed.isEmpty ? 0 : 1)
          : tickets.length,
      staggerDelay: const Duration(milliseconds: 30),
      itemBuilder: (context, index) {
        if (showClosedGroup) {
          if (index < open.length) {
            return Padding(
              padding: EdgeInsets.only(bottom: d1Style ? 10 : 8),
              child: _highlightTicket(open[index], _buildTicketCard(context, open[index], palette, textTheme), palette),
            );
          }
          if (showOpenEmpty && index == open.length) {
            return _buildOpenEmptyState(palette, textTheme, closed.isNotEmpty);
          }
          return _closedSection(context, closed, palette, textTheme, compact: false);
        }
        final ticket = tickets[index];
        return Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: _highlightTicket(ticket, _buildTicketCard(context, ticket, palette, textTheme), palette),
        );
      },
    );
  }

  Widget _buildListView(
    List<Ticket> tickets,
    AppColorPalette palette,
    TextTheme textTheme,
  ) {
    final groups = particionarTickets(tickets, (t) => t.estado);
    final closed = groups.cerrados;
    final open = groups.abiertos;
    final showClosedGroup = _selectedEstado == null && _searchQuery.isEmpty;
    final showOpenEmpty = showClosedGroup && open.isEmpty;
    final d1Style = widget.mode != TicketListMode.available;
    return StaggeredListView(
      controller: _listScrollController,
      padding: EdgeInsets.fromLTRB(d1Style ? 16 : 12, 0, d1Style ? 16 : 12, d1Style ? 124 : 100),
      physics: const AlwaysScrollableScrollPhysics(),
      itemCount: showClosedGroup
          ? open.length + (showOpenEmpty ? 1 : 0) + (closed.isEmpty ? 0 : 1)
          : tickets.length,
      staggerDelay: const Duration(milliseconds: 30),
      itemBuilder: (context, index) {
        if (showClosedGroup) {
          if (index < open.length) {
            return Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: _highlightTicket(open[index], _buildTicketListItem(context, open[index], palette, textTheme), palette),
            );
          }
          if (showOpenEmpty && index == open.length) {
            return _buildOpenEmptyState(palette, textTheme, closed.isNotEmpty);
          }
          return _closedSection(context, closed, palette, textTheme, compact: true);
        }
        final ticket = tickets[index];
        return Padding(
          padding: const EdgeInsets.only(bottom: 4),
          child: _highlightTicket(ticket, _buildTicketListItem(context, ticket, palette, textTheme), palette),
        );
      },
    );
  }

  bool _closedExpanded = false;

  Widget _buildOpenEmptyState(
    AppColorPalette palette,
    TextTheme textTheme,
    bool hasClosed,
  ) => SizedBox(
    height: hasClosed ? 132 : 360,
    child: Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 64,
              height: 64,
              decoration: BoxDecoration(color: palette.secondary, shape: BoxShape.circle),
              child: Icon(Icons.inbox_outlined, size: 34, color: palette.mutedForeground),
            ),
            const SizedBox(height: 12),
            Text(
              switch (_tipoTicketFiltro) {
                _TipoTicketFiltro.fallas => _isTeamScope ? 'No hay fallas del equipo' : 'No hay fallas abiertas',
                _TipoTicketFiltro.solicitudes => _isTeamScope ? 'No hay solicitudes del equipo' : 'No hay solicitudes abiertas',
                          },
              textAlign: TextAlign.center,
              style: textTheme.titleMedium?.copyWith(color: palette.foreground, fontSize: 19, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 5),
            Text(
              hasClosed ? (_isTeamScope ? 'Los tickets del equipo aparecerán aquí.' : 'Cuando llegue un ticket aparecerá aquí.') : 'Cuando llegue un ticket aparecerá aquí.',
              textAlign: TextAlign.center,
              style: textTheme.bodyMedium?.copyWith(color: palette.mutedForeground),
            ),
          ],
        ),
      ),
    ),
  );

  String _segmentKey(_TipoTicketFiltro tipo) => switch (tipo) {
    _TipoTicketFiltro.fallas => 'fallas',
    _TipoTicketFiltro.solicitudes => 'solicitudes',
  };

  int get _noveltyTab => widget.mode == TicketListMode.available ? 0 : 1;
  bool get _isTeamScope => widget.mode == TicketListMode.teamTickets;

  _TipoTicketFiltro? _ticketSegment(Ticket ticket) => switch (ticket.tipo) {
    'SOLICITUD' => _TipoTicketFiltro.solicitudes,
    _ => _TipoTicketFiltro.fallas,
  };

  void _handleRealtimeTickets(List<Ticket> added, String? userId) {
    final candidates = added.where((ticket) {
      if (ticket.mantencionProgramada || estadosTicketTerminales.contains(ticket.estado)) return false;
      return switch (widget.mode) {
        TicketListMode.available => ticket.estado == 'PENDIENTE' && ticket.asignado == null,
        TicketListMode.myTickets => ticket.asignado?.id == userId,
        TicketListMode.teamTickets => ticket.asignado != null && ticket.asignado!.id != userId,
      };
    }).toList();
    if (candidates.isEmpty) return;

    final segments = candidates.map(_ticketSegment).whereType<_TipoTicketFiltro>().toSet();
    final safeToSwitch = _searchQuery.isEmpty &&
        _selectedEstado == null &&
        (!_listScrollController.hasClients ||
            _listScrollController.offset <= MediaQuery.sizeOf(context).height);
    setState(() {
      for (final ticket in candidates) {
        _highlightedIds[ticket.id] = 1;
      }
    });
    if (segments.length == 1 && safeToSwitch && segments.single != _tipoTicketFiltro) {
      setState(() {
        _tipoTicketFiltro = segments.single;
        _closedExpanded = false;
      });
      if (_isTeamScope) {
        widget.novelties?.clear(_noveltyTab, 'team-${_segmentKey(segments.single)}');
      } else {
        widget.novelties?.clear(_noveltyTab, _segmentKey(segments.single));
      }
    }
    Future<void>.delayed(const Duration(milliseconds: 900), () {
      if (!mounted) return;
      setState(() {
        for (final ticket in candidates) {
          _highlightedIds[ticket.id] = 0;
        }
      });
      Future<void>.delayed(const Duration(milliseconds: 300), () {
        if (mounted) {
          setState(() {
            for (final ticket in candidates) {
              _highlightedIds.remove(ticket.id);
            }
          });
        }
      });
    });
  }

  Widget _highlightTicket(Ticket ticket, Widget child, AppColorPalette palette) {
    if (!_highlightedIds.containsKey(ticket.id)) return child;
    return AnimatedContainer(
      duration: const Duration(milliseconds: 300),
      curve: Curves.easeOut,
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.primary.withValues(alpha: 0.10 * (_highlightedIds[ticket.id] ?? 0)),
        borderRadius: BorderRadius.circular(16),
      ),
      child: child,
    );
  }

  Widget _closedSection(
    BuildContext context,
    List<Ticket> closed,
    AppColorPalette palette,
    TextTheme textTheme, {
    required bool compact,
  }) {
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    final duration = Duration(milliseconds: reduceMotion ? 0 : 180);
    return Column(
      children: [
        Semantics(
          button: true,
          expanded: _closedExpanded,
          label: 'Cerrados · ${closed.length}',
          child: Material(
            color: Colors.transparent,
            child: InkWell(
              onTap: () => setState(() => _closedExpanded = !_closedExpanded),
              child: Container(
                height: 48,
                padding: const EdgeInsets.symmetric(horizontal: 8),
                decoration: BoxDecoration(
                  border: Border(top: BorderSide(color: palette.border, width: 1)),
                ),
                child: Row(
                  children: [
                    Text(
                      'Cerrados · ${closed.length}',
                      style: textTheme.bodyMedium?.copyWith(color: palette.mutedForeground),
                    ),
                    const Spacer(),
                    AnimatedRotation(
                      turns: _closedExpanded ? 0.25 : 0,
                      duration: duration,
                      child: Icon(Icons.chevron_right, color: palette.mutedForeground),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        AnimatedSize(
          duration: duration,
          curve: Curves.easeInOut,
          alignment: Alignment.topCenter,
          child: _closedExpanded
              ? Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: closed.map((ticket) => Padding(
                    padding: EdgeInsets.only(bottom: compact ? 4 : 8),
                    child: compact
                        ? _buildTicketListItem(context, ticket, palette, textTheme)
                        : _buildTicketCard(context, ticket, palette, textTheme),
                  )).toList(),
                )
              : const SizedBox(width: double.infinity),
        ),
      ],
    );
  }

  Widget _buildTicketCard(
    BuildContext context,
    Ticket ticket,
    AppColorPalette palette,
    TextTheme textTheme,
  ) {
    if (widget.mode != TicketListMode.available) {
      return _buildD1TicketCard(context, ticket, palette, textTheme);
    }
    return Hero(
      tag: 'ticket-${ticket.id}',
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
        type: MaterialType.transparency,
        child: Card(
          color: _highlightedIds.containsKey(ticket.id)
              ? Color.lerp(palette.card, Theme.of(context).colorScheme.primary, 0.10 * (_highlightedIds[ticket.id] ?? 0))
              : palette.card,
          child: InkWell(
            borderRadius: BorderRadius.circular(16),
            onTap: () {
              Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => TicketDetailScreen(ticket: ticket),
                ),
              );
            },
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        ticket.titulo,
                        style: textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.bold,
                          color: palette.foreground,
                          height: 1.2,
                        ),
                      ),
                      if (ticket.tipo == 'SOLICITUD' ||
                          ticket.tipo == 'FALLA' ||
                          ticket.tipo == 'MANTENCION') ...[
                        const SizedBox(height: 6),
                        TipoReporteBadge(tipo: ticket.tipo),
                      ],
                      const SizedBox(height: 6),
                      Row(
                        children: [
                          Icon(
                            Icons.access_time,
                            size: 14,
                            color: palette.mutedForeground,
                          ),
                          const SizedBox(width: 4),
                          Text(
                            '${ticket.fechaCreacion.day}/${ticket.fechaCreacion.month} • ${ticket.fechaCreacion.hour}:${ticket.fechaCreacion.minute.toString().padLeft(2, '0')}',
                            style: textTheme.bodySmall?.copyWith(
                              color: palette.mutedForeground,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),

                  if (ticket.descripcion?.isNotEmpty == true) ...[
                    const SizedBox(height: 12),
                    Text(
                      ticket.descripcion ?? '',
                      style: textTheme.bodyMedium?.copyWith(
                        color: palette.mutedForeground,
                        height: 1.5,
                      ),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],

                  const SizedBox(height: 16),
                  Divider(color: palette.border.withOpacity(0.5)),
                  const SizedBox(height: 12),

                  Row(
                    children: [
                      Flexible(
                        child: _buildStatusBadge(
                          ticket.estado,
                          ticket.getEstadoDisplay(),
                          palette,
                        ),
                      ),
                      const SizedBox(width: 8),

                      if (ticket.estado == 'PENDIENTE' &&
                          ticket.asignado == null &&
                          widget.mode == TicketListMode.available)
                        AnimatedScaleButton(
                          onTap: () {
                            Navigator.of(context).push(
                              MaterialPageRoute(
                                builder: (_) =>
                                    TicketDetailScreen(ticket: ticket),
                              ),
                            );
                          },
                          child: FilledButton.icon(
                            onPressed: null,
                            icon: const Icon(Icons.visibility, size: 16),
                            label: const Text('Ver ticket'),
                            style: FilledButton.styleFrom(
                              backgroundColor: Colors.green.shade400,
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 16,
                                vertical: 8,
                              ),
                              minimumSize: const Size(0, 36),
                              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                              disabledBackgroundColor: Colors.green.shade400,
                              disabledForegroundColor: Colors.white,
                            ),
                          ),
                        )
                      else if (ticket.asignado?.nombre.isNotEmpty == true)
                        Flexible(
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.end,
                            children: [
                            Container(
                              width: 24,
                              height: 24,
                              decoration: BoxDecoration(
                                color: palette.secondary,
                                shape: BoxShape.circle,
                                border: Border.all(color: palette.border),
                              ),
                              child: Center(
                                child: Text(
                                  (ticket.asignado?.nombre.isNotEmpty == true)
                                      ? ticket.asignado!.nombre
                                            .substring(0, 1)
                                            .toUpperCase()
                                      : '?',
                                  style: TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.bold,
                                    color: palette.foreground,
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Flexible(
                              child: Text(
                                widget.mode == TicketListMode.teamTickets
                                    ? 'Tomó ${ticket.asignado?.nombre ?? ''}'
                                    : ticket.asignado?.nombre ?? '',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                textAlign: TextAlign.end,
                                style: textTheme.bodySmall?.copyWith(
                                  color: palette.mutedForeground,
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildD1TicketCard(
    BuildContext context,
    Ticket ticket,
    AppColorPalette palette,
    TextTheme textTheme,
  ) {
    final statusColor = colorEstadoTicket(ticket.estado, palette);
    final meta = <String>[
      if (ticket.itemsEquipo.isNotEmpty)
        '${ticket.itemsEquipo.length} equipo${ticket.itemsEquipo.length == 1 ? '' : 's'}',
      'prioridad ${ticket.getPrioridadDisplay().toLowerCase()}',
      '${ticket.fechaCreacion.day}/${ticket.fechaCreacion.month} · ${ticket.fechaCreacion.hour}:${ticket.fechaCreacion.minute.toString().padLeft(2, '0')}',
    ].join(' · ');
    return Hero(
      tag: 'ticket-${ticket.id}',
      flightShuttleBuilder: (
        flightContext,
        animation,
        flightDirection,
        fromHeroContext,
        toHeroContext,
      ) => Material(
        type: MaterialType.transparency,
        child: SingleChildScrollView(
          physics: const NeverScrollableScrollPhysics(),
          child: toHeroContext.widget,
        ),
      ),
      child: Card(
        color: _highlightedIds.containsKey(ticket.id)
            ? Color.lerp(palette.card, palette.secondary, 0.8 * (_highlightedIds[ticket.id] ?? 0))
            : palette.card,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(24),
          side: BorderSide(color: palette.border),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(24),
          onTap: () => Navigator.of(context).push(
            MaterialPageRoute(builder: (_) => TicketDetailScreen(ticket: ticket)),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  ticket.titulo,
                  style: textTheme.titleMedium?.copyWith(
                    color: estadosTicketTerminales.contains(ticket.estado)
                        ? palette.mutedForeground
                        : palette.foreground,
                    fontSize: 18,
                    fontWeight: FontWeight.w600,
                    letterSpacing: -0.2,
                  ),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                ),
                const SizedBox(height: 4),
                Text(
                  meta,
                  style: textTheme.bodySmall?.copyWith(
                    color: palette.mutedForeground,
                    fontSize: 13.5,
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                if (widget.mode == TicketListMode.teamTickets && ticket.asignado != null) ...[
                  const SizedBox(height: 5),
                  Text(
                    'Tomó ${ticket.asignado!.nombre}',
                    style: textTheme.bodySmall?.copyWith(color: palette.mutedForeground),
                  ),
                ],
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: fondoEstadoTicket(ticket.estado, palette, opacidad: 0.22),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    ticket.getEstadoDisplay(),
                    style: TextStyle(color: statusColor, fontSize: 12.5, fontWeight: FontWeight.w600),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildTicketListItem(
    BuildContext context,
    Ticket ticket,
    AppColorPalette palette,
    TextTheme textTheme,
  ) {
    final statusColor = _getStatusColor(palette, ticket.estado);

    return Hero(
      tag: 'ticket-${ticket.id}',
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
        child: InkWell(
          onTap: () {
            Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => TicketDetailScreen(ticket: ticket),
              ),
            );
          },
          child: Container(
            padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 4),
            decoration: BoxDecoration(
              border: Border(left: BorderSide(color: statusColor, width: 4)),
            ),
            child: Padding(
              padding: const EdgeInsets.only(left: 12),
              child: Row(
                children: [
                  // Contenido
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                ticket.titulo,
                                style: textTheme.bodyLarge?.copyWith(
                                  fontWeight: FontWeight.w600,
                                  color: palette.foreground,
                                ),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            if (ticket.tipo == 'SOLICITUD' ||
                                ticket.tipo == 'FALLA' ||
                                ticket.tipo == 'MANTENCION') ...[
                              const SizedBox(width: 8),
                              TipoReporteBadge(tipo: ticket.tipo),
                            ],
                            const SizedBox(width: 8),
                            // Badge de estado
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 4,
                              ),
                              decoration: BoxDecoration(
                                color: fondoEstadoTicket(ticket.estado, palette),
                                borderRadius: BorderRadius.circular(6),
                              ),
                              child: Text(
                                ticket.getEstadoDisplay(),
                                style: TextStyle(
                                  color: statusColor,
                                  fontSize: 10,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 6),
                        Row(
                          children: [
                            Icon(
                              Icons.access_time,
                              size: 12,
                              color: palette.mutedForeground,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              '${ticket.fechaCreacion.day}/${ticket.fechaCreacion.month} • ${ticket.fechaCreacion.hour}:${ticket.fechaCreacion.minute.toString().padLeft(2, '0')}',
                              style: textTheme.bodySmall?.copyWith(
                                color: palette.mutedForeground,
                              ),
                            ),
                            if (ticket.asignado?.nombre.isNotEmpty == true) ...[
                              const SizedBox(width: 12),
                              Icon(
                                Icons.person,
                                size: 12,
                                color: palette.mutedForeground,
                              ),
                              const SizedBox(width: 4),
                              Expanded(
                                child: Text(
                                  widget.mode == TicketListMode.teamTickets
                                      ? 'Tomó ${ticket.asignado?.nombre ?? ''}'
                                      : ticket.asignado?.nombre ?? '',
                                  style: textTheme.bodySmall?.copyWith(
                                    color: palette.mutedForeground,
                                  ),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                            ],
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  Icon(
                    Icons.chevron_right,
                    color: palette.mutedForeground,
                    size: 20,
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildStatusBadge(
    String status,
    String label,
    AppColorPalette palette,
  ) {
    Color color = _getStatusColor(palette, status);

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: fondoEstadoTicket(status, palette),
        borderRadius: BorderRadius.circular(6),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 6,
            height: 6,
            decoration: BoxDecoration(
              color: color,
              shape: BoxShape.circle,
            ),
          ),
          const SizedBox(width: 6),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: color,
                fontSize: 11,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
