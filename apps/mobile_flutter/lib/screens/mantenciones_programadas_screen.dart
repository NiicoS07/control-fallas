import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/ticket_model.dart';
import '../providers/auth_provider.dart';
import '../providers/tickets_provider.dart';
import '../services/api_service.dart';
import '../services/realtime_service.dart';
import '../theme/app_theme.dart';
import '../theme/app_spacing.dart';
import '../utils/estado_presentacion.dart';
import '../utils/ticket_novelty_store.dart';
import '../widgets/active_filter_chip.dart';
import '../widgets/filter_sheet_content.dart';
import '../widgets/search_filter_row.dart';
import 'mantencion_detail_screen.dart';

class MantencionesProgramadasScreen extends StatefulWidget {
  final ApiService? api;
  final bool embedded;
  final TicketNoveltyStore? novelties;

  const MantencionesProgramadasScreen({
    super.key,
    this.api,
    this.embedded = false,
    this.novelties,
  });

  @override
  State<MantencionesProgramadasScreen> createState() =>
      _MantencionesProgramadasScreenState();
}

class _MantencionesProgramadasScreenState
    extends State<MantencionesProgramadasScreen> {
  late final ApiService _api = widget.api ?? ApiService();
  final String _realtimeKey =
      'mantenciones-programadas-screen-${DateTime.now().microsecondsSinceEpoch}';
  final TextEditingController _searchController = TextEditingController();
  String _searchQuery = '';
  List<_Programada> _mantenciones = [];
  bool _cargando = true;
  String? _error;
  String? _periodo;
  int? _laboratorioId;
  bool _soloMias = false;
  String _estadoFiltro = 'Todos';
  bool _cerradasExpandidas = false;
  int _secuencia = 0;

  @override
  void initState() {
    super.initState();
    RealtimeService.instance.registerInvalidator(_realtimeKey, (
      keys,
      dirty,
    ) async {
      if (dirty || keys.any((key) => key.contains('ticket'))) {
        await _cargar();
      }
    });
    RealtimeService.instance.registerScope(_realtimeKey, 'tickets');
    unawaited(_cargar());
  }

  @override
  void dispose() {
    _secuencia++;
    _searchController.dispose();
    RealtimeService.instance.unregisterInvalidator(_realtimeKey);
    RealtimeService.instance.unregisterScope(_realtimeKey);
    super.dispose();
  }

  Future<void> _cargar() async {
    final secuencia = ++_secuencia;
    if (_mantenciones.isEmpty) setState(() => _cargando = true);
    try {
      final rows = await _api.getMantencionesProgramadas();
      if (!mounted || secuencia != _secuencia) return;
      setState(() {
        _mantenciones = rows
            .whereType<Map>()
            .map((row) => _Programada.fromJson(Map<String, dynamic>.from(row)))
            .toList();
        _error = null;
      });
    } catch (error) {
      if (!mounted || secuencia != _secuencia) return;
      setState(() => _error = error.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted && secuencia == _secuencia) {
        setState(() => _cargando = false);
      }
    }
  }

  List<_Programada> _visibles(String? userId) => _mantenciones
      .map((row) {
        final cached = context.read<TicketsProvider?>()?.ticketById(
          row.ticket.id,
        );
        return cached == null ? row : row.withTicket(cached);
      })
      .where((row) {
        final estado = row.ticket.estado.toUpperCase();
        final coincideEstado = switch (_estadoFiltro) {
          'Sin tomar' => estado == 'PENDIENTE',
          'En curso' => estado == 'EN_REVISION',
          'Completas' => estado == 'CERRADO',
          'Canceladas' => estado == 'CANCELADO',
          _ => true,
        };
        final query = _searchQuery.trim().toLowerCase();
        final coincideBusqueda =
            query.isEmpty ||
            row.ticket.titulo.toLowerCase().contains(query) ||
            (row.laboratorioNombre ?? '').toLowerCase().contains(query) ||
            (row.periodo ?? '').toLowerCase().contains(query);
        return coincideBusqueda &&
            coincideEstado &&
            (_periodo == null || row.periodo == _periodo) &&
            (_laboratorioId == null || row.laboratorioId == _laboratorioId) &&
            (!_soloMias || row.ticket.participa(userId));
      })
      .toList();

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    context.watch<TicketsProvider?>();
    final userId = context.watch<AuthProvider>().user?.id;
    final laboratorios = <int, String>{};
    for (final row in _mantenciones) {
      if (row.laboratorioId != null && row.laboratorioNombre != null) {
        laboratorios[row.laboratorioId!] = row.laboratorioNombre!;
      }
    }
    final visibles = _visibles(userId);
    final soloCerradas =
        _estadoFiltro == 'Completas' || _estadoFiltro == 'Canceladas';
    final abiertas = soloCerradas
        ? <_Programada>[]
        : visibles.where((row) => esTicketAbierto(row.ticket.estado)).toList();
    final cerradas = soloCerradas
        ? visibles
        : visibles.where((row) => esTicketCerrado(row.ticket.estado)).toList();

    return Scaffold(
      backgroundColor: palette.background,
      appBar: widget.embedded
          ? null
          : AppBar(
              title: const Text('Mantenciones programadas'),
              backgroundColor: palette.background,
              surfaceTintColor: Colors.transparent,
            ),
      body: RefreshIndicator(
        onRefresh: _cargar,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            SearchFilterRow(
              controller: _searchController,
              hintText: 'Buscar mantenciones...',
              query: _searchQuery,
              onQueryChanged: (value) => setState(() => _searchQuery = value),
              activeFilterCount: _activeFilterCount,
              onFiltersTap: () => _openFiltersSheet(palette),
            ),
            const SizedBox(height: AppSpacing.section),
            if (_hasActiveFilters)
              Padding(
                padding: const EdgeInsets.only(bottom: AppSpacing.section),
                child: Wrap(
                  spacing: 7,
                  runSpacing: 4,
                  children: [
                    if (_periodo != null)
                      ActiveFilterChip(
                        label: _periodo!,
                        onRemove: () => setState(() => _periodo = null),
                      ),
                    if (_laboratorioId != null)
                      ActiveFilterChip(
                        label: laboratorios[_laboratorioId] ?? 'Laboratorio',
                        onRemove: () => setState(() => _laboratorioId = null),
                      ),
                    if (_soloMias)
                      ActiveFilterChip(
                        label: 'Solo las que tomé',
                        onRemove: () => setState(() => _soloMias = false),
                      ),
                    if (_estadoFiltro != 'Todos')
                      ActiveFilterChip(
                        label: _estadoFiltro,
                        onRemove: () => setState(() {
                          _estadoFiltro = 'Todos';
                          _cerradasExpandidas = false;
                        }),
                      ),
                  ],
                ),
              ),
            if (_cargando && _mantenciones.isEmpty)
              const _MantencionesSkeleton()
            else if (_error != null && _mantenciones.isEmpty)
              _buildError(palette)
            else if (visibles.isEmpty)
              _buildEmpty(palette)
            else ...[
              for (final row in abiertas) _programadaCard(row, userId),
              if (cerradas.isNotEmpty && !soloCerradas) ...[
                if (abiertas.isNotEmpty)
                  const SizedBox(height: AppSpacing.section),
                _closedHeader(cerradas.length, palette),
                AnimatedSize(
                  duration: Duration(
                    milliseconds: MediaQuery.disableAnimationsOf(context)
                        ? 0
                        : 180,
                  ),
                  curve: Curves.easeInOut,
                  alignment: Alignment.topCenter,
                  child: _cerradasExpandidas
                      ? Column(
                          children: [
                            for (final row in cerradas)
                              _programadaCard(row, userId),
                          ],
                        )
                      : const SizedBox(width: double.infinity),
                ),
              ],
              if (soloCerradas)
                for (final row in cerradas) _programadaCard(row, userId),
            ],
            if (_error != null && _mantenciones.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: TextButton.icon(
                  onPressed: _cargar,
                  icon: const Icon(Icons.refresh),
                  label: const Text('No se pudo actualizar. Reintentar'),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _programadaCard(_Programada row, String? userId) => _ProgramadaCard(
    row: row,
    userId: userId,
    highlighted:
        widget.novelties?.contains(2, 'programadas', row.ticket.id) ?? false,
    onTap: () => Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => MantencionDetailScreen(ticket: row.ticket),
      ),
    ),
  );

  Widget _closedHeader(int count, AppColorPalette palette) => Semantics(
    button: true,
    expanded: _cerradasExpandidas,
    label: 'Cerradas · $count',
    child: Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: () => setState(() => _cerradasExpandidas = !_cerradasExpandidas),
        child: Container(
          height: 48,
          margin: const EdgeInsets.only(top: 4),
          padding: const EdgeInsets.symmetric(horizontal: 8),
          decoration: BoxDecoration(
            border: Border(top: BorderSide(color: palette.border)),
          ),
          child: Row(
            children: [
              Text(
                'Cerradas · $count',
                style: TextStyle(color: palette.mutedForeground),
              ),
              const Spacer(),
              AnimatedRotation(
                turns: _cerradasExpandidas ? 0.25 : 0,
                duration: Duration(
                  milliseconds: MediaQuery.disableAnimationsOf(context)
                      ? 0
                      : 180,
                ),
                child: Icon(
                  Icons.chevron_right,
                  color: palette.mutedForeground,
                ),
              ),
            ],
          ),
        ),
      ),
    ),
  );

  bool get _hasActiveFilters =>
      _periodo != null ||
      _laboratorioId != null ||
      _soloMias ||
      _estadoFiltro != 'Todos';

  int get _activeFilterCount =>
      (_periodo == null ? 0 : 1) +
      (_laboratorioId == null ? 0 : 1) +
      (_soloMias ? 1 : 0) +
      (_estadoFiltro == 'Todos' ? 0 : 1);

  Future<void> _openFiltersSheet(AppColorPalette palette) async {
    var periodo = _periodo;
    var laboratorioId = _laboratorioId;
    var soloMias = _soloMias;
    var estado = _estadoFiltro;
    final periodos =
        _mantenciones
            .map((row) => row.periodo)
            .whereType<String>()
            .where((value) => value.isNotEmpty)
            .toSet()
            .toList()
          ..sort();
    final laboratorios = <int, String>{};
    for (final row in _mantenciones) {
      if (row.laboratorioId != null && row.laboratorioNombre != null) {
        laboratorios[row.laboratorioId!] = row.laboratorioNombre!;
      }
    }
    final aplicar = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      backgroundColor: palette.background,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (sheetContext) => StatefulBuilder(
        builder: (context, updateSheet) {
          Widget section(String title, Widget child) => Padding(
            padding: const EdgeInsets.only(bottom: 18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: Theme.of(context).textTheme.titleSmall?.copyWith(
                    color: palette.mutedForeground,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 9),
                child,
              ],
            ),
          );
          Widget selectChip(String label, bool selected, VoidCallback onTap) =>
              ChoiceChip(
                label: Text(label),
                selected: selected,
                onSelected: (_) => updateSheet(onTap),
                backgroundColor: palette.card,
                selectedColor: palette.primary.withValues(alpha: .18),
                side: BorderSide(
                  color: selected ? palette.primary : palette.border,
                ),
              );
          return FilterSheetContent(
            title: 'Filtros',
            onClear: () => Navigator.pop(sheetContext, false),
            onApply: () => Navigator.pop(sheetContext, true),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                section(
                  'Período',
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      selectChip(
                        'Todos',
                        periodo == null,
                        () => periodo = null,
                      ),
                      for (final value in periodos)
                        selectChip(
                          value,
                          periodo == value,
                          () => periodo = value,
                        ),
                    ],
                  ),
                ),
                section(
                  'Laboratorio',
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      selectChip(
                        'Todos',
                        laboratorioId == null,
                        () => laboratorioId = null,
                      ),
                      for (final entry in laboratorios.entries)
                        selectChip(
                          entry.value,
                          laboratorioId == entry.key,
                          () => laboratorioId = entry.key,
                        ),
                    ],
                  ),
                ),
                SwitchListTile.adaptive(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Solo las que tomé'),
                  value: soloMias,
                  onChanged: (value) => updateSheet(() => soloMias = value),
                ),
                section(
                  'Estado',
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      for (final value in [
                        'Todos',
                        'Sin tomar',
                        'En curso',
                        'Completas',
                        'Canceladas',
                      ])
                        selectChip(
                          value,
                          estado == value,
                          () => estado = value,
                        ),
                    ],
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
    if (!mounted || aplicar == null) return;
    setState(() {
      if (aplicar) {
        _periodo = periodo;
        _laboratorioId = laboratorioId;
        _soloMias = soloMias;
        _estadoFiltro = estado;
      } else {
        _periodo = null;
        _laboratorioId = null;
        _soloMias = false;
        _estadoFiltro = 'Todos';
      }
      _cerradasExpandidas =
          _estadoFiltro == 'Completas' || _estadoFiltro == 'Canceladas';
    });
  }

  Widget _buildEmpty(AppColorPalette palette) => SizedBox(
    height: 280,
    child: Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 72,
              height: 72,
              decoration: BoxDecoration(
                color: palette.secondary,
                shape: BoxShape.circle,
              ),
              child: Icon(
                Icons.event_busy_outlined,
                color: palette.mutedForeground,
                size: 40,
              ),
            ),
            const SizedBox(height: 14),
            Text(
              'No hay mantenciones con estos filtros.',
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleMedium?.copyWith(
                fontSize: 19,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              'Ajusta los filtros para ver otras mantenciones.',
              textAlign: TextAlign.center,
              style: TextStyle(color: palette.mutedForeground),
            ),
          ],
        ),
      ),
    ),
  );

  Widget _buildError(AppColorPalette palette) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 36, horizontal: 12),
    child: Column(
      children: [
        Icon(
          Icons.cloud_off_outlined,
          color: palette.mutedForeground,
          size: 24,
        ),
        const SizedBox(height: 8),
        Text(_error ?? 'No se pudieron cargar las mantenciones.'),
        TextButton.icon(
          onPressed: _cargar,
          icon: const Icon(Icons.refresh),
          label: const Text('Reintentar'),
        ),
      ],
    ),
  );
}

