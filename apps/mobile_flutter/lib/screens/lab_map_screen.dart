import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';
import '../services/api_service.dart';
import '../models/laboratorio_model.dart';
import '../models/equipment_model.dart';
import '../theme/app_theme.dart';
import '../utils/estado_helpers.dart';
import '../utils/icon_mapper.dart';
import 'equipment_detail_screen.dart';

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
  bool _isLoading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadLaboratorio();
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
                    // Info Card
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: palette.card,
                        border: Border(
                          bottom: BorderSide(color: palette.border),
                        ),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Icon(Icons.computer, color: palette.primary, size: 20),
                              const SizedBox(width: 8),
                              Text(
                                'Distribución de Equipos',
                                style: textTheme.titleMedium?.copyWith(
                                  fontWeight: FontWeight.bold,
                                  color: palette.foreground,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Toque un equipo para ver detalles o reportar fallas.',
                            style: textTheme.bodySmall?.copyWith(
                              color: palette.mutedForeground,
                            ),
                          ),
                        ],
                      ),
                    ),

                    // Map Area
                    Expanded(
                      child: InteractiveViewer(
                        boundaryMargin: const EdgeInsets.all(double.infinity),
                        minScale: 0.5,
                        maxScale: 3.0,
                        child: Center(
                          child: Padding(
                            padding: const EdgeInsets.all(32.0),
                            child: _buildLayoutGrid(palette),
                          ),
                        ),
                      ),
                    ),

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

    const double cellSize = 60.0;
    const double cellSpacing = 8.0;

    final width = (maxX + 1) * (cellSize + cellSpacing);
    final height = (maxY + 1) * (cellSize + cellSpacing);

    return SizedBox(
      width: width,
      height: height,
      child: Stack(
        children: allSlots.map((slot) {
          return Positioned(
            left: slot.x * (cellSize + cellSpacing),
            top: slot.y * (cellSize + cellSpacing),
            child: _buildSlot(slot, palette),
          );
        }).toList(),
      ),
    );
  }

  Widget _buildSlot(Slot slot, AppColorPalette palette) {
    final isHighlighted = widget.highlightEquipoId != null &&
        slot.equipoId == widget.highlightEquipoId;

    const double cellSize = 60.0;

    // Blocked/Empty/Pasillo
    if (slot.type == SlotType.bloqueado) {
      return Container(
        width: cellSize,
        height: cellSize,
        decoration: BoxDecoration(
          color: palette.muted.withOpacity(0.3),
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: palette.border.withOpacity(0.5)),
        ),
        child: Center(
          child: Icon(Icons.block, size: 16, color: palette.mutedForeground.withOpacity(0.5)),
        ),
      );
    }

    if (slot.type == SlotType.pasillo || slot.type == SlotType.vacio) {
      return SizedBox(width: cellSize, height: cellSize);
    }

    // Equipment / Student / Teacher
    final hasEquipment = slot.equipo != null;
    final isTeacher = slot.type == SlotType.docente;

    Color slotColor = palette.card;
    Color borderColor = palette.border;
    Color iconColor = palette.mutedForeground;
    IconData icon = isTeacher ? Icons.person_outline : Icons.desktop_windows;

    if (hasEquipment) {
      final equipo = slot.equipo!;
      // Use helper for color based on status
      final statusColor = getPrimaryStatusColor(
        equipo.estadoTecnico,
        equipo.estadoOperativo,
        palette,
      );
      
      borderColor = statusColor;
      iconColor = statusColor;
      
      // Background tint based on status
      slotColor = statusColor.withOpacity(0.1);
      
      // Icon from mapper
      icon = IconMapper.getIconForTipo(equipo.iconoTipo);
    } else if (isTeacher) {
      slotColor = palette.primary.withOpacity(0.1);
      borderColor = palette.primary;
      iconColor = palette.primary;
    }

    return GestureDetector(
      onTap: hasEquipment ? () => _showEquipmentDetails(slot.equipo!) : null,
      child: Container(
        width: cellSize,
        height: cellSize,
        decoration: BoxDecoration(
          color: slotColor,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(
            color: isHighlighted ? palette.primary : borderColor,
            width: isHighlighted ? 3 : 1.5,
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
                size: 28,
              ),
            ),
            if (slot.label != null)
              Positioned(
                bottom: 2,
                left: 0,
                right: 0,
                child: Text(
                  slot.label!,
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.bold,
                    color: palette.foreground,
                  ),
                  textAlign: TextAlign.center,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            // Status indicator dot
            if (hasEquipment)
              Positioned(
                top: 4,
                right: 4,
                child: Container(
                  width: 8,
                  height: 8,
                  decoration: BoxDecoration(
                    color: getPrimaryStatusColor(
                      slot.equipo!.estadoTecnico,
                      slot.equipo!.estadoOperativo,
                      palette,
                    ),
                    shape: BoxShape.circle,
                  ),
                ),
              ),
          ],
        ),
      ),
    );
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

  Widget _buildLegend(AppColorPalette palette) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: palette.card,
        border: Border(top: BorderSide(color: palette.border)),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceAround,
        children: [
          _buildLegendItem(palette, 'OK', palette.chart2),
          _buildLegendItem(palette, 'Falla', palette.destructive),
          _buildLegendItem(palette, 'Reparación', palette.chart4),
          _buildLegendItem(palette, 'Docente', palette.primary),
        ],
      ),
    );
  }

  Widget _buildLegendItem(AppColorPalette palette, String label, Color color) {
    return Row(
      children: [
        Container(
          width: 12,
          height: 12,
          decoration: BoxDecoration(
            color: color,
            shape: BoxShape.circle,
          ),
        ),
        const SizedBox(width: 8),
        Text(
          label,
          style: TextStyle(
            color: palette.mutedForeground,
            fontSize: 12,
            fontWeight: FontWeight.w500,
          ),
        ),
      ],
    );
  }
}
