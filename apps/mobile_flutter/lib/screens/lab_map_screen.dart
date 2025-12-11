import 'package:flutter/material.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';
import '../services/api_service.dart';
import '../models/laboratorio_model.dart';
import '../models/equipment_model.dart';
import '../models/ticket_model.dart';
import '../theme/app_theme.dart';
import '../utils/estado_helpers.dart';
import '../utils/icon_mapper.dart';
import 'equipment_detail_screen.dart';
import 'ticket_detail_screen.dart';

class LabMapScreen extends StatefulWidget {
  final int laboratorioId;
  final int? highlightEquipoId;

  const LabMapScreen({
    Key? key,
    required this.laboratorioId,
    this.highlightEquipoId,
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
      final response = await _apiService.getLaboratorioById(widget.laboratorioId);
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
          .where((t) => t['laboratorioId'] == widget.laboratorioId)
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
          _laboratorio?.nombre ?? 'Mapa del Laboratorio',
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
          ? Center(
              child: SpinKitFadingCircle(
                color: palette.primary,
                size: 50.0,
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
                                      'Layout del Laboratorio',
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
                    if (_tickets.isNotEmpty)
                      _buildTicketsSection(palette),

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
          style: TextStyle(
            color: palette.mutedForeground,
            fontSize: 14,
          ),
        ),
      );
    }

    // Flatten slots
    final allSlots = <Slot>[];
    for (var row in _laboratorio!.layoutJson) {
      allSlots.addAll(row);
    }

    // Find dimensions
    int maxX = 0;
    int maxY = 0;
    for (var slot in allSlots) {
      if (slot.x > maxX) maxX = slot.x;
      if (slot.y > maxY) maxY = slot.y;
    }

    const double cellSize = 50.0;
    const double cellSpacing = 8.0;

    // Create a map for quick lookup of slots by position
    final slotMap = <String, Slot>{};
    for (var slot in allSlots) {
      slotMap['${slot.x},${slot.y}'] = slot;
    }

    // Build complete grid
    final gridWidgets = <Widget>[];
    for (int y = 0; y <= maxY; y++) {
      for (int x = 0; x <= maxX; x++) {
        final key = '$x,$y';
        final slot = slotMap[key];

        gridWidgets.add(
          Positioned(
            left: x * (cellSize + cellSpacing),
            top: y * (cellSize + cellSpacing),
            child: slot != null
                ? _buildSlot(slot, palette)
                : _buildEmptyCell(palette),
          ),
        );
      }
    }

    final width = (maxX + 1) * (cellSize + cellSpacing) + cellSpacing;
    final height = (maxY + 1) * (cellSize + cellSpacing) + cellSpacing;

    return Container(
      width: width,
      height: height,
      child: Stack(
        clipBehavior: Clip.none,
        children: gridWidgets,
      ),
    );
  }

