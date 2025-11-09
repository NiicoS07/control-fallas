import 'package:flutter/material.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';
import '../services/api_service.dart';
import '../models/laboratorio_model.dart';
import '../models/equipment_model.dart';
import '../theme/app_theme.dart';

class LabMapScreen extends StatefulWidget {
  final int laboratorioId;
  final int? highlightEquipoId; // Para resaltar el equipo escaneado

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
  Equipment? _selectedEquipo;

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

  Color _getEstadoColor(String estado) {
    switch (estado) {
      case 'ACTIVO':
        return Colors.green;
      case 'INACTIVO':
        return Colors.blue;
      case 'FALLA_REPORTADA':
        return Colors.red;
      case 'EN_REPARACION':
        return Colors.orange;
      case 'DADO_BAJA':
        return Colors.grey[700]!;
      default:
        return Colors.grey;
    }
  }

  Color _getEstadoBackgroundColor(String estado) {
    switch (estado) {
      case 'ACTIVO':
        return const Color(0xFFf0fdf4); // green-50
      case 'INACTIVO':
        return const Color(0xFFeff6ff); // blue-50
      case 'FALLA_REPORTADA':
        return const Color(0xFFfef2f2); // red-50
      case 'EN_REPARACION':
        return const Color(0xFFfffbeb); // yellow-50
      case 'DADO_BAJA':
        return const Color(0xFF4b5563); // gray-600
      default:
        return Colors.grey[100]!;
    }
  }

  Color _getEstadoBorderColor(String estado) {
    switch (estado) {
      case 'ACTIVO':
        return const Color(0xFF86efac); // green-300
      case 'INACTIVO':
        return const Color(0xFF93c5fd); // blue-300
      case 'FALLA_REPORTADA':
        return const Color(0xFFfca5a5); // red-300
      case 'EN_REPARACION':
        return const Color(0xFFfde047); // yellow-300
      case 'DADO_BAJA':
        return const Color(0xFF4b5563); // gray-500
      default:
        return Colors.grey[300]!;
    }
  }

