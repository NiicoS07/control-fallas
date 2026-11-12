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

enum TicketViewMode { cards, list }

enum _TipoTicketFiltro { fallas, solicitudes, mantenciones }

enum TicketListMode {
  available, // Tickets disponibles (sin asignar)
  myTickets, // Mis tickets asignados
  othersTickets, // Tickets de otros (solo lectura)
}

class TicketsListTab extends StatefulWidget {
  final TicketListMode mode;

  const TicketsListTab({Key? key, required this.mode}) : super(key: key);

  // Constructor helper para mantener compatibilidad
  const TicketsListTab.available({Key? key})
    : mode = TicketListMode.available,
      super(key: key);
  const TicketsListTab.myTickets({Key? key})
    : mode = TicketListMode.myTickets,
      super(key: key);
  const TicketsListTab.others({Key? key})
    : mode = TicketListMode.othersTickets,
      super(key: key);

  @override
  State<TicketsListTab> createState() => TicketsListTabState();
}

class TicketsListTabState extends State<TicketsListTab> {
  TicketViewMode _viewMode = TicketViewMode.cards;
  String? _selectedEstado;
  bool _mostrarProgramadas = false;
  _TipoTicketFiltro _tipoTicketFiltro = _TipoTicketFiltro.fallas;
  final TextEditingController _searchController = TextEditingController();
  String _searchQuery = '';
  late bool _filtersLoaded;

  bool get mostrarProgramadas => _mostrarProgramadas;

