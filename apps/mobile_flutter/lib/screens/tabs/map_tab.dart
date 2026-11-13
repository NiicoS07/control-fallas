import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../services/api_service.dart';
import '../../services/realtime_service.dart';
import '../../models/laboratorio_model.dart';
import '../../theme/app_theme.dart';
import '../../widgets/animated_widgets.dart';
import '../lab_map_screen.dart';

class MapTab extends StatefulWidget {
  const MapTab({Key? key}) : super(key: key);

  @override
  State<MapTab> createState() => _MapTabState();
}

class _MapTabState extends State<MapTab> with AutomaticKeepAliveClientMixin {
  final ApiService _apiService = ApiService();
  List<Piso> _pisos = [];
  bool _isLoading = true;
  bool _isRefreshing = false;
  String? _error;
  int _cacheEpoch = 0;
  int _requestSequence = 0;
  static const String _cacheKey = 'map_pisos_cache';

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    _loadPisosWithCache();
    RealtimeService.instance.registerInvalidator('map', (
      queryKeys,
      dirtyAll,
    ) async {
      if (dirtyAll ||
          queryKeys.any(
            (key) =>
                key.contains(':map:') ||
                key.contains(':floor:') ||
                key.contains(':lab:') ||
                key.contains(':equipment:'),
          )) {
        await _refreshPisos();
      }
    });
    RealtimeService.instance.registerScope('map', 'map');
    RealtimeService.instance.registerCacheClearer('map', (isCurrent) async {
      _cacheEpoch++;
      _requestSequence++;
      final prefs = await SharedPreferences.getInstance();
      // Otra cuenta puede haber entrado mientras se esperaba a prefs: su
      // caché no es la de la sesión que se estaba cerrando.
      if (!isCurrent()) return;
      await prefs.remove(_cacheKey);
      if (mounted) setState(() => _pisos = []);
    });
  }

  @override
  void dispose() {
    RealtimeService.instance.unregisterInvalidator('map');
    RealtimeService.instance.unregisterScope('map');
    RealtimeService.instance.unregisterCacheClearer('map');
    super.dispose();
  }

  Future<void> _loadPisosWithCache() async {
    if (!mounted) return;

    // Cargar desde cache primero
    await _loadFromCache();

    // Luego cargar desde API
    await _loadPisos(showLoading: _pisos.isEmpty);
  }

  Future<void> _loadFromCache() async {
    final requestEpoch = _cacheEpoch;
    final requestSequence = ++_requestSequence;
    try {
      final prefs = await SharedPreferences.getInstance();
      final cachedData = prefs.getString(_cacheKey);

      if (cachedData != null) {
        final List<dynamic> jsonList = jsonDecode(cachedData);
        if (mounted &&
            requestEpoch == _cacheEpoch &&
            requestSequence == _requestSequence) {
          setState(() {
            _pisos = jsonList.map((json) => Piso.fromJson(json)).toList();
            _isLoading = false;
          });
        }
      }
    } catch (e) {
      // Silently fail if cache loading fails
    }
  }

  Future<void> _saveToCache(List<dynamic> data) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_cacheKey, jsonEncode(data));
    } catch (e) {
      // Silently fail if cache saving fails
    }
  }

  Future<void> _loadPisos({bool showLoading = true}) async {
    if (!mounted) return;
    final requestEpoch = _cacheEpoch;
    final requestSequence = ++_requestSequence;

    if (showLoading) {
      setState(() {
        _isLoading = true;
        _error = null;
      });
    }

    try {
      final response = await _apiService.getFloors();
      if (!mounted ||
          requestEpoch != _cacheEpoch ||
          requestSequence != _requestSequence) {
        return;
      }

      // Guardar en cache
      await _saveToCache(response);

      setState(() {
        _pisos = response.map((json) => Piso.fromJson(json)).toList();
        _isLoading = false;
        _isRefreshing = false;
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;

      setState(() {
        _error = e.toString();
        _isLoading = false;
        _isRefreshing = false;
      });
    }
  }

  Future<void> _refreshPisos() async {
    if (_isRefreshing || !mounted) return;

    setState(() {
      _isRefreshing = true;
    });

    await _loadPisos(showLoading: false);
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

  // Helper para obtener el estado del laboratorio/aula basado en equipos
  String _getLabEstado(Piso piso, int labId) {
    if (piso.laboratorios == null) return 'OK';

    final lab = piso.laboratorios!.firstWhere(
      (l) => l.id == labId,
      orElse: () => Laboratorio(id: -1, nombre: '', layoutJson: []),
    );

    if (lab.id == -1) return 'OK';

    // Extraer todos los equipos del laboratorio
    final equipos = lab.layoutJson
        .expand((row) => row)
        .where((slot) => slot.equipo != null)
        .map((slot) => slot.equipo!)
        .toList();

    if (equipos.isEmpty) return 'OK';

    // Prioridad de estados (igual que en web):
    // 1. Estados técnicos tienen prioridad
    if (equipos.any((e) => e.estadoTecnico == 'FALLA_REPORTADA')) {
      return 'FALLA_REPORTADA';
    }
    if (equipos.any((e) => e.estadoTecnico == 'EN_REPARACION')) {
      return 'EN_REPARACION';
    }
    if (equipos.any((e) => e.estadoTecnico == 'REPARADO')) {
      return 'REPARADO';
    }

    // 2. Estados operativos
    if (equipos.any((e) => e.estadoOperativo == 'DADO_BAJA')) {
      return 'DADO_BAJA';
    }
    if (equipos.any((e) => e.estadoOperativo == 'INACTIVO')) {
      return 'INACTIVO';
    }

    return 'OK';
  }

  // Helper para obtener colores según estado (igual que web)
  MapEstadoColors _getEstadoColors(String estado) {
    switch (estado) {
      case 'FALLA_REPORTADA':
        return MapEstadoColors(
          background: Colors.red.shade50,
          border: Colors.red.shade300,
          text: Colors.red.shade900,
          badgeBg: Colors.red.shade600,
        );
      case 'EN_REPARACION':
        return MapEstadoColors(
          background: Colors.amber.shade50,
          border: Colors.amber.shade300,
          text: Colors.amber.shade900,
          badgeBg: Colors.amber.shade600,
        );
      case 'REPARADO':
        return MapEstadoColors(
          background: Colors.teal.shade50,
          border: Colors.teal.shade300,
          text: Colors.teal.shade900,
          badgeBg: Colors.teal.shade600,
        );
      case 'INACTIVO':
        return MapEstadoColors(
          background: Colors.blue.shade50,
          border: Colors.blue.shade300,
          text: Colors.blue.shade900,
          badgeBg: Colors.blue.shade600,
        );
      case 'DADO_BAJA':
        return MapEstadoColors(
          background: Colors.grey.shade600,
          border: Colors.grey.shade700,
          text: Colors.white,
          badgeBg: Colors.grey.shade800,
        );
      default: // OK
        return MapEstadoColors(
          background: Colors.green.shade50,
          border: Colors.green.shade300,
          text: Colors.green.shade900,
          badgeBg: Colors.green.shade600,
        );
    }
  }

  // Navegar al detalle del laboratorio/aula
  void _navigateToLab(int id, String tipo) {
    Navigator.of(context).push(
      MaterialPageRoute(
        // Un piso de aulas lleva ids de aula: el plano se pide a la ruta de
        // aulas, no a la de laboratorios.
        builder: (_) => LabMapScreen(laboratorioId: id, esAula: tipo == 'AULA'),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    super.build(context); // Required for AutomaticKeepAliveClientMixin
    final palette = context.palette;
    final textTheme = Theme.of(context).textTheme;

    if (_isLoading) {
      return Center(
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            SpinKitFadingCube(color: palette.primary, size: 50.0),
            SizedBox(height: 20),
            Text(
              'Cargando mapa de laboratorios...',
              style: TextStyle(color: palette.mutedForeground, fontSize: 14),
            ),
          ],
        ),
      );
    }

    if (_error != null) {
      return RefreshIndicator(
        onRefresh: () => _loadPisos(showLoading: false),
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
          ))],
        ),
      );
    }

    if (_pisos.isEmpty) {
      return RefreshIndicator(
        onRefresh: () => _loadPisos(showLoading: false),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [SizedBox(height: MediaQuery.sizeOf(context).height * 0.72, child: Center(
            child: Text(
              'No hay pisos registrados',
              style: textTheme.bodyLarge?.copyWith(color: palette.mutedForeground),
            ),
          ))],
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: () => _loadPisos(showLoading: false),
      color: palette.primary,
      backgroundColor: palette.background,
      child: Stack(
        children: [
          ListView.builder(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.all(16),
            itemCount: _pisos.length,
            itemBuilder: (context, index) {
              return FadeInWidget(
                delay: Duration(milliseconds: index * 30),
                child: _buildPisoCard(_pisos[index], palette),
              );
            },
          ),
          // Indicador de actualización en tiempo real
          if (_isRefreshing)
            Positioned(
              top: 0,
              left: 0,
              right: 0,
              child: SizedBox(
                height: 3,
                child: LinearProgressIndicator(
                  backgroundColor: Colors.transparent,
                  valueColor: AlwaysStoppedAnimation(palette.primary),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildPisoCard(Piso piso, AppColorPalette palette) {
    // Contar laboratorios/aulas
    final count = piso.layoutJson
        .expand((row) => row)
        .where((c) => _getAssignedId(piso, c) != null)
        .length;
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
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        piso.nombre,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.inter(
                          fontSize: 18,
                          fontWeight: FontWeight.bold,
                          color: palette.foreground,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        '$count $label disponibles',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 13,
                          color: palette.mutedForeground,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 12),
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

    // Tamaño de celda más grande (como web)
    final screenWidth = MediaQuery.of(context).size.width - 80;
    final columns = maxX + 1;

    double cellSize = (screenWidth / columns) - 8;
    if (cellSize > 72) cellSize = 72; // Más grande que antes (era 50)
    if (cellSize < 50) cellSize = 50; // Mínimo más grande (era 30)

    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: piso.layoutJson.map((row) {
          return Row(
            children: row.map((cell) {
              return Padding(
                padding: const EdgeInsets.all(4), // Más espaciado (era 2)
                child: _buildCell(piso, cell, palette, cellSize),
              );
            }).toList(),
          );
        }).toList(),
      ),
    );
  }

  Widget _buildCell(
    Piso piso,
    Casilla cell,
    AppColorPalette palette,
    double size,
  ) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    if (cell.bloqueado) {
      return Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: isDark ? Colors.grey.shade800 : Colors.grey.shade600,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(
            color: isDark ? Colors.grey.shade700 : Colors.grey.shade500,
            width: 1,
          ),
        ),
        child: Center(
          child: Text(
            cell.label ?? 'Bloqueado',
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: size * 0.2,
              color: Colors.white,
              fontWeight: FontWeight.w500,
            ),
          ),
        ),
      );
    }

    final assignedId = _getAssignedId(piso, cell);

    // Celda vacía (mostrar como en web)
    if (assignedId == null) {
      return Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: Colors.transparent,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(
            color: isDark ? Colors.grey.shade800 : Colors.grey.shade300,
            width: 1,
          ),
        ),
      );
    }

    // Obtener el número del laboratorio
    final lab = piso.laboratorios?.firstWhere(
      (l) => l.id == assignedId,
      orElse: () => Laboratorio(id: -1, nombre: '', layoutJson: []),
    );

    // Obtener el número para mostrar
    String numero = '';
    if (lab != null && lab.id != -1 && lab.numero != null) {
      numero = lab.numero!;
    } else {
      final name = _getDisplayName(piso, cell);
      final numMatch = RegExp(r'\d+').firstMatch(name);
      if (numMatch != null) {
        numero = numMatch.group(0)!;
      }
    }

    // Obtener estado y colores (igual que web)
    final estado = _getLabEstado(piso, assignedId);
    final colors = _getEstadoColors(estado);

    return InkWell(
      onTap: () => _navigateToLab(assignedId, piso.tipo),
      borderRadius: BorderRadius.circular(8),
      child: AnimatedContainer(
        duration: Duration(milliseconds: 300),
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: colors.background,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: colors.border, width: 1.5),
        ),
        child: Stack(
          children: [
            // Texto en dos líneas: "Lab" + número
            Center(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 3, vertical: 4),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Text(
                      'Lab',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: size * 0.18,
                        fontWeight: FontWeight.w600,
                        color: colors.text,
                        height: 1.0,
                      ),
                      maxLines: 1,
                    ),
                    SizedBox(height: 2),
                    Text(
                      numero,
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: size * 0.19,
                        fontWeight: FontWeight.bold,
                        color: colors.text,
                        height: 1.0,
                      ),
                      maxLines: 1,
                    ),
                  ],
                ),
              ),
            ),
            // Badge de estado (si no es OK)
            if (estado != 'OK')
              Positioned(
                top: 2,
                right: 2,
                child: Container(
                  width: 6,
                  height: 6,
                  decoration: BoxDecoration(
                    color: colors.badgeBg,
                    shape: BoxShape.circle,
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

// Helper class para colores de estado
class MapEstadoColors {
  final Color background;
  final Color border;
  final Color text;
  final Color badgeBg;

  MapEstadoColors({
    required this.background,
    required this.border,
    required this.text,
    required this.badgeBg,
  });
}
