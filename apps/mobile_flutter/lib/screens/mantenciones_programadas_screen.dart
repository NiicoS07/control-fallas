import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/ticket_model.dart';
import '../providers/auth_provider.dart';
import '../services/api_service.dart';
import '../services/realtime_service.dart';
import '../theme/app_theme.dart';
import '../utils/estado_presentacion.dart';
import 'mantencion_detail_screen.dart';

class MantencionesProgramadasScreen extends StatefulWidget {
  final ApiService? api;

  const MantencionesProgramadasScreen({super.key, this.api});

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
    return (_periodo == null || row.periodo == _periodo) &&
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

    return Scaffold(
      backgroundColor: palette.background,
      appBar: AppBar(
        title: const Text('Mantenciones programadas'),
        backgroundColor: palette.background,
        surfaceTintColor: Colors.transparent,
      ),
      body: RefreshIndicator(
        onRefresh: _cargar,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            _buildFilters(periodos, laboratorios, palette),
            const SizedBox(height: 12),
            if (_cargando && _mantenciones.isEmpty)
              const _MantencionesSkeleton()
            else if (_error != null && _mantenciones.isEmpty)
              _buildError(palette)
            else if (visibles.isEmpty)
              _buildEmpty(palette)
            else
              for (final row in visibles)
                _ProgramadaCard(
                  row: row,
                  userId: userId,
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) =>
                          MantencionDetailScreen(ticket: row.ticket),
                    ),
                  ),
                ),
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
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
      child: Column(
        children: [
          DropdownButtonFormField<String?>(
            initialValue: _periodo,
            decoration: const InputDecoration(labelText: 'Período'),
            items: [
              const DropdownMenuItem<String?>(
                value: null,
                child: Text('Todos'),
              ),
              ...periodos.map(
                (periodo) => DropdownMenuItem<String?>(
                  value: periodo,
                  child: Text(periodo, overflow: TextOverflow.ellipsis),
                ),
              ),
            ],
            onChanged: (value) => setState(() => _periodo = value),
          ),
          DropdownButtonFormField<int?>(
            initialValue: _laboratorioId,
            decoration: const InputDecoration(labelText: 'Laboratorio'),
            items: [
              const DropdownMenuItem<int?>(value: null, child: Text('Todos')),
              ...laboratorios.entries.map(
                (lab) => DropdownMenuItem<int?>(
                  value: lab.key,
                  child: Text(lab.value, overflow: TextOverflow.ellipsis),
                ),
              ),
            ],
            onChanged: (value) => setState(() => _laboratorioId = value),
          ),
          SwitchListTile.adaptive(
            contentPadding: EdgeInsets.zero,
            title: const Text('Solo las que tomé'),
            value: _soloMias,
            onChanged: (value) => setState(() => _soloMias = value),
          ),
        ],
      ),
    ),
  );

  Widget _buildEmpty(AppColorPalette palette) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 36, horizontal: 12),
    child: Column(
      children: [
        Icon(
          Icons.event_busy_outlined,
          color: palette.mutedForeground,
          size: 24,
        ),
        const SizedBox(height: 8),
        Text(
          'No hay mantenciones con estos filtros.',
          textAlign: TextAlign.center,
          style: TextStyle(color: palette.mutedForeground),
        ),
      ],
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
  final VoidCallback onTap;

  const _ProgramadaCard({
    required this.row,
    required this.userId,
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
      color: palette.card,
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
                      color: status.withValues(alpha: 0.12),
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