  void alternarMantencionesProgramadas() {
    setState(() {
      _mostrarProgramadas = !_mostrarProgramadas;
      _closedExpanded = false;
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

  List<Ticket> _filterTickets(List<Ticket> tickets) {
    if (_mostrarProgramadas) {
      tickets = tickets.where((t) => t.mantencionProgramada).toList();
    } else {
      tickets = tickets.where((ticket) {
        switch (_tipoTicketFiltro) {
          case _TipoTicketFiltro.fallas:
            return ticket.tipo != 'SOLICITUD' &&
                ticket.tipo != 'MANTENCION' &&
                !ticket.mantencionProgramada;
          case _TipoTicketFiltro.solicitudes:
            return ticket.tipo == 'SOLICITUD' && !ticket.mantencionProgramada;
          case _TipoTicketFiltro.mantenciones:
            return ticket.tipo == 'MANTENCION';
        }
      }).toList();
    }
    // Solo aplicar filtros en "Mis Tickets" y "Otros Tickets"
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
    if (widget.mode == TicketListMode.myTickets && !_filtersLoaded) {
      return Center(
        child: SpinKitDoubleBounce(color: palette.primary, size: 50.0),
      );
    }

    return Consumer2<TicketsProvider, AuthProvider>(
      builder: (context, ticketsProvider, authProvider, child) {
        // Obtener tickets según el modo
        List<Ticket> allTickets;
        final currentUserId = authProvider.user?.id;

        switch (widget.mode) {
          case TicketListMode.available:
            // Tickets disponibles (sin asignar)
            allTickets = ticketsProvider.availableTickets;
            break;
          case TicketListMode.myTickets:
            // Mis tickets asignados
            allTickets = ticketsProvider.tickets
                .where(
                  (t) => t.mantencionProgramada
                      ? t.participa(currentUserId)
                      : t.asignado?.id == currentUserId,
                )
                .toList();
            break;
          case TicketListMode.othersTickets:
            // Tickets de otros usuarios (no míos)
            allTickets = ticketsProvider.tickets
                .where(
                  (t) => t.mantencionProgramada
                      ? t.asignaciones.isNotEmpty && !t.participa(currentUserId)
                      : t.asignado != null && t.asignado!.id != currentUserId,
                )
                .toList();
            break;
        }

        final tickets = _filterTickets(allTickets);
        final isLoading = ticketsProvider.isLoading;
        final error = ticketsProvider.error;

        if (isLoading && !ticketsProvider.hasCache) {
          return Center(
            child: SpinKitDoubleBounce(color: palette.primary, size: 50.0),
          );
        }

        if (error != null && !ticketsProvider.hasCache) {
          return Center(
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
          );
        }

        return Column(
          children: [
            if (!_mostrarProgramadas) _buildTypeSelector(allTickets, palette),
            // Toolbar con filtros - solo mostrar en mis tickets y otros tickets, y solo cuando los filtros están cargados
            if (widget.mode != TicketListMode.available && _filtersLoaded)
              _buildToolbar(palette),

            // Lista de tickets
            Expanded(
              child: tickets.isEmpty
                  ? _buildEmptyState(palette, textTheme)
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

  Widget _buildTypeSelector(List<Ticket> tickets, AppColorPalette palette) {
    final disponibles = tickets.any((ticket) => ticket.tipo == 'MANTENCION');
    int abiertos(_TipoTicketFiltro tipo) => tickets.where((ticket) {
      final coincide = switch (tipo) {
        _TipoTicketFiltro.fallas =>
          ticket.tipo != 'SOLICITUD' &&
          ticket.tipo != 'MANTENCION' &&
          !ticket.mantencionProgramada,
        _TipoTicketFiltro.solicitudes => ticket.tipo == 'SOLICITUD' && !ticket.mantencionProgramada,
        _TipoTicketFiltro.mantenciones => ticket.tipo == 'MANTENCION',
      };
      return coincide && !estadosTicketTerminales.contains(ticket.estado);
    }).length;
    final opciones = <ButtonSegment<_TipoTicketFiltro>>[
      ButtonSegment(
        value: _TipoTicketFiltro.fallas,
        label: Text('Fallas (${abiertos(_TipoTicketFiltro.fallas)})'),
      ),
      ButtonSegment(
        value: _TipoTicketFiltro.solicitudes,
        label: Semantics(
          label: 'Solicitudes, ${abiertos(_TipoTicketFiltro.solicitudes)} abiertas',
          child: Text('Solic. (${abiertos(_TipoTicketFiltro.solicitudes)})'),
        ),
      ),
      if (disponibles)
        ButtonSegment(
          value: _TipoTicketFiltro.mantenciones,
          label: Text(
            'Mant. (${abiertos(_TipoTicketFiltro.mantenciones)})',
          ),
        ),
    ];
    if (!opciones.any((option) => option.value == _tipoTicketFiltro)) {
      _tipoTicketFiltro = _TipoTicketFiltro.fallas;
    }
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
      child: SizedBox(
        width: double.infinity,
        child: SegmentedButton<_TipoTicketFiltro>(
          segments: opciones,
          selected: {_tipoTicketFiltro},
          showSelectedIcon: false,
          style: SegmentedButton.styleFrom(
            foregroundColor: palette.mutedForeground,
            selectedForegroundColor: palette.primaryForeground,
            selectedBackgroundColor: palette.primary,
            textStyle: const TextStyle(fontSize: 12),
            visualDensity: VisualDensity.compact,
          ),
          onSelectionChanged: (selection) => setState(() {
            _tipoTicketFiltro = selection.first;
            _closedExpanded = false;
          }),
        ),
      ),
    );
  }

  Widget _buildToolbar(AppColorPalette palette) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: palette.background,
        border: Border(bottom: BorderSide(color: palette.border, width: 1)),
      ),
      child: Column(
        children: [
          // Barra de búsqueda
          TextField(
            controller: _searchController,
            style: TextStyle(color: palette.foreground),
            decoration: InputDecoration(
              hintText: 'Buscar tickets...',
              hintStyle: TextStyle(color: palette.mutedForeground),
              prefixIcon: Icon(Icons.search, color: palette.mutedForeground),
              suffixIcon: _searchQuery.isNotEmpty
                  ? IconButton(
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
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: BorderSide.none,
              ),
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 16,
                vertical: 12,
              ),
            ),
            onChanged: (value) {
              setState(() {
                _searchQuery = value;
              });
            },
          ),
          const SizedBox(height: 12),
          // Filtros y vista
          Row(
            children: [
              // Filtro por estado
              Expanded(
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      _buildFilterChip(
                        label: 'Todos',
                        isSelected: _selectedEstado == null,
                        onTap: () {
                          setState(() => _selectedEstado = null);
                          _saveFilterEstado(null);
                        },
                        palette: palette,
                        // No pasar statusColor para que use los colores del tema
                      ),
                      const SizedBox(width: 8),
                      _buildFilterChip(
                        label: 'Pendiente',
                        isSelected: _selectedEstado == 'PENDIENTE',
                        onTap: () {
                          setState(() => _selectedEstado = 'PENDIENTE');
                          _saveFilterEstado('PENDIENTE');
                        },
                        palette: palette,
                        statusColor: Colors.amber.shade600,
                      ),
                      const SizedBox(width: 8),
                      _buildFilterChip(
                        label: 'En revisión',
                        isSelected: _selectedEstado == 'EN_REVISION',
                        onTap: () {
                          setState(() => _selectedEstado = 'EN_REVISION');
                          _saveFilterEstado('EN_REVISION');
                        },
                        palette: palette,
                        statusColor: Colors.blue.shade600,
                      ),
                      const SizedBox(width: 8),
                      _buildFilterChip(
                        label: 'Resuelto',
                        isSelected: _selectedEstado == 'RESUELTO',
                        onTap: () {
                          setState(() => _selectedEstado = 'RESUELTO');
                          _saveFilterEstado('RESUELTO');
                        },
                        palette: palette,
                        statusColor: Colors.green.shade600,
                      ),
                      const SizedBox(width: 8),
                      _buildFilterChip(
                        label: 'Cerrado',
                        isSelected: _selectedEstado == 'CERRADO',
                        onTap: () {
                          setState(() => _selectedEstado = 'CERRADO');
                          _saveFilterEstado('CERRADO');
                        },
                        palette: palette,
                        statusColor: Colors.grey.shade600,
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 12),
              // Toggle de vista
              Container(
                decoration: BoxDecoration(
                  color: palette.secondary,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: palette.border),
                ),
                child: Row(
                  children: [
                    _buildViewModeButton(
                      icon: Icons.grid_view,
                      isSelected: _viewMode == TicketViewMode.cards,
                      onTap: () {
                        setState(() => _viewMode = TicketViewMode.cards);
                        _saveViewMode(TicketViewMode.cards);
                      },
                      palette: palette,
                    ),
                    _buildViewModeButton(
                      icon: Icons.list,
                      isSelected: _viewMode == TicketViewMode.list,
                      onTap: () {
                        setState(() => _viewMode = TicketViewMode.list);
                        _saveViewMode(TicketViewMode.list);
                      },
                      palette: palette,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ],
      ),
    );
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

  Widget _buildViewModeButton({
    required IconData icon,
    required bool isSelected,
    required VoidCallback onTap,
    required AppColorPalette palette,
  }) {
    return InkWell(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.all(8),
        decoration: BoxDecoration(
          color: isSelected ? palette.primary : Colors.transparent,
          borderRadius: BorderRadius.circular(6),
        ),
        child: Icon(
          icon,
          size: 20,
          color: isSelected
              ? palette.primaryForeground
              : palette.mutedForeground,
        ),
      ),
    );
  }

  Widget _buildEmptyState(AppColorPalette palette, TextTheme textTheme) {
    final hasActiveFilters = _selectedEstado != null || _searchQuery.isNotEmpty;
    final emptyLabel = _mostrarProgramadas
        ? 'No hay mantenciones programadas pendientes'
        : switch (_tipoTicketFiltro) {
            _TipoTicketFiltro.fallas => 'No hay fallas abiertas',
            _TipoTicketFiltro.solicitudes => 'No hay solicitudes abiertas',
            _TipoTicketFiltro.mantenciones => 'No hay mantenciones abiertas',
          };
    return Align(
      alignment: Alignment.topLeft,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxWidth: MediaQuery.sizeOf(context).width - 32,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  Icon(
                    hasActiveFilters
                        ? Icons.filter_alt_off
                        : Icons.inbox_outlined,
                    size: 18,
                    color: palette.mutedForeground,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      hasActiveFilters
                          ? 'Ningún ticket coincide con los filtros'
                          : emptyLabel,
                      style: textTheme.bodyMedium?.copyWith(
                        color: palette.mutedForeground,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                ],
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
    return StaggeredListView(
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
      itemCount: showClosedGroup
          ? open.length + (showOpenEmpty ? 1 : 0) + (closed.isEmpty ? 0 : 1)
          : tickets.length,
      staggerDelay: const Duration(milliseconds: 30),
      itemBuilder: (context, index) {
        if (showClosedGroup) {
          if (index < open.length) {
            return Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: _buildTicketCard(context, open[index], palette, textTheme),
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
          child: _buildTicketCard(context, ticket, palette, textTheme),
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
    return StaggeredListView(
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
      itemCount: showClosedGroup
          ? open.length + (showOpenEmpty ? 1 : 0) + (closed.isEmpty ? 0 : 1)
          : tickets.length,
      staggerDelay: const Duration(milliseconds: 30),
      itemBuilder: (context, index) {
        if (showClosedGroup) {
          if (index < open.length) {
            return Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: _buildTicketListItem(context, open[index], palette, textTheme),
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
          child: _buildTicketListItem(context, ticket, palette, textTheme),
        );
      },
    );
  }

  bool _closedExpanded = false;

  Widget _buildOpenEmptyState(
    AppColorPalette palette,
    TextTheme textTheme,
    bool hasClosed,
  ) => Padding(
    padding: const EdgeInsets.fromLTRB(4, 12, 4, 12),
    child: Row(
      children: [
        Icon(Icons.inbox_outlined, size: 18, color: palette.mutedForeground),
        const SizedBox(width: 8),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                _mostrarProgramadas
                    ? 'No hay mantenciones programadas abiertas'
                    : switch (_tipoTicketFiltro) {
                        _TipoTicketFiltro.fallas => 'No hay fallas abiertas',
                        _TipoTicketFiltro.solicitudes => 'No hay solicitudes abiertas',
                        _TipoTicketFiltro.mantenciones => 'No hay mantenciones abiertas',
                      },
                style: textTheme.bodyMedium?.copyWith(color: palette.mutedForeground),
              ),
              if (hasClosed)
                Text(
                  'Los tickets cerrados aparecen a continuación.',
                  style: textTheme.bodySmall?.copyWith(color: palette.mutedForeground),
                ),
            ],
          ),
        ),
      ],
    ),
  );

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
                      if (ticket.mantencionProgramada) ...[
                        Text(
                          'Período: ${ticket.periodo ?? '—'}',
                          style: TextStyle(
                            color: palette.mutedForeground,
                            fontSize: 12,
                          ),
                        ),
                        Text(
                          '${ticket.itemsEquipo.where((i) => i.resultado == 'APLICADO').length}/${ticket.itemsEquipo.length} listos',
                          style: TextStyle(
                            color: palette.mutedForeground,
                            fontSize: 12,
                          ),
                        ),
                        Text(
                          ticket.asignaciones.isEmpty
                              ? 'Sin soportes asignados'
                              : 'La tomaron: ${ticket.asignaciones.map((a) => a.nombre).join(', ')}',
                          style: TextStyle(
                            color: palette.mutedForeground,
                            fontSize: 12,
                          ),
                        ),
                      ],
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
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      _buildStatusBadge(
                        ticket.estado,
                        ticket.getEstadoDisplay(),
                        palette,
                      ),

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
                        Row(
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
                            Text(
                              ticket.asignado?.nombre ?? '',
                              style: textTheme.bodySmall?.copyWith(
                                color: palette.mutedForeground,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ],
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
                            if (ticket.mantencionProgramada) ...[
                              Text(
                                '${ticket.periodo ?? ''} · ${ticket.itemsEquipo.where((i) => i.resultado == 'APLICADO').length}/${ticket.itemsEquipo.length} listos',
                                style: TextStyle(
                                  color: palette.mutedForeground,
                                  fontSize: 12,
                                ),
                              ),
                              Text(
                                ticket.asignaciones
                                    .map((a) => a.nombre)
                                    .join(', '),
                                style: TextStyle(
                                  color: palette.mutedForeground,
                                  fontSize: 12,
                                ),
                              ),
                            ],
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
                                color: statusColor,
                                borderRadius: BorderRadius.circular(6),
                              ),
                              child: Text(
                                ticket.getEstadoDisplay(),
                                style: TextStyle(
                                  color: Colors.white,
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
                                  ticket.asignado?.nombre ?? '',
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
        color: color,
        borderRadius: BorderRadius.circular(6),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 6,
            height: 6,
            decoration: BoxDecoration(
              color: Colors.white,
              shape: BoxShape.circle,
            ),
          ),
          const SizedBox(width: 6),
          Text(
            label,
            style: TextStyle(
              color: Colors.white,
              fontSize: 11,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }
}
