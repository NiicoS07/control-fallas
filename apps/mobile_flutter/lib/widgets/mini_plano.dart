import 'dart:async';
import 'dart:math' show pi, sin;

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/tickets_provider.dart';

import '../models/laboratorio_model.dart';
import '../theme/app_theme.dart';
import '../utils/mini_plano_helpers.dart';
import '../utils/estado_presentacion.dart';
import '../services/api_service.dart';
import '../screens/lab_map_screen.dart';
import 'map_skeleton.dart';

enum MiniPlanoModo { ver, marcar, uno, varios }

enum MiniPlanoTamano { mini, medio, grande }

/// Plano compacto para ubicar equipos en detalles y para elegir equipos.
class MiniPlano extends StatefulWidget {
  final List<List<Slot>> layout;
  final Map<int, EstadoVivoEquipo> estadosVivos;
  final List<int> equiposResaltados;
  final int? equipoMarcado;
  final List<int> seleccion;
  final MiniPlanoModo modo;
  final MiniPlanoTamano tamano;
  final String tipoMarca;
  final ValueChanged<List<int>>? onSeleccionar;
  final ValueChanged<int>? onEquipoTap;
  final bool marcaEstatica;

  const MiniPlano({
    super.key,
    required this.layout,
    this.estadosVivos = const {},
    this.equiposResaltados = const [],
    this.equipoMarcado,
    this.seleccion = const [],
    this.modo = MiniPlanoModo.ver,
    this.tamano = MiniPlanoTamano.medio,
    this.tipoMarca = 'SOLICITUD',
    this.onSeleccionar,
    this.onEquipoTap,
    this.marcaEstatica = false,
  });

  @override
  State<MiniPlano> createState() => _MiniPlanoState();
}

