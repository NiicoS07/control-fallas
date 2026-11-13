import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../models/laboratorio_model.dart';
import '../models/equipment_model.dart';
import '../models/ticket_model.dart';
import '../theme/app_theme.dart';
import '../utils/estado_helpers.dart';
import '../utils/icon_mapper.dart';
import '../widgets/lab_map_view.dart';
import '../widgets/map_skeleton.dart';
import 'equipment_detail_screen.dart';
import 'ticket_detail_screen.dart';

class LabMapScreen extends StatefulWidget {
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
    this.highlightEquipoId,
    this.highlightEquipoIds = const [],
    this.marcaFalla = false,
    this.esAula = false,
  }) : super(key: key);

  @override
  State<LabMapScreen> createState() => _LabMapScreenState();
}

class _LabMapScreenState extends State<LabMapScreen> {
  final ApiService _apiService = ApiService();
  Laboratorio? _laboratorio;
  List<Ticket> _tickets = [];
  bool _isLoading = true;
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
  }

  Future<void> _loadLaboratorio() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });

    try {
      final response = widget.esAula
          ? await _apiService.getAulaById(widget.laboratorioId)
          : await _apiService.getLaboratorioById(widget.laboratorioId);
      setState(() {
        _laboratorio = Laboratorio.fromJson(response);
        _isLoading = false;
      });
    } catch (e) {
      setState(() {
        _error = e.toString();
        _isLoading = false;
      });
    }
  }

  Future<void> _loadTickets() async {
    try {
      final allTickets = await _apiService.getAssignedTickets();
      final labTickets = allTickets
          .where(
            (t) => widget.esAula
                ? t['aulaId'] == widget.laboratorioId
                : t['laboratorioId'] == widget.laboratorioId,
          )
          .map((t) => Ticket.fromJson(t))
          .take(3) // Máximo 3 tickets
          .toList();

      setState(() {
        _tickets = labTickets;
      });
    } catch (e) {
      // Error cargando tickets - no afecta la UI principal
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final textTheme = Theme.of(context).textTheme;

    return Scaffold(
      backgroundColor: palette.background,
      appBar: AppBar(
        backgroundColor: palette.background,
        surfaceTintColor: Colors.transparent,
        title: Text(
          _laboratorio?.nombre ??
              (widget.esAula ? 'Mapa del Aula' : 'Mapa del Laboratorio'),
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
            onPressed: _loadLaboratorio,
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
                    onPressed: _loadLaboratorio,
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
          : Column(
              children: [
                // Header Card
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(20),
                  decoration: BoxDecoration(
                    color: palette.card,
                    border: Border(
                      bottom: BorderSide(color: palette.border, width: 1),
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(
                              color: palette.primary.withOpacity(0.1),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Icon(
                              Icons.map_outlined,
                              color: palette.primary,
                              size: 24,
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  widget.esAula
                                      ? 'Layout del Aula'
                                      : 'Layout del Laboratorio',
                                  style: textTheme.titleMedium?.copyWith(
                                    fontWeight: FontWeight.bold,
                                    color: palette.foreground,
                                  ),
                                ),
                                const SizedBox(height: 4),
                                Row(
                                  children: [
                                    Icon(
                                      Icons.swipe,
                                      size: 14,
                                      color: palette.mutedForeground,
                                    ),
                                    const SizedBox(width: 4),
                                    Text(
                                      _getEquipmentSummary(),
                                      style: textTheme.bodySmall?.copyWith(
                                        color: palette.mutedForeground,
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),

                // Map Area with Scrollbars
                Expanded(
                  child: Container(
                    decoration: BoxDecoration(
                      color: palette.background,
                      gradient: LinearGradient(
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                        colors: [
                          palette.muted.withOpacity(0.03),
                          palette.background,
                        ],
                      ),
                    ),
                    child: Scrollbar(
                      thumbVisibility: true,
                      trackVisibility: true,
                      child: SingleChildScrollView(
                        scrollDirection: Axis.vertical,
                        child: Scrollbar(
                          thumbVisibility: true,
                          trackVisibility: true,
                          child: SingleChildScrollView(
                            scrollDirection: Axis.horizontal,
                            padding: const EdgeInsets.all(16.0),
                            child: _buildLayoutGrid(palette),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),

                // Tickets del laboratorio
                if (_tickets.isNotEmpty) _buildTicketsSection(palette),

                // Legend
                _buildLegend(palette),
              ],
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

    // El plano lo dibuja LabMapView, compartido con el bloque "Dónde están"
    // del detalle de un ticket.
    return LabMapView(
      layout: _laboratorio!.layoutJson,
      seleccionado: widget.highlightEquipoId,
      resaltados: {
        for (final id in _marcasActivas)
          id: widget.marcaFalla
              ? const Color(0xFFFFE6E6)
              : const Color(0xFFE7F0FF),
      },
      onTapCelda: (celda) {
        final equipo = celda.equipo;
        final id = celda.equipoId ?? equipo?.id;
        if (id != null && _marcasActivas.contains(id)) {
          setState(() => _marcasActivas.remove(id));
        }
        if (equipo != null) _showEquipmentDetails(equipo);
      },
    );
  }

  String _getEquipmentSummary() {
    if (_laboratorio == null) return '';

    final allSlots = <Slot>[];
    for (var row in _laboratorio!.layoutJson) {
      allSlots.addAll(row);
    }

    final totalEquipment = allSlots.where((s) => s.equipo != null).length;
    final activeEquipment = allSlots
        .where(
          (s) =>
              s.equipo != null &&
              s.equipo!.estadoTecnico != 'FALLA_REPORTADA' &&
              s.equipo!.estadoOperativo == 'ACTIVO',
        )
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
                    ).then((_) => _loadLaboratorio()); // Reload on return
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
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
      decoration: BoxDecoration(
        color: palette.card,
        border: Border(
          top: BorderSide(color: palette.border, width: 1),
          bottom: BorderSide(color: palette.border, width: 1),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                Icons.assignment_outlined,
                size: 16,
                color: palette.mutedForeground,
              ),
              const SizedBox(width: 6),
              Text(
                'Tickets Activos',
                style: TextStyle(
                  color: palette.foreground,
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const Spacer(),
              Text(
                '${_tickets.length}',
                style: TextStyle(
                  color: palette.mutedForeground,
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          ..._tickets.map((ticket) => _buildTicketItem(palette, ticket)),
        ],
      ),
    );
  }

  Widget _buildTicketItem(AppColorPalette palette, Ticket ticket) {
    Color statusColor;
    String statusLabel;

    switch (ticket.estado) {
      case 'PENDIENTE':
        statusColor = const Color(0xFFD97706); // amber
        statusLabel = 'Pendiente';
        break;
      case 'EN_PROCESO':
        statusColor = const Color(0xFF2563EB); // blue
        statusLabel = 'En Proceso';
        break;
      case 'RESUELTO':
        statusColor = const Color(0xFF16A34A); // green
        statusLabel = 'Resuelto';
        break;
      default:
        statusColor = palette.mutedForeground;
        statusLabel = ticket.getEstadoDisplay();
    }

    return InkWell(
      onTap: () {
        Navigator.push(
          context,
          MaterialPageRoute(builder: (_) => TicketDetailScreen(ticket: ticket)),
        );
      },
      child: Container(
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: palette.secondary.withOpacity(0.3),
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: palette.border.withOpacity(0.5)),
        ),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
              decoration: BoxDecoration(
                color: statusColor.withOpacity(0.2),
                borderRadius: BorderRadius.circular(4),
                border: Border.all(color: statusColor.withOpacity(0.5)),
              ),
              child: Text(
                '#${ticket.id}',
                style: TextStyle(
                  color: statusColor,
                  fontSize: 11,
                  fontWeight: FontWeight.bold,
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '${ticket.itemsEquipo.length} equipo${ticket.itemsEquipo.length != 1 ? 's' : ''}',
                    style: TextStyle(
                      color: palette.foreground,
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  if (ticket.asignado != null)
                    Text(
                      ticket.asignado!.nombre,
                      style: TextStyle(
                        color: palette.mutedForeground,
                        fontSize: 10,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                ],
              ),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
              decoration: BoxDecoration(
                color: statusColor.withOpacity(0.2),
                borderRadius: BorderRadius.circular(4),
              ),
              child: Text(
                statusLabel,
                style: TextStyle(
                  color: statusColor,
                  fontSize: 10,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildLegend(AppColorPalette palette) {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: palette.card,
        border: Border(top: BorderSide(color: palette.border, width: 1)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                Icons.info_outline,
                size: 16,
                color: palette.mutedForeground,
              ),
              const SizedBox(width: 6),
              Text(
                'Estados de Equipos',
                style: TextStyle(
                  color: palette.foreground,
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 16,
            runSpacing: 8,
            children: [
              _buildLegendItem(
                palette,
                'Activo',
                const Color(0xFF16A34A),
                Icons.check_circle,
              ),
              _buildLegendItem(
                palette,
                'Falla',
                const Color(0xFFDC2626),
                Icons.error,
              ),
              _buildLegendItem(
                palette,
                'Reparación',
                const Color(0xFFD97706),
                Icons.build,
              ),
              _buildLegendItem(
                palette,
                'Reparado',
                const Color(0xFF0D9488),
                Icons.check_circle_outline,
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildLegendItem(
    AppColorPalette palette,
    String label,
    Color color,
    IconData icon,
  ) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: color.withOpacity(0.1),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: color.withOpacity(0.3), width: 1),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 14, color: color),
          const SizedBox(width: 6),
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
}