class _Programada {
  final Ticket ticket;
  final int? laboratorioId;
  final String? laboratorioNombre;
  final int total;
  final int listos;
  final int resueltos;

  const _Programada({
    required this.ticket,
    required this.laboratorioId,
    required this.laboratorioNombre,
    required this.total,
    required this.listos,
    required this.resueltos,
  });

  String? get periodo => ticket.periodo;

  _Programada withTicket(Ticket cached) {
    if (cached.version < ticket.version) return this;
    return _Programada(
      ticket: cached,
      laboratorioId: laboratorioId,
      laboratorioNombre: laboratorioNombre,
      total: cached.itemsEquipo.length,
      listos: cached.itemsEquipo.where((i) => i.resultado == 'APLICADO').length,
      resueltos: cached.itemsEquipo
          .where((i) => i.resultado == 'APLICADO' || i.resultado == 'OMITIDO')
          .length,
    );
  }

  factory _Programada.fromJson(Map<String, dynamic> json) {
    final lab = json['laboratorio'] is Map
        ? Map<String, dynamic>.from(json['laboratorio'] as Map)
        : const <String, dynamic>{};
    final progreso = json['progreso'] is Map
        ? Map<String, dynamic>.from(json['progreso'] as Map)
        : const <String, dynamic>{};
    return _Programada(
      ticket: Ticket.fromJson(json),
      laboratorioId: int.tryParse(
        '${lab['id'] ?? json['laboratorioId'] ?? ''}',
      ),
      laboratorioNombre: lab['nombre']?.toString(),
      total: int.tryParse('${progreso['total'] ?? 0}') ?? 0,
      listos: int.tryParse('${progreso['listos'] ?? 0}') ?? 0,
      resueltos: int.tryParse('${progreso['resueltos'] ?? 0}') ?? 0,
    );
  }
}