  Widget _buildSlot(Slot slot, AppColorPalette palette) {
    final isHighlighted = widget.highlightEquipoId != null &&
        slot.equipoId == widget.highlightEquipoId;

    const double cellSize = 60.0;

    // Bloqueado
    if (slot.type == SlotType.bloqueado) {
      return Container(
        width: cellSize,
        height: cellSize,
        decoration: BoxDecoration(
          color: palette.mutedForeground.withOpacity(0.3),
          border: Border.all(color: const Color(0xFF475569), width: 1.5),
          borderRadius: BorderRadius.circular(8),
        ),
        child: Center(
          child: Text(
            slot.label ?? 'X',
            style: TextStyle(
              fontSize: 10,
              fontWeight: FontWeight.bold,
              color: palette.secondary,
            ),
            textAlign: TextAlign.center,
          ),
        ),
      );
    }

    // Pasillo
    if (slot.type == SlotType.pasillo) {
      return Container(
        width: cellSize,
        height: cellSize,
        decoration: BoxDecoration(
          color: palette.background.withOpacity(0.5),
          border: Border.all(color: palette.border, width: 0.5),
          borderRadius: BorderRadius.circular(4),
        ),
      );
    }

    // Proyector sin equipo
    if (slot.type == SlotType.proyector && slot.equipo == null) {
      return Container(
        width: cellSize,
        height: cellSize,
        decoration: BoxDecoration(
          color: const Color(0xFF7c3aed).withOpacity(0.1),
          border: Border.all(
            color: const Color(0xFF7c3aed),
            width: 2,
          ),
          borderRadius: BorderRadius.circular(8),
        ),
        child: Icon(
          Icons.video_label,
          color: Color(0xFF7c3aed),
          size: 30,
        ),
      );
    }

    // Slot vacío
    if (slot.equipo == null) {
      final isEmpty = slot.type == SlotType.vacio;
      return Container(
        width: cellSize,
        height: cellSize,
        decoration: BoxDecoration(
          color: isEmpty
              ? palette.background.withOpacity(0.3)
              : palette.border.withOpacity(0.2),
          border: Border.all(
            color: const Color(0xFF475569),
            width: isEmpty ? 0.5 : 1.5,
            style: isEmpty ? BorderStyle.solid : BorderStyle.solid,
          ),
          borderRadius: BorderRadius.circular(isEmpty ? 4 : 10),
        ),
        child: (slot.type == SlotType.docente || slot.type == SlotType.estudiante)
            ? Icon(
                Icons.monitor_outlined,
                color: palette.mutedForeground.withOpacity(0.5),
                size: 26,
              )
            : null,
      );
    }

    // Slot con equipo
    final equipo = slot.equipo!;
    final estadoBg = _getEstadoBackgroundColor(equipo.estado);
    final estadoBorder = _getEstadoBorderColor(equipo.estado);
    final estadoColor = _getEstadoColor(equipo.estado);

    final icon = slot.type == SlotType.proyector
        ? Icons.video_label
        : (equipo.rol == 'DOCENTE' ? Icons.person : Icons.computer);

    return GestureDetector(
      onTap: () {
        setState(() {
          _selectedEquipo = equipo;
        });
      },
      child: Container(
        width: cellSize,
        height: cellSize,
        decoration: BoxDecoration(
          color: estadoBg,
          border: Border.all(
            color: isHighlighted ? palette.primary : estadoBorder,
            width: isHighlighted ? 3 : 2.5,
          ),
          borderRadius: BorderRadius.circular(10),
          boxShadow: isHighlighted
              ? [
                  BoxShadow(
                    color: palette.primary.withOpacity(0.6),
                    blurRadius: 12,
                    spreadRadius: 2,
                  ),
                ]
              : [
                  BoxShadow(
                    color: Colors.black.withOpacity(0.15),
                    blurRadius: 4,
                    offset: const Offset(0, 2),
                  ),
                ],
        ),
        child: Stack(
          children: [
            Center(
              child: Icon(
                icon,
                color: estadoColor,
                size: 32,
              ),
            ),
            if (equipo.estado != 'ACTIVO')
              Positioned(
                top: 2,
                right: 2,
                child: Container(
                  padding: const EdgeInsets.all(3),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    shape: BoxShape.circle,
                    boxShadow: [
                      BoxShadow(
                        color: Colors.black.withOpacity(0.2),
                        blurRadius: 2,
                      ),
                    ],
                  ),
                  child: Icon(
                    Icons.warning_rounded,
                    color: Colors.red,
                    size: 14,
                  ),
                ),
              ),
            if (isHighlighted)
              Positioned(
                bottom: 4,
                right: 4,
                child: Container(
                  width: 10,
                  height: 10,
                  decoration: BoxDecoration(
                    color: palette.primary,
                    shape: BoxShape.circle,
                    border: Border.all(color: Colors.white, width: 1.5),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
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
                      SizedBox(height: 16),
                      Text(
                        'Error al cargar mapa',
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
                        onPressed: _loadLaboratorio,
                        icon: Icon(Icons.refresh),
                        label: const Text('Reintentar'),
                        style: FilledButton.styleFrom(
                          backgroundColor: palette.primary,
                          foregroundColor: palette.primaryForeground,
                        ),
                      ),
                    ],
                  ),
                )
              : _laboratorio == null
                  ? Center(
                      child: Text(
                        'Laboratorio no encontrado',
                        style: TextStyle(
                          color: palette.mutedForeground,
                          fontSize: 18,
                        ),
                      ),
                    )
                  : Stack(
                      children: [
                        SingleChildScrollView(
                          padding: const EdgeInsets.all(16),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              // Info del laboratorio
                              Card(
                                color: palette.secondary,
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                  side: BorderSide(
                                    color: palette.border,
                                    width: 1,
                                  ),
                                ),
                                child: Padding(
                                  padding: const EdgeInsets.all(16),
                                  child: Row(
                                    children: [
                                      Icon(
                                        Icons.map,
                                        color: palette.primary,
                                        size: 32,
                                      ),
                                      SizedBox(width: 12),
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              _laboratorio!.nombre,
                                              style: TextStyle(
                                                color: palette.foreground,
                                                fontSize: 18,
                                                fontWeight: FontWeight.bold,
                                              ),
                                            ),
                                            if (_laboratorio!.piso != null)
                                              Text(
                                                'Piso ${_laboratorio!.piso!.numero}',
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
                                ),
                              ),
                              SizedBox(height: 16),

                              // Leyenda
                              Card(
                                color: palette.secondary,
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                  side: BorderSide(
                                    color: palette.border,
                                    width: 1,
                                  ),
                                ),
                                child: Padding(
                                  padding: const EdgeInsets.all(16),
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        'Leyenda',
                                        style: TextStyle(
                                          color: palette.foreground,
                                          fontSize: 16,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                      SizedBox(height: 12),
                                      Wrap(
                                        spacing: 16,
                                        runSpacing: 8,
                                        children: [
                                          _buildLegendItem(palette, 
                                              'Activo', Colors.green),
                                          _buildLegendItem(palette, 
                                              'Inactivo', Colors.blue),
                                          _buildLegendItem(palette, 
                                              'Falla', Colors.red),
                                          _buildLegendItem(palette, 
                                              'Reparación', Colors.orange),
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                              SizedBox(height: 16),

                              // Mapa del laboratorio
                              Card(
                                color: palette.secondary,
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                  side: BorderSide(
                                    color: palette.border,
                                    width: 1,
                                  ),
                                ),
                                child: Padding(
                                  padding: const EdgeInsets.all(16),
                                  child: SizedBox(
                                    height: 400,
                                    child: InteractiveViewer(
                                      boundaryMargin: const EdgeInsets.all(100),
                                      minScale: 0.3,
                                      maxScale: 4.0,
                                      constrained: false,
                                      child: _buildLayoutGrid(palette),
                                    ),
                                  ),
                                ),
                              ),
                              SizedBox(height: 80),
                            ],
                          ),
                        ),

                        // Modal de detalles del equipo
                        if (_selectedEquipo != null)
                          Positioned.fill(
                            child: GestureDetector(
                              onTap: () {
                                setState(() {
                                  _selectedEquipo = null;
                                });
                              },
                              child: Container(
                                color: Colors.black.withOpacity(0.5),
                                child: Center(
                                  child: GestureDetector(
                                    onTap: () {}, // Prevenir cierre al tocar modal
                                    child: Card(
                                      margin: const EdgeInsets.all(24),
                                      color: palette.secondary,
                                      shape: RoundedRectangleBorder(
                                        borderRadius: BorderRadius.circular(16),
                                      ),
                                      child: Padding(
                                        padding: const EdgeInsets.all(20),
                                        child: Column(
                                          mainAxisSize: MainAxisSize.min,
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Row(
                                              children: [
                                                Container(
                                                  padding: const EdgeInsets.all(12),
                                                  decoration: BoxDecoration(
                                                    color: _getEstadoColor(
                                                            _selectedEquipo!.estado)
                                                        .withOpacity(0.2),
                                                    borderRadius:
                                                        BorderRadius.circular(12),
                                                  ),
                                                  child: Icon(
                                                    Icons.computer,
                                                    color: _getEstadoColor(
                                                        _selectedEquipo!.estado),
                                                    size: 32,
                                                  ),
                                                ),
                                                SizedBox(width: 16),
                                                Expanded(
                                                  child: Column(
                                                    crossAxisAlignment:
                                                        CrossAxisAlignment.start,
                                                    children: [
                                                      Text(
                                                        'Estado',
                                                        style: TextStyle(
                                                          color: palette.mutedForeground,
                                                          fontSize: 14,
                                                        ),
                                                      ),
                                                      Text(
                                                        _getEstadoDisplay(
                                                            _selectedEquipo!
                                                                .estado),
                                                        style: TextStyle(
                                                          color: _getEstadoColor(
                                                              _selectedEquipo!
                                                                  .estado),
                                                          fontSize: 20,
                                                          fontWeight:
                                                              FontWeight.bold,
                                                        ),
                                                      ),
                                                    ],
                                                  ),
                                                ),
                                                IconButton(
                                                  icon: Icon(
                                                    Icons.close,
                                                    color: palette.mutedForeground,
                                                  ),
                                                  onPressed: () {
                                                    setState(() {
                                                      _selectedEquipo = null;
                                                    });
                                                  },
                                                ),
                                              ],
                                            ),
                                            SizedBox(height: 16),
                                            Divider(
                                                color: palette.border),
                                            SizedBox(height: 16),
                                            _buildInfoRow(palette, 'Tipo',
                                                _selectedEquipo!.tipo, Icons.category),
                                            if (_selectedEquipo!.marca != null)
                                              _buildInfoRow(palette, 'Marca',
                                                  _selectedEquipo!.marca!, Icons.business),
                                            if (_selectedEquipo!.modelo != null)
                                              _buildInfoRow(palette, 
                                                  'Modelo',
                                                  _selectedEquipo!.modelo!,
                                                  Icons.inventory),
                                          ],
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
    );
  }

  Widget _buildLegendItem(
    AppColorPalette palette,
    String label,
    Color color,
  ) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 12,
          height: 12,
          decoration: BoxDecoration(
            color: color,
            shape: BoxShape.circle,
          ),
        ),
        SizedBox(width: 6),
        Text(
          label,
          style: TextStyle(
            color: palette.mutedForeground,
            fontSize: 12,
          ),
        ),
      ],
    );
  }

  Widget _buildInfoRow(
    AppColorPalette palette,
    String label,
    String value,
    IconData icon,
  ) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Row(
        children: [
          Icon(
            icon,
            color: palette.mutedForeground,
            size: 20,
          ),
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

  String _getEstadoDisplay(String estado) {
    switch (estado) {
      case 'ACTIVO':
        return 'Activo';
      case 'INACTIVO':
        return 'Inactivo';
      case 'FALLA_REPORTADA':
        return 'Falla Reportada';
      case 'EN_REPARACION':
        return 'En Reparación';
      case 'DADO_BAJA':
        return 'Dado de Baja';
      default:
        return estado;
    }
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

    // Aplanar todas las filas en una lista de slots
    final allSlots = <Slot>[];
    for (var row in _laboratorio!.layoutJson) {
      allSlots.addAll(row);
    }

    // Encontrar dimensiones del grid
    int maxX = 0;
    int maxY = 0;
    for (var slot in allSlots) {
      if (slot.x > maxX) maxX = slot.x;
      if (slot.y > maxY) maxY = slot.y;
    }

    // Tamaño de cada celda
    const double cellSize = 60.0;
    const double cellSpacing = 4.0;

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
}