class _MiniPlanoState extends State<MiniPlano>
    with SingleTickerProviderStateMixin {
  late final AnimationController _pulso;
  final Set<int> _marcasVisibles = {};
  final Set<int> _marcasTemporales = {};
  final Map<int, GlobalKey> _clavesEquipos = {};
  Timer? _temporizadorMarca;
  int? _marcaActiva;

  @override
  void initState() {
    super.initState();
    _pulso = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 2200),
    )..addStatusListener(_onPulseStatus);
    _marcaActiva = widget.equipoMarcado;
    _sincronizarMarcas(widget.equiposResaltados.toSet());
    if (widget.equipoMarcado != null) {
      _sincronizarMarcas({..._marcasVisibles, widget.equipoMarcado!});
    }
  }

  @override
  void didUpdateWidget(covariant MiniPlano oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.equipoMarcado != widget.equipoMarcado) {
      _marcaActiva = widget.equipoMarcado;
    }
    if (oldWidget.equiposResaltados != widget.equiposResaltados ||
        oldWidget.equipoMarcado != widget.equipoMarcado) {
      final next = widget.equiposResaltados.toSet();
      if (widget.equipoMarcado != null) next.add(widget.equipoMarcado!);
      _sincronizarMarcas(next);
    }
  }

  @override
  void dispose() {
    _temporizadorMarca?.cancel();
    _pulso.dispose();
    super.dispose();
  }

  void _sincronizarMarcas(Set<int> next) {
    final nuevas = next.difference(_marcasVisibles);
    _marcasVisibles
      ..retainAll(next)
      ..addAll(next);
    if (widget.marcaEstatica || nuevas.isEmpty) return;

    _marcasTemporales.addAll(nuevas);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _scrollAlEquipo(nuevas.first);
      if (MediaQuery.disableAnimationsOf(context)) {
        _temporizadorMarca?.cancel();
        _temporizadorMarca = Timer(const Duration(seconds: 3), _terminarMarcas);
      } else {
        _pulso
          ..reset()
          ..forward();
      }
    });
  }

  void _scrollAlEquipo(int id) {
    final target = _clavesEquipos[id]?.currentContext;
    if (target != null) {
      Scrollable.ensureVisible(
        target,
        alignment: 0.5,
        duration: const Duration(milliseconds: 180),
        curve: Curves.easeOutCubic,
      );
    }
  }

  void _onPulseStatus(AnimationStatus status) {
    if (status == AnimationStatus.completed) _terminarMarcas();
  }

  void _terminarMarcas() {
    if (!mounted || _marcasTemporales.isEmpty) return;
    setState(() {
      _marcasVisibles.removeAll(_marcasTemporales);
      _marcasTemporales.clear();
    });
  }

  @override
  Widget build(BuildContext context) {
    final tickets = context.watch<TicketsProvider?>();
    final palette = context.palette;
    if (!widget.layout.any((row) => row.isNotEmpty)) {
      return Text(
        'Este laboratorio no tiene plano disponible.',
        style: TextStyle(color: palette.mutedForeground),
      );
    }
    final cells = widget.layout.expand((row) => row).toList();
    final maxX = cells
        .map((slot) => slot.x)
        .fold<int>(0, (a, b) => a > b ? a : b);
    final maxY = cells
        .map((slot) => slot.y)
        .fold<int>(0, (a, b) => a > b ? a : b);
    final byPosition = {for (final slot in cells) '${slot.x},${slot.y}': slot};
    final target = widget.tamano == MiniPlanoTamano.mini
        ? 30.0
        : widget.tamano == MiniPlanoTamano.grande
        ? 62.0
        : 50.0;

    return LayoutBuilder(
      builder: (context, constraints) {
        final gap = widget.tamano == MiniPlanoTamano.mini ? 3.0 : 4.0;
        final requestedWidth = (maxX + 1) * target + maxX * gap;
        final cellSize =
            constraints.maxWidth.isFinite &&
                requestedWidth > constraints.maxWidth
            ? ((constraints.maxWidth - maxX * gap) / (maxX + 1)).clamp(
                14.0,
                target,
              )
            : target;
        return Semantics(
          label: 'Plano del laboratorio',
          child: GridView.builder(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            itemCount: (maxX + 1) * (maxY + 1),
            gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: maxX + 1,
              crossAxisSpacing: gap,
              mainAxisSpacing: gap,
              childAspectRatio: 1,
            ),
            itemBuilder: (context, index) {
              final x = index % (maxX + 1);
              final y = index ~/ (maxX + 1);
              final slot = byPosition['$x,$y'];
              if (slot == null) return const SizedBox.shrink();
              final id = slot.equipoId ?? slot.equipo?.id;
              final isMarked =
                  id != null &&
                  (_marcasVisibles.contains(id) ||
                      (widget.modo == MiniPlanoModo.marcar &&
                          _marcaActiva == id));
              final selected = id != null && widget.seleccion.contains(id);
              final passage = slot.type == SlotType.pasillo;
              final equipment = slot.equipo;
              final live = widget.estadosVivos[id];
              final cached = id == null ? null : tickets?.equipmentById(id);
              final confirmed =
                  cached != null &&
                      (cached.version ?? -1) >= (equipment?.version ?? -1)
                  ? cached
                  : null;
              final technical =
                  confirmed?.estadoTecnico ??
                  live?.tecnico ??
                  equipment?.estadoTecnico;
              final operational =
                  confirmed?.estadoOperativo ??
                  live?.operativo ??
                  equipment?.estadoOperativo;
              final equipmentStatus = technical == null || operational == null
                  ? null
                  : estadoVisualEquipo(technical, operational);
              const knownStatuses = {
                'OK',
                'ACTIVO',
                'DISPONIBLE',
                'FALLA_REPORTADA',
                'EN_REPARACION',
                'REPARADO',
                'INACTIVO',
                'DADO_BAJA',
              };
              final hasEquipmentStatus =
                  equipmentStatus != null &&
                  knownStatuses.contains(equipmentStatus);
              final equipmentColor = hasEquipmentStatus
                  ? colorEstadoEquipo(equipmentStatus, palette)
                  : palette.mutedForeground;
              final dark = Theme.of(context).brightness == Brightness.dark;
              final color = passage
                  ? palette.secondary.withValues(alpha: .45)
                  : palette.card;
              final fill = selected && !widget.marcaEstatica
                  ? dark
                        ? const Color(0xFF16385B)
                        : const Color(0xFFE7F0FF)
                  : hasEquipmentStatus
                  ? fondoEstadoEquipo(equipmentStatus, palette)
                  : color;
              final border = isMarked || selected
                  ? const Color(0xFF7AA7E8)
                  : hasEquipmentStatus
                  ? bordeEstadoEquipo(equipmentStatus, palette)
                  : palette.border;
              final iconColor = selected && !widget.marcaEstatica
                  ? const Color(0xFF2563A6)
                  : equipmentColor;
              final name =
                  slot.equipo?.tipo ??
                  slot.label ??
                  (passage ? 'Pasillo' : 'Equipo');
              final cellKey = id == null
                  ? null
                  : _clavesEquipos.putIfAbsent(id, GlobalKey.new);
              return AnimatedBuilder(
                animation: _pulso,
                builder: (context, child) {
                  final reduced = MediaQuery.disableAnimationsOf(context);
                  final pulse = isMarked && _marcasTemporales.contains(id)
                      ? sin(_pulso.value * 2 * pi).abs()
                      : 0.0;
                  final width = isMarked ? (selected ? 1.8 : 1.5) : 1.0;
                  final ringColor = isMarked || selected
                      ? const Color(0xFF7AA7E8).withValues(
                          alpha: isMarked && !widget.marcaEstatica && !reduced
                              ? .15 + pulse * .3
                              : widget.marcaEstatica
                              ? (selected ? .72 : .6)
                              : reduced
                              ? .4
                              : 1,
                        )
                      : border;
                  return KeyedSubtree(
                    key: cellKey,
                    child: Semantics(
                      button: id != null && widget.modo != MiniPlanoModo.ver,
                      label: id == null
                          ? name
                          : '$name ${slot.equipo?.numeroSerie ?? 'Equipo $id'}${selected || isMarked ? ', marcado' : ''}',
                      child: Material(
                        color: fill,
                        borderRadius: BorderRadius.circular(8),
                        child: InkWell(
                          onTap: id == null
                              ? null
                              : () {
                                  if (widget.modo == MiniPlanoModo.marcar) {
                                    setState(() => _marcaActiva = null);
                                  }
                                  if (isMarked && !widget.marcaEstatica) {
                                    setState(() {
                                      _marcasVisibles.remove(id);
                                      _marcasTemporales.remove(id);
                                    });
                                  }
                                  widget.onEquipoTap?.call(id);
                                  if (widget.modo == MiniPlanoModo.uno ||
                                      widget.modo == MiniPlanoModo.varios) {
                                    final next = [...widget.seleccion];
                                    if (next.contains(id)) {
                                      next.remove(id);
                                    } else if (widget.modo ==
                                        MiniPlanoModo.uno) {
                                      next
                                        ..clear()
                                        ..add(id);
                                    } else {
                                      next.add(id);
                                    }
                                    widget.onSeleccionar?.call(next);
                                  }
                                },
                          borderRadius: BorderRadius.circular(8),
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 170),
                            width: cellSize,
                            height: cellSize,
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(8),
                              border: Border.all(
                                color: ringColor,
                                width: width,
                              ),
                            ),
                            child: Center(
                              child: passage
                                  ? const SizedBox.shrink()
                                  : slot.type == SlotType.docente
                                  ? Container(
                                      width: cellSize < 24 ? 7 : 10,
                                      height: cellSize < 24 ? 7 : 10,
                                      decoration: BoxDecoration(
                                        color: hasEquipmentStatus
                                            ? equipmentColor
                                            : const Color(0xFF4B8FE8),
                                        shape: BoxShape.circle,
                                      ),
                                    )
                                  : id == null
                                  ? const SizedBox.shrink()
                                  : Icon(
                                      slot.type == SlotType.proyector
                                          ? Icons.videocam_outlined
                                          : Icons.computer,
                                      size: cellSize < 24
                                          ? 12
                                          : cellSize < 38
                                          ? 17
                                          : 21,
                                      color: iconColor,
                                    ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  );
                },
              );
            },
          ),
        );
      },
    );
  }
}

/// Ubicación del equipo dentro de su laboratorio/aula, con acceso al plano.
class MiniPlanoUbicacionEquipo extends StatefulWidget {
  final int espacioId;
  final bool esAula;
  final int equipoId;
  final Future<List<List<Slot>>> Function()? cargarLayout;
  const MiniPlanoUbicacionEquipo({
    super.key,
    required this.espacioId,
    required this.equipoId,
    this.esAula = false,
    this.cargarLayout,
  });

  @override
  State<MiniPlanoUbicacionEquipo> createState() =>
      _MiniPlanoUbicacionEquipoState();
}

class _MiniPlanoUbicacionEquipoState extends State<MiniPlanoUbicacionEquipo> {
  List<List<Slot>> _layout = const [];
  bool _cargando = true;

  @override
  void initState() {
    super.initState();
    _cargar();
  }

  Future<void> _cargar() async {
    try {
      final layout = widget.cargarLayout == null
          ? await _cargarDesdeApi()
          : await widget.cargarLayout!();
      if (!mounted) return;
      setState(() {
        _layout = layout;
        _cargando = false;
      });
    } catch (_) {
      if (mounted) setState(() => _cargando = false);
    }
  }

  Future<List<List<Slot>>> _cargarDesdeApi() async {
    final api = ApiService();
    final json = widget.esAula
        ? await api.getAulaById(widget.espacioId)
        : await api.getLaboratorioById(widget.espacioId);
    return parseLayoutJson(json['layoutJson']);
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    if (_cargando) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 8),
        child: MapSkeleton(filas: 2, columnas: 6, densidad: 0.55),
      );
    }
    if (_layout.isEmpty) {
      return Text(
        'No hay plano disponible para este espacio.',
        style: TextStyle(color: palette.mutedForeground),
      );
    }
    final posicion = derivarPosicionMiniPlano(_layout, widget.equipoId);
    if (posicion == null) {
      return Text(
        'Sin ubicar en el plano.',
        style: TextStyle(color: palette.mutedForeground),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          posicion.descripcion,
          style: TextStyle(color: palette.mutedForeground),
        ),
        const SizedBox(height: 8),
        InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: () => Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => LabMapScreen(
                laboratorioId: widget.espacioId,
                esAula: widget.esAula,
                highlightEquipoId: widget.equipoId,
              ),
            ),
          ),
          child: Padding(
            padding: const EdgeInsets.all(3),
            child: MiniPlano(
              layout: _layout,
              equiposResaltados: [widget.equipoId],
              modo: MiniPlanoModo.ver,
              tamano: MiniPlanoTamano.mini,
              tipoMarca: 'SOLICITUD',
            ),
          ),
        ),
        TextButton.icon(
          onPressed: () => Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => LabMapScreen(
                laboratorioId: widget.espacioId,
                esAula: widget.esAula,
                highlightEquipoId: widget.equipoId,
              ),
            ),
          ),
          icon: const Icon(Icons.map_outlined, size: 18),
          label: const Text('Ver en el laboratorio'),
        ),
      ],
    );
  }
}