class _ProgramadaCard extends StatelessWidget {
  final _Programada row;
  final String? userId;
  final bool highlighted;
  final VoidCallback onTap;

  const _ProgramadaCard({
    required this.row,
    required this.userId,
    required this.highlighted,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final progress = row.total == 0 ? 0.0 : row.resueltos / row.total;
    final asignados = row.ticket.asignaciones
        .map((item) => item.nombre)
        .join(', ');
    final tomadaPorTi = row.ticket.participa(userId);
    final status = colorEstadoTicket(row.ticket.estado, palette);
    return Card(
      color: highlighted
          ? Color.lerp(
              palette.card,
              Theme.of(context).colorScheme.primary,
              0.10,
            )
          : palette.card,
      elevation: 0,
      margin: const EdgeInsets.only(bottom: 10),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: palette.border),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Wrap(
                spacing: 8,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(
                    '#${row.ticket.id} · ${row.periodo ?? 'Sin período'}',
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: palette.mutedForeground,
                    ),
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 9,
                      vertical: 4,
                    ),
                    decoration: BoxDecoration(
                      color: fondoEstadoTicket(row.ticket.estado, palette),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Text(
                      humanizarEstadoTicket(
                        row.ticket.estado,
                        tipo: row.ticket.tipo,
                      ),
                      style: TextStyle(color: status, fontSize: 12),
                    ),
                  ),
                  if (tomadaPorTi)
                    Text(
                      'Tomada por ti',
                      style: TextStyle(
                        color: palette.mutedForeground,
                        fontSize: 12,
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                row.laboratorioNombre ?? row.ticket.titulo,
                style: Theme.of(
                  context,
                ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600),
              ),
              if (row.laboratorioNombre != null && row.ticket.titulo.isNotEmpty)
                Text(
                  row.ticket.titulo,
                  style: TextStyle(color: palette.mutedForeground),
                ),
              const SizedBox(height: 10),
              ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: LinearProgressIndicator(
                  value: progress,
                  minHeight: 4,
                  backgroundColor: palette.border,
                  color: palette.primary,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                '${row.listos} de ${row.total} equipos listos · ${row.resueltos} resueltos',
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: palette.mutedForeground),
              ),
              const SizedBox(height: 4),
              Text(
                asignados.isEmpty
                    ? 'Sin soportes asignados'
                    : 'La tomaron: $asignados',
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: palette.mutedForeground),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _MantencionesSkeleton extends StatelessWidget {
  const _MantencionesSkeleton();

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Column(
      children: [
        for (var i = 0; i < 3; i++)
          Card(
            color: palette.card,
            elevation: 0,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
              side: BorderSide(color: palette.border),
            ),
            child: const SizedBox(
              height: 132,
              child: Padding(
                padding: EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    _SkeletonLine(width: 150),
                    SizedBox(height: 16),
                    _SkeletonLine(width: 210),
                    Spacer(),
                    _SkeletonLine(width: double.infinity, height: 5),
                    SizedBox(height: 10),
                    _SkeletonLine(width: 180),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
  }
}

class _SkeletonLine extends StatelessWidget {
  final double width;
  final double height;
  const _SkeletonLine({required this.width, this.height = 10});

  @override
  Widget build(BuildContext context) => Container(
    width: width,
    height: height,
    decoration: BoxDecoration(
      color: context.palette.border,
      borderRadius: BorderRadius.circular(8),
    ),
  );
}
