import 'package:flutter/material.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';
import 'package:google_fonts/google_fonts.dart';
import '../../services/api_service.dart';
import '../../models/laboratorio_model.dart';
import '../../theme/app_theme.dart';
import '../lab_map_screen.dart';

class MapTab extends StatefulWidget {
  const MapTab({Key? key}) : super(key: key);

  @override
  State<MapTab> createState() => _MapTabState();
}

class _MapTabState extends State<MapTab> {
  final ApiService _apiService = ApiService();
  List<Piso> _pisos = [];
  bool _isLoading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadPisos();
  }

  Future<void> _loadPisos() async {
    if (!mounted) return;

    setState(() {
      _isLoading = true;
      _error = null;
    });

    try {
      final response = await _apiService.getFloors();
      if (!mounted) return;

      setState(() {
        _pisos = response.map((json) => Piso.fromJson(json)).toList();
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

  // Helper para obtener el ID asignado a una casilla
  int? _getAssignedId(Piso piso, Casilla casilla) {
    if (piso.tipo == 'AULA') {
      return casilla.salaId ?? casilla.labId;
    } else {
      return casilla.labId ?? casilla.salaId;
    }
  }

  // Helper para obtener el nombre a mostrar
  String _getDisplayName(Piso piso, Casilla casilla) {
    // Intentar buscar el nombre actualizado en la lista de laboratorios
    final id = _getAssignedId(piso, casilla);
    if (id != null && piso.laboratorios != null) {
      final lab = piso.laboratorios!.firstWhere(
        (l) => l.id == id,
        orElse: () => Laboratorio(id: -1, nombre: '', layoutJson: []),
      );
      if (lab.id != -1) return lab.nombre;
    }
    
    return casilla.salaNombre ?? casilla.label ?? '';
  }

  // Navegar al detalle del laboratorio/aula
  void _navigateToLab(int id, String tipo) {
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => LabMapScreen(laboratorioId: id),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final textTheme = Theme.of(context).textTheme;

    if (_isLoading) {
      return Center(
        child: SpinKitFadingCircle(
          color: palette.primary,
          size: 50.0,
        ),
      );
    }

    if (_error != null) {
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
              child: Icon(Icons.error_outline, color: palette.destructive, size: 40),
            ),
            const SizedBox(height: 16),
            Text(
              'Error al cargar mapa',
              style: textTheme.titleMedium?.copyWith(
                color: palette.foreground,
                fontWeight: FontWeight.bold,
              ),
            ),
            const SizedBox(height: 8),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 40),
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
              onPressed: _loadPisos,
              icon: const Icon(Icons.refresh),
              label: const Text('Reintentar'),
            ),
          ],
        ),
      );
    }

    if (_pisos.isEmpty) {
      return Center(
        child: Text(
          'No hay pisos registrados',
          style: textTheme.bodyLarge?.copyWith(
            color: palette.mutedForeground,
          ),
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: _loadPisos,
      color: palette.primary,
      backgroundColor: palette.background,
      child: ListView.builder(
        padding: const EdgeInsets.all(16),
        itemCount: _pisos.length,
        itemBuilder: (context, index) {
          return _buildPisoCard(_pisos[index], palette);
        },
      ),
    );
  }

  Widget _buildPisoCard(Piso piso, AppColorPalette palette) {
    // Contar laboratorios/aulas
    final count = piso.layoutJson.expand((row) => row).where((c) => _getAssignedId(piso, c) != null).length;
    final label = piso.tipo == 'LABORATORIO' 
        ? (count == 1 ? 'laboratorio' : 'laboratorios')
        : (count == 1 ? 'aula' : 'aulas');

    return Card(
      margin: const EdgeInsets.only(bottom: 24),
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      piso.nombre,
                      style: GoogleFonts.inter(
                        fontSize: 18,
                        fontWeight: FontWeight.bold,
                        color: palette.foreground,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '$count $label disponibles',
                      style: TextStyle(
                        fontSize: 13,
                        color: palette.mutedForeground,
                      ),
                    ),
                  ],
                ),
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: palette.secondary,
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Icon(
                    Icons.layers_outlined,
                    color: palette.foreground,
                    size: 20,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 20),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: palette.secondary.withOpacity(0.5),
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: palette.border.withOpacity(0.5)),
              ),
              child: _buildLayoutGrid(piso, palette),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildLayoutGrid(Piso piso, AppColorPalette palette) {
    if (piso.layoutJson.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Text(
            'Sin layout definido',
            style: TextStyle(color: palette.mutedForeground),
          ),
        ),
      );
    }

    // Encontrar dimensiones
    int maxX = 0;
    int maxY = 0;
    for (var row in piso.layoutJson) {
      for (var cell in row) {
        if ((cell.x ?? 0) > maxX) maxX = cell.x ?? 0;
        if ((cell.y ?? 0) > maxY) maxY = cell.y ?? 0;
      }
    }

    // Tamaño de celda adaptable
    final screenWidth = MediaQuery.of(context).size.width - 104; // Padding adjustments
    final columns = maxX + 1;
    
    double cellSize = (screenWidth / columns) - 4;
    if (cellSize > 50) cellSize = 50;
    if (cellSize < 30) cellSize = 30;

    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: piso.layoutJson.map((row) {
          return Row(
            children: row.map((cell) {
              return Padding(
                padding: const EdgeInsets.all(2),
                child: _buildCell(piso, cell, palette, cellSize),
              );
            }).toList(),
          );
        }).toList(),
      ),
    );
  }

  Widget _buildCell(Piso piso, Casilla cell, AppColorPalette palette, double size) {
    if (cell.bloqueado) {
      return Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: palette.muted.withOpacity(0.5),
          borderRadius: BorderRadius.circular(6),
        ),
        child: Center(
          child: Text(
            cell.label ?? '',
            style: TextStyle(
              fontSize: size * 0.3,
              color: palette.mutedForeground,
              fontWeight: FontWeight.bold,
            ),
          ),
        ),
      );
    }

    final assignedId = _getAssignedId(piso, cell);
    
    if (assignedId == null) {
      return Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: Colors.transparent,
          borderRadius: BorderRadius.circular(6),
        ),
      );
    }

    final name = _getDisplayName(piso, cell);
    final parts = name.split(' ');
    final shortName = parts.length > 1 ? '${parts[0]}\n${parts[1]}' : name;

    // Modern Lab Style
    return InkWell(
      onTap: () => _navigateToLab(assignedId, piso.tipo),
      borderRadius: BorderRadius.circular(8),
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: palette.card,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: palette.primary.withOpacity(0.2), width: 1.5),
          boxShadow: [
            BoxShadow(
              color: palette.primary.withOpacity(0.05),
              blurRadius: 4,
              offset: const Offset(0, 2),
            ),
          ],
        ),
        child: Center(
          child: Text(
            shortName,
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: size * 0.25,
              fontWeight: FontWeight.bold,
              color: palette.foreground,
              height: 1.1,
            ),
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
          ),
        ),
      ),
    );
  }
}
