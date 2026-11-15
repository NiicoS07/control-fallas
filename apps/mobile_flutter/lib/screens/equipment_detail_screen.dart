import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/tickets_provider.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';
import '../services/api_service.dart';
import '../models/equipment_model.dart';
import '../theme/app_theme.dart';
import '../utils/estado_helpers.dart';
import '../widgets/mini_plano.dart';

class EquipmentDetailScreen extends StatefulWidget {
  final int equipoId;

  const EquipmentDetailScreen({Key? key, required this.equipoId})
    : super(key: key);

  @override
  State<EquipmentDetailScreen> createState() => _EquipmentDetailScreenState();
}

class _EquipmentDetailScreenState extends State<EquipmentDetailScreen> {
  final ApiService _apiService = ApiService();
  Equipment? _equipment;
  bool _isLoading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadEquipment();
  }

  Future<void> _loadEquipment() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });

    try {
      final response = await _apiService.getEquipmentById(widget.equipoId);
      if (!mounted) return;
      setState(() {
        _equipment = Equipment.fromJson(response);
        _isLoading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _isLoading = false;
      });
    }
  }

  // Removed local color/icon methods - now using estado_helpers.dart

  @override
  Widget build(BuildContext context) {
    final tickets = context.watch<TicketsProvider?>();
    final confirmed = _equipment == null
        ? null
        : tickets?.equipmentById(_equipment!.id);
    final equipment = confirmed == null
        ? _equipment
        : _equipment?.withConfirmedState(confirmed);
    final palette = context.palette;
    final textTheme = Theme.of(context).textTheme;
    return Scaffold(
      backgroundColor: palette.background,
      appBar: AppBar(
        backgroundColor: palette.background,
        surfaceTintColor: Colors.transparent,
        title: Text(
          'Equipo #${widget.equipoId}',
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
            icon: Icon(Icons.refresh, color: palette.mutedForeground),
            onPressed: _loadEquipment,
            tooltip: 'Recargar',
          ),
        ],
      ),
      body: _isLoading
          ? Center(
              child: SpinKitFadingCircle(color: palette.primary, size: 50.0),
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
                  SizedBox(height: 16),
                  Text(
                    'Error al cargar equipo',
                    style: textTheme.titleMedium?.copyWith(
                      color: palette.destructive,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  SizedBox(height: 8),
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
                  SizedBox(height: 24),
                  FilledButton.icon(
                    onPressed: _loadEquipment,
                    icon: Icon(Icons.refresh),
                    label: Text('Reintentar'),
                    style: FilledButton.styleFrom(
                      backgroundColor: palette.primary,
                      foregroundColor: palette.primaryForeground,
                    ),
                  ),
                ],
              ),
            )
          : equipment == null
          ? Center(
              child: Text(
                'Equipo no encontrado',
                style: TextStyle(color: palette.mutedForeground, fontSize: 18),
              ),
            )
          : RefreshIndicator(
              onRefresh: _loadEquipment,
              color: palette.primary,
              child: SingleChildScrollView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // Estado Técnico del equipo (Primary - for technicians)
                    Card(
                      color: palette.secondary,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                        side: BorderSide(color: palette.border, width: 1),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: Row(
                          children: [
                            Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: getEstadoTecnicoColor(
                                  equipment.estadoTecnico,
                                  palette,
                                ).withOpacity(0.2),
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Icon(
                                getEstadoTecnicoIcon(equipment.estadoTecnico),
                                color: getEstadoTecnicoColor(
                                  equipment.estadoTecnico,
                                  palette,
                                ),
                                size: 32,
                              ),
                            ),
                            SizedBox(width: 16),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Estado Técnico',
                                    style: TextStyle(
                                      color: palette.mutedForeground,
                                      fontSize: 14,
                                    ),
                                  ),
                                  SizedBox(height: 4),
                                  Text(
                                    equipment.getEstadoTecnicoDisplay(),
                                    style: TextStyle(
                                      color: getEstadoTecnicoColor(
                                        equipment.estadoTecnico,
                                        palette,
                                      ),
                                      fontSize: 20,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),

                    SizedBox(height: 12),

                    // Estado Operativo (Secondary info)
                    Card(
                      color: palette.secondary,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                        side: BorderSide(color: palette.border, width: 1),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 20,
                          vertical: 12,
                        ),
                        child: Row(
                          children: [
                            Icon(
                              getEstadoOperativoIcon(equipment.estadoOperativo),
                              color: getEstadoOperativoColor(
                                equipment.estadoOperativo,
                                palette,
                              ),
                              size: 20,
                            ),
                            SizedBox(width: 12),
                            Text(
                              'Estado Operativo: ',
                              style: TextStyle(
                                color: palette.mutedForeground,
                                fontSize: 14,
                              ),
                            ),
                            Text(
                              equipment.getEstadoOperativoDisplay(),
                              style: TextStyle(
                                color: getEstadoOperativoColor(
                                  equipment.estadoOperativo,
                                  palette,
                                ),
                                fontSize: 14,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),

                    SizedBox(height: 16),

                    // Información del equipo
                    Card(
                      color: palette.secondary,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                        side: BorderSide(color: palette.border, width: 1),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Información del Equipo',
                              style: TextStyle(
                                color: palette.foreground,
                                fontSize: 18,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                            SizedBox(height: 16),
                            _buildInfoRow(
                              palette,
                              'Tipo',
                              equipment.tipo,
                              Icons.category,
                            ),
                            if (equipment.marca != null)
                              _buildInfoRow(
                                palette,
                                'Marca',
                                equipment.marca!,
                                Icons.business,
                              ),
                            if (equipment.modelo != null)
                              _buildInfoRow(
                                palette,
                                'Modelo',
                                equipment.modelo!,
                                Icons.inventory,
                              ),
                            if (equipment.numeroSerie != null)
                              _buildInfoRow(
                                palette,
                                'N° de Serie',
                                equipment.numeroSerie!,
                                Icons.numbers,
                              ),
                          ],
                        ),
                      ),
                    ),

                    SizedBox(height: 16),

                    // Ubicación
                    if (equipment.ubicacion != null)
                      Card(
                        color: palette.secondary,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                          side: BorderSide(color: palette.border, width: 1),
                        ),
                        child: Padding(
                          padding: const EdgeInsets.all(20),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Ubicación',
                                style: TextStyle(
                                  color: palette.foreground,
                                  fontSize: 18,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              SizedBox(height: 16),
                              Row(
                                children: [
                                  Icon(
                                    Icons.location_on,
                                    color: palette.primary,
                                    size: 24,
                                  ),
                                  SizedBox(width: 12),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          equipment.ubicacion!.getDisplayName(),
                                          style: TextStyle(
                                            color: palette.foreground,
                                            fontSize: 16,
                                            fontWeight: FontWeight.w600,
                                          ),
                                        ),
                                        if (equipment.ubicacion!.piso != null)
                                          Text(
                                            'Piso ${equipment.ubicacion!.piso!.numero}',
                                            style: TextStyle(
                                              color: palette.mutedForeground,
                                              fontSize: 14,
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

                    if (equipment.ubicacion?.laboratorio != null ||
                        equipment.ubicacion?.aula != null)
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 4),
                        child: MiniPlanoUbicacionEquipo(
                          espacioId:
                              equipment.ubicacion!.laboratorio?.id ??
                              equipment.ubicacion!.aula!.id,
                          esAula: equipment.ubicacion!.laboratorio == null,
                          equipoId: equipment.id,
                        ),
                      ),
                    SizedBox(height: 16),

                    // Historial de tickets
                    if (equipment.historialTickets.isNotEmpty)
                      Card(
                        color: palette.secondary,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                          side: BorderSide(color: palette.border, width: 1),
                        ),
                        child: Padding(
                          padding: const EdgeInsets.all(20),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Text(
                                    'Historial de Tickets',
                                    style: TextStyle(
                                      color: palette.foreground,
                                      fontSize: 18,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                  SizedBox(width: 8),
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 8,
                                      vertical: 2,
                                    ),
                                    decoration: BoxDecoration(
                                      color: palette.primary,
                                      borderRadius: BorderRadius.circular(12),
                                    ),
                                    child: Text(
                                      '${equipment.historialTickets.length}',
                                      style: TextStyle(
                                        color: palette.background,
                                        fontSize: 12,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              SizedBox(height: 16),
                              ...(equipment.historialTickets.take(5).map((
                                ticket,
                              ) {
                                return Padding(
                                  padding: const EdgeInsets.only(bottom: 12),
                                  child: Row(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Icon(
                                        Icons.confirmation_number,
                                        color: palette.mutedForeground,
                                        size: 20,
                                      ),
                                      SizedBox(width: 12),
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              ticket.titulo,
                                              style: TextStyle(
                                                color: palette.foreground,
                                                fontSize: 14,
                                                fontWeight: FontWeight.w600,
                                              ),
                                            ),
                                            SizedBox(height: 4),
                                            Text(
                                              '${ticket.fechaCreacion.day}/${ticket.fechaCreacion.month}/${ticket.fechaCreacion.year}',
                                              style: TextStyle(
                                                color: palette.mutedForeground,
                                                fontSize: 12,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                    ],
                                  ),
                                );
                              }).toList()),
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

  Widget _buildInfoRow(
    AppColorPalette palette,
    String label,
    String value,
    IconData icon,
  ) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Row(
        children: [
          Icon(icon, color: palette.mutedForeground, size: 20),
          SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: TextStyle(
                    color: palette.mutedForeground,
                    fontSize: 12,
                  ),
                ),
                SizedBox(height: 2),
                Text(
                  value,
                  style: TextStyle(
                    color: palette.foreground,
                    fontSize: 16,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
