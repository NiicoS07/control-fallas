import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/ticket_model.dart';
import '../providers/auth_provider.dart';
import '../services/api_service.dart';
import '../services/realtime_service.dart';
import '../theme/app_theme.dart';
import '../utils/estado_presentacion.dart';
import '../utils/ticket_novelty_store.dart';
import 'mantencion_detail_screen.dart';

class MantencionesProgramadasScreen extends StatefulWidget {
  final ApiService? api;
  final bool embedded;
  final TicketNoveltyStore? novelties;

  const MantencionesProgramadasScreen({super.key, this.api, this.embedded = false, this.novelties});

  @override
  State<MantencionesProgramadasScreen> createState() =>
      _MantencionesProgramadasScreenState();
}

class _MantencionesProgramadasScreenState
    extends State<MantencionesProgramadasScreen> {
  late final ApiService _api = widget.api ?? ApiService();
  final String _realtimeKey =
      'mantenciones-programadas-screen-${DateTime.now().microsecondsSinceEpoch}';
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

  List<_Programada> _visibles(String? userId) => _mantenciones.where((row) {
    final estado = row.ticket.estado.toUpperCase();
    final coincideEstado = switch (_estadoFiltro) {
      'Sin tomar' => estado == 'PENDIENTE',
      'En curso' => estado == 'EN_REVISION',
      'Completas' => estado == 'REPARADO' || estado == 'CERRADO',
      'Canceladas' => estado == 'CANCELADO',
      _ => true,
    };
    return coincideEstado &&
        (_periodo == null || row.periodo == _periodo) &&
        (_laboratorioId == null || row.laboratorioId == _laboratorioId) &&
        (!_soloMias || row.ticket.participa(userId));
  }).toList();

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final userId = context.watch<AuthProvider>().user?.id;
    final periodos =
        _mantenciones
            .map((row) => row.periodo)
            .whereType<String>()
            .where((periodo) => periodo.isNotEmpty)
            .toSet()
            .toList()
          ..sort();
    final laboratorios = <int, String>{};
    for (final row in _mantenciones) {
      if (row.laboratorioId != null && row.laboratorioNombre != null) {
        laboratorios[row.laboratorioId!] = row.laboratorioNombre!;
      }
    }
    final visibles = _visibles(userId);
    final soloCerradas = _estadoFiltro == 'Completas' || _estadoFiltro == 'Canceladas';
    final abiertas = soloCerradas
        ? <_Programada>[]
        : visibles.where((row) => !{'REPARADO', 'CERRADO', 'CANCELADO'}.contains(row.ticket.estado)).toList();
    final cerradas = soloCerradas
        ? visibles
        : visibles.where((row) => {'REPARADO', 'CERRADO', 'CANCELADO'}.contains(row.ticket.estado)).toList();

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
            _buildFilters(periodos, laboratorios, palette),
            _buildStatusFilters(palette),
            if (_cargando && _mantenciones.isEmpty)
              const _MantencionesSkeleton()
            else if (_error != null && _mantenciones.isEmpty)
              _buildError(palette)
            else if (visibles.isEmpty)
              _buildEmpty(palette)
            else ...[
              for (final row in abiertas) _programadaCard(row, userId),
              if (cerradas.isNotEmpty && !soloCerradas) ...[
                _closedHeader(cerradas.length, palette),
                AnimatedSize(
                  duration: Duration(milliseconds: MediaQuery.disableAnimationsOf(context) ? 0 : 180),
                  curve: Curves.easeInOut,
                  alignment: Alignment.topCenter,
                  child: _cerradasExpandidas
                      ? Column(children: [for (final row in cerradas) _programadaCard(row, userId)])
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
    highlighted: widget.novelties?.contains(2, 'programadas', row.ticket.id) ?? false,
    onTap: () => Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => MantencionDetailScreen(ticket: row.ticket)),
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
          decoration: BoxDecoration(border: Border(top: BorderSide(color: palette.border))),
          child: Row(children: [
            Text('Cerradas · $count', style: TextStyle(color: palette.mutedForeground)),
            const Spacer(),
            AnimatedRotation(
              turns: _cerradasExpandidas ? 0.25 : 0,
              duration: Duration(milliseconds: MediaQuery.disableAnimationsOf(context) ? 0 : 180),
              child: Icon(Icons.chevron_right, color: palette.mutedForeground),
            ),
          ]),
        ),
      ),
    ),
  );

  Widget _buildStatusFilters(AppColorPalette palette) => SizedBox(
    height: 48,
    child: ListView(
      scrollDirection: Axis.horizontal,
      children: [
        for (final label in ['Todos', 'Sin tomar', 'En curso', 'Completas', 'Canceladas'])
          Padding(
            padding: const EdgeInsets.only(right: 8, top: 6, bottom: 6),
            child: ChoiceChip(
              label: Text(label),
              selected: _estadoFiltro == label,
              onSelected: (_) => setState(() {
                _estadoFiltro = label;
                _cerradasExpandidas = label == 'Completas' || label == 'Canceladas';
              }),
            ),
          ),
      ],
    ),
  );

  Widget _buildFilters(
    List<String> periodos,
    Map<int, String> laboratorios,
    AppColorPalette palette,
  ) => Card(
    color: palette.card,
    elevation: 0,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(16),
      side: BorderSide(color: palette.border),
    ),
    child: Padding(
      padding: const EdgeInsets.fromLTRB(10, 8, 10, 4),
      child: Column(
        children: [
          Row(children: [
            Expanded(
              child: DropdownButtonFormField<String?>(
                initialValue: _periodo,
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'Período',
                  floatingLabelBehavior: FloatingLabelBehavior.always,
                  isDense: true,
                  contentPadding: EdgeInsets.fromLTRB(10, 18, 8, 8),
                ),
                items: [
                  const DropdownMenuItem<String?>(value: null, child: Text('Todos')),
                  ...periodos.map((periodo) => DropdownMenuItem<String?>(value: periodo, child: Text(periodo, overflow: TextOverflow.ellipsis))),
                ],
                onChanged: (value) => setState(() => _periodo = value),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: DropdownButtonFormField<int?>(
                initialValue: _laboratorioId,
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'Laboratorio',
                  floatingLabelBehavior: FloatingLabelBehavior.always,
                  isDense: true,
                  contentPadding: EdgeInsets.fromLTRB(10, 18, 8, 8),
                ),
                items: [
                  const DropdownMenuItem<int?>(value: null, child: Text('Todos')),
                  ...laboratorios.entries.map((lab) => DropdownMenuItem<int?>(value: lab.key, child: Text(lab.value, overflow: TextOverflow.ellipsis))),
                ],
                onChanged: (value) => setState(() => _laboratorioId = value),
              ),
            ),
          ]),
          SwitchListTile.adaptive(
            contentPadding: EdgeInsets.zero,
            dense: true,
            title: const Text('Solo las que tomé'),
            value: _soloMias,
            onChanged: (value) => setState(() => _soloMias = value),
          ),
        ],
      ),
    ),
  );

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
              decoration: BoxDecoration(color: palette.secondary, shape: BoxShape.circle),
              child: Icon(Icons.event_busy_outlined, color: palette.mutedForeground, size: 40),
            ),
            const SizedBox(height: 14),
            Text('No hay mantenciones con estos filtros.', textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontSize: 19, fontWeight: FontWeight.w600)),
            const SizedBox(height: 6),
            Text('Ajusta los filtros para ver otras mantenciones.', textAlign: TextAlign.center, style: TextStyle(color: palette.mutedForeground)),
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
          ? Color.lerp(palette.card, Theme.of(context).colorScheme.primary, 0.10)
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
