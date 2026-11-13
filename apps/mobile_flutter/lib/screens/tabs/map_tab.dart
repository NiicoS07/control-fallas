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
            _buildLayoutGrid(piso, labIds.toSet(), label, palette, tickets),
        ],
      ),
    );
  }

  Widget _buildLayoutGrid(
    Piso piso,
    Set<int> assignedIds,
    String label,
    AppColorPalette palette,
    List<Ticket> tickets,
  ) {
    final rows = piso.layoutJson
        .map((row) => row.where((cell) {
          final id = _getAssignedId(piso, cell);
          return id != null && assignedIds.contains(id);
        }).toList())
        .where((row) => row.isNotEmpty);
    return Column(
      children: [
        for (final row in rows)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Row(
              children: [
                for (final cell in row)
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 4),
                      child: _buildLabCell(piso, cell, label, palette, tickets),
                    ),
                  ),
              ],
            ),
          ),
      ],
    );
  }

  Widget _buildLabCell(
    Piso piso,
    Casilla cell,
    String label,
    AppColorPalette palette,
    List<Ticket> tickets,
  ) {
    final id = _getAssignedId(piso, cell)!;
    final name = _getDisplayName(piso, cell);
    Laboratorio? lab;
    for (final item in piso.laboratorios ?? const <Laboratorio>[]) {
      if (item.id == id) {
        lab = item;
        break;
      }
    }
    final technicalStates = lab?.layoutJson.expand((row) => row)
        .map((slot) => slot.equipo?.estadoTecnico)
        .whereType<String>()
        .toList() ?? const <String>[];
    final isFailure = tickets.any((ticket) =>
        !ticket.mantencionProgramada &&
        ticket.tipo == 'FALLA' &&
        !estadosTicketTerminales.contains(ticket.estado) &&
        (piso.tipo == 'AULA' ? ticket.aulaId == id : ticket.laboratorioId == id));
    final openTicketCount = tickets.where((ticket) =>
        !ticket.mantencionProgramada &&
        !estadosTicketTerminales.contains(ticket.estado) &&
        (piso.tipo == 'AULA' ? ticket.aulaId == id : ticket.laboratorioId == id)).length;
    final hasRepair = technicalStates.contains('EN_REPARACION');
    final isRepaired = technicalStates.contains('REPARADO');
    final stateColor = isFailure
        ? palette.destructive
        : hasRepair
            ? const Color(0xFFF59E0B)
            : isRepaired
                ? const Color(0xFF22C55E)
                : const Color(0xFF22C55E);
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final fill = isFailure
        ? palette.destructive.withValues(alpha: .12)
        : isDark
            ? palette.card
            : const Color(0xFFF0FDF4);
    final shortName = name.isEmpty ? '$label $id' : name;
    return Semantics(
      button: true,
      label: '$shortName${isFailure ? ', con falla activa' : ', operativo'}${openTicketCount > 0 ? ', $openTicketCount tickets abiertos' : ''}',
      child: Material(
        color: fill,
        borderRadius: BorderRadius.circular(22),
        child: InkWell(
          onTap: () => _navigateToLab(id, piso.tipo),
          borderRadius: BorderRadius.circular(22),
          child: Container(
            height: 62,
            alignment: Alignment.center,
            padding: const EdgeInsets.symmetric(horizontal: 6),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(22),
              border: Border.all(color: stateColor.withValues(alpha: .25)),
            ),
            child: Stack(
              children: [
                Center(child: Text(
                  shortName,
                  textAlign: TextAlign.center,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.labelMedium?.copyWith(
                    color: isFailure ? palette.destructive : palette.foreground,
                    fontWeight: FontWeight.w600,
                  ),
                )),
                if (openTicketCount > 0)
                  Positioned(
                    top: 5,
                    right: 7,
                    child: Container(
                      constraints: const BoxConstraints(minWidth: 16, minHeight: 16),
                      alignment: Alignment.center,
                      padding: const EdgeInsets.symmetric(horizontal: 4),
                      decoration: BoxDecoration(color: isFailure ? palette.destructive : palette.mutedForeground, shape: BoxShape.circle),
                      child: Text('$openTicketCount', style: TextStyle(fontSize: 9, color: palette.primaryForeground, fontWeight: FontWeight.w700)),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

}