  Widget _buildEmptyCell(AppColorPalette palette) {
    const double cellSize = 50.0;

    return Container(
      width: cellSize,
      height: cellSize,
      decoration: BoxDecoration(
        color: const Color(0xFF1C1C1C), // Very dark gray
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: const Color(0xFF2A2A2A), width: 1),
      ),
    );
  }

  Widget _buildSlot(Slot slot, AppColorPalette palette) {
    final isHighlighted = widget.highlightEquipoId != null &&
        slot.equipoId == widget.highlightEquipoId;

    const double cellSize = 50.0;

    // Blocked/Empty/Pasillo
    if (slot.type == SlotType.bloqueado) {
      return Container(
        width: cellSize,
        height: cellSize,
        decoration: BoxDecoration(
          color: const Color(0xFF1C1C1C), // Very dark gray
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: const Color(0xFF2A2A2A), width: 1),
        ),
        child: Center(
          child: Icon(Icons.block, size: 14, color: const Color(0xFF3F3F3F)),
        ),
      );
    }

    if (slot.type == SlotType.pasillo || slot.type == SlotType.vacio) {
      return SizedBox(width: cellSize, height: cellSize);
    }

    // Equipment / Student / Teacher / Proyector
    final hasEquipment = slot.equipo != null;
    final isTeacher = slot.type == SlotType.docente;
    final isProyector = slot.type == SlotType.proyector;

    Color slotColor = palette.card;
    Color borderColor = palette.border;
    Color iconColor = palette.mutedForeground;
    IconData icon = Icons.desktop_windows;

    if (isProyector && !hasEquipment) {
      // Proyector without equipment - purple pastel
      slotColor = const Color(0xFFE9D5FF); // purple-200 - pastel
      borderColor = const Color(0xFF9333EA); // purple-600 - oscuro para contraste
      iconColor = const Color(0xFFA855F7); // purple-500 - más suave
      icon = Icons.present_to_all; // Ícono de proyector/presentación
    } else if (hasEquipment) {
      final equipo = slot.equipo!;

      // Determine color based on status - matching desktop colors adapted for dark mode
      Color bgColor;
      Color borderColorValue;
      Color iconColorValue;

      // Priority: estadoOperativo DADO_BAJA > estadoTecnico - Colores pastel
      if (equipo.estadoOperativo == 'DADO_BAJA') {
        bgColor = const Color(0xFFE5E7EB); // gray-200 - pastel
        borderColorValue = const Color(0xFF6B7280); // gray-500 - oscuro para contraste
        iconColorValue = const Color(0xFF9CA3AF); // gray-400 - más suave
      } else if (equipo.estadoTecnico == 'FALLA_REPORTADA') {
        bgColor = const Color(0xFFFECDD3); // red-200 - pastel
        borderColorValue = const Color(0xFFDC2626); // red-600 - oscuro para contraste
        iconColorValue = const Color(0xFFEF4444); // red-500 - más suave
      } else if (equipo.estadoTecnico == 'EN_REPARACION') {
        bgColor = const Color(0xFFFED7AA); // amber-200 - pastel
        borderColorValue = const Color(0xFFD97706); // amber-600 - oscuro para contraste
        iconColorValue = const Color(0xFFF59E0B); // amber-500 - más suave
      } else if (equipo.estadoTecnico == 'REPARADO') {
        bgColor = const Color(0xFF99F6E4); // teal-200 - pastel
        borderColorValue = const Color(0xFF0D9488); // teal-600 - oscuro para contraste
        iconColorValue = const Color(0xFF14B8A6); // teal-500 - más suave
      } else {
        // Default: Active (OK)
        bgColor = const Color(0xFFBBF7D0); // green-200 - pastel
        borderColorValue = const Color(0xFF16A34A); // green-600 - oscuro para contraste
        iconColorValue = const Color(0xFF22C55E); // green-500 - más suave
      }

      borderColor = borderColorValue;
      iconColor = iconColorValue;
      slotColor = bgColor;

      // Icon from mapper
      icon = IconMapper.getIconForTipo(equipo.iconoTipo);
    } else if (isTeacher) {
      slotColor = const Color(0xFFBFDBFE); // blue-200 - pastel
      borderColor = const Color(0xFF2563EB); // blue-600 - oscuro para contraste
      iconColor = const Color(0xFF3B82F6); // blue-500 - más suave
      icon = Icons.person_outline;
    }

    return GestureDetector(
      onTap: hasEquipment ? () => _showEquipmentDetails(slot.equipo!) : null,
      child: Container(
        width: cellSize,
        height: cellSize,
        decoration: BoxDecoration(
          color: slotColor,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(
            color: isHighlighted ? palette.primary : borderColor,
            width: isHighlighted ? 2 : 1,
          ),
          boxShadow: isHighlighted
              ? [
                  BoxShadow(
                    color: palette.primary.withOpacity(0.3),
                    blurRadius: 8,
                    spreadRadius: 2,
                  )
                ]
              : null,
        ),
        child: Stack(
          children: [
            Center(
              child: Icon(
                icon,
                color: iconColor,
                size: 18,
              ),
            ),
            // Badge for teacher (blue with person icon) - only if has equipment with rol DOCENTE
            if (hasEquipment && slot.equipo!.rol == 'DOCENTE' && !isHighlighted)
              Positioned(
                top: 1,
                right: 1,
                child: Container(
                  padding: const EdgeInsets.all(1.5),
                  decoration: BoxDecoration(
                    color: const Color(0xFF3B82F6), // Blue-500
                    shape: BoxShape.circle,
                  ),
                  child: Icon(
                    Icons.person,
                    size: 8,
                    color: Colors.white,
                  ),
                ),
              ),
            // Badge for equipment with issues (warning triangle)
            if (hasEquipment &&
                (slot.equipo!.estadoTecnico == 'FALLA_REPORTADA' ||
                 slot.equipo!.estadoTecnico == 'EN_REPARACION' ||
                 slot.equipo!.estadoOperativo == 'DADO_BAJA') &&
                !isHighlighted)
              Positioned(
                top: 1,
                right: 1,
                child: Container(
                  padding: const EdgeInsets.all(1.5),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    shape: BoxShape.circle,
                  ),
                  child: Icon(
                    Icons.warning_rounded,
                    size: 8,
                    color: const Color(0xFFDC2626), // Red-600
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  String _getEquipmentSummary() {
    if (_laboratorio == null) return '';

    final allSlots = <Slot>[];
    for (var row in _laboratorio!.layoutJson) {
      allSlots.addAll(row);
    }

    final totalEquipment = allSlots.where((s) => s.equipo != null).length;
    final activeEquipment = allSlots.where((s) =>
      s.equipo != null &&
      s.equipo!.estadoTecnico != 'FALLA_REPORTADA' &&
      s.equipo!.estadoOperativo == 'ACTIVO'
    ).length;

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
                      getEstadoOperativoColor(equipment.estadoOperativo, palette),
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
                        builder: (_) => EquipmentDetailScreen(equipoId: equipment.id),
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
        statusLabel = ticket.estado;
    }

    return InkWell(
      onTap: () {
        Navigator.push(
          context,
          MaterialPageRoute(
            builder: (_) => TicketDetailScreen(ticket: ticket),
          ),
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
              _buildLegendItem(palette, 'Activo', const Color(0xFF16A34A), Icons.check_circle),
              _buildLegendItem(palette, 'Falla', const Color(0xFFDC2626), Icons.error),
              _buildLegendItem(palette, 'Reparación', const Color(0xFFD97706), Icons.build),
              _buildLegendItem(palette, 'Reparado', const Color(0xFF0D9488), Icons.check_circle_outline),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildLegendItem(AppColorPalette palette, String label, Color color, IconData icon) {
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
          Icon(
            icon,
            size: 14,
            color: color,
          ),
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
