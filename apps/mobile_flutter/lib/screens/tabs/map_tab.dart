import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../services/api_service.dart';
import '../../services/realtime_service.dart';
import '../../models/laboratorio_model.dart';
import '../../models/ticket_model.dart';
import '../../providers/tickets_provider.dart';
import '../../theme/app_theme.dart';
import '../../utils/estado_presentacion.dart';
import '../../widgets/animated_widgets.dart';
import '../../widgets/map_skeleton.dart';
import '../lab_map_screen.dart';

class MapTab extends StatefulWidget {
  final ApiService? apiService;
  const MapTab({Key? key, this.apiService}) : super(key: key);

  @override
  State<MapTab> createState() => _MapTabState();
}

class _MapTabState extends State<MapTab> with AutomaticKeepAliveClientMixin {
  late final ApiService _apiService = widget.apiService ?? ApiService();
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
    final cachedTickets = context.watch<TicketsProvider?>()?.tickets ?? const <Ticket>[];

    if (_isLoading) {
      return ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(8),
        children: const [MapSkeleton(mostrarPisos: true, filas: 3, columnas: 6)],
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
                child: _buildPisoSection(_pisos[index], palette, cachedTickets),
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

  Widget _buildPisoSection(
    Piso piso,
    AppColorPalette palette,
    List<Ticket> tickets,
  ) {
    final labIds = piso.layoutJson
        .expand((row) => row)
        .map((cell) => _getAssignedId(piso, cell))
        .whereType<int>()
        .toSet()
        .toList();
    final label = piso.tipo == 'LABORATORIO' ? 'laboratorio' : 'aula';
    final plural = piso.tipo == 'LABORATORIO' ? 'laboratorios' : 'aulas';

    return Padding(
      padding: const EdgeInsets.only(bottom: 22),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 0, 4, 10),
            child: Row(
              children: [
                Text(
                  piso.nombre,
                  style: Theme.of(context).textTheme.titleSmall?.copyWith(
                    color: palette.foreground,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    '${labIds.length} ${labIds.length == 1 ? label : plural} disponibles',
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: palette.mutedForeground,
                    ),
                  ),
                ),
              ],
            ),
          ),
          if (labIds.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
              child: Text('Sin $plural registrados', style: TextStyle(color: palette.mutedForeground)),
            )
          else
            ...labIds.map((id) => _buildLaboratorioRow(piso, id, label, palette, tickets)),
        ],
      ),
    );
  }

  Widget _buildLaboratorioRow(
    Piso piso,
    int labId,
    String label,
    AppColorPalette palette,
    List<Ticket> tickets,
  ) {
    final casilla = piso.layoutJson.expand((row) => row).firstWhere(
      (cell) => _getAssignedId(piso, cell) == labId,
    );
    final name = _getDisplayName(piso, casilla);
    Laboratorio? laboratorio;
    for (final item in piso.laboratorios ?? const <Laboratorio>[]) {
      if (item.id == labId) {
        laboratorio = item;
        break;
      }
    }
    final equipmentCount = laboratorio?.layoutJson
            .expand((row) => row)
            .where((slot) => slot.equipo != null)
            .length ??
        0;
    final openTickets = tickets.where((ticket) {
      final sameSpace = piso.tipo == 'AULA'
          ? ticket.aulaId == labId
          : ticket.laboratorioId == labId;
      return sameSpace &&
          !ticket.mantencionProgramada &&
          !estadosTicketTerminales.contains(ticket.estado);
    }).toList();
    final hasActiveFailure = openTickets.any((ticket) => ticket.tipo == 'FALLA');
    final indicatorColor = hasActiveFailure ? palette.destructive : palette.mutedForeground;

    return Card(
      color: palette.card,
      elevation: 0,
      margin: const EdgeInsets.only(bottom: 8),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => _navigateToLab(labId, piso.tipo),
        borderRadius: BorderRadius.circular(24),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      name.isEmpty ? '$label $labId' : name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: palette.foreground,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      '$equipmentCount equipo${equipmentCount == 1 ? '' : 's'}',
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: palette.mutedForeground,
                      ),
                    ),
                  ],
                ),
              ),
              if (openTickets.isNotEmpty) ...[
                const SizedBox(width: 8),
                Semantics(
                  label: '${openTickets.length} tickets abiertos${hasActiveFailure ? ', incluye fallas' : ''}',
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(width: 7, height: 7, decoration: BoxDecoration(color: indicatorColor, shape: BoxShape.circle)),
                      const SizedBox(width: 5),
                      Text('${openTickets.length}', style: Theme.of(context).textTheme.labelMedium?.copyWith(color: indicatorColor, fontWeight: FontWeight.w600)),
                    ],
                  ),
                ),
              ],
              const SizedBox(width: 6),
              Icon(Icons.chevron_right, color: palette.mutedForeground, size: 20),
            ],
          ),
        ),
      ),
    );
  }

}
