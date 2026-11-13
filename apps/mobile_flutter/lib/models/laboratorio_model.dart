import 'equipment_model.dart';

class Laboratorio {
  final int id;
  final String nombre;
  final String? numero;
  final int? pisoId;
  final Piso? piso;
  final List<List<Slot>> layoutJson;
  final List<Equipment> equipos;

  Laboratorio({
    required this.id,
    required this.nombre,
    this.numero,
    this.pisoId,
    this.piso,
    required this.layoutJson,
    this.equipos = const [],
  });

  factory Laboratorio.fromJson(Map<String, dynamic> json) {
    return Laboratorio(
      id: json['id'],
      nombre: json['nombre'] ?? 'Espacio',
      numero: json['numero']?.toString(),
      pisoId: json['pisoId'],
      piso: json['piso'] != null ? Piso.fromJson(json['piso']) : null,
      layoutJson: parseLayoutJson(json['layoutJson']),
      equipos: (json['equipos'] as List?)
              ?.whereType<Map>()
              .map((item) => Equipment.fromJson(Map<String, dynamic>.from(item)))
              .toList() ??
          const [],
    );
  }
}

/// Lee `layoutJson` del servidor sin confiar en su forma: un espacio sin
/// plano manda `null`, un plano viejo puede traer filas o celdas que ya no
/// calzan, y el detalle de un ticket no puede caerse por eso -- el bloque del
/// plano simplemente no muestra nada. Las celdas sin `x`/`y` usable se
/// descartan: una celda sin posición no se puede dibujar ni ordenar.
List<List<Slot>> parseLayoutJson(dynamic layoutJson) {
  if (layoutJson is! List) return const [];
  final filas = <List<Slot>>[];
  for (final fila in layoutJson) {
    if (fila is! List) continue;
    final celdas = <Slot>[];
    for (final celda in fila) {
      if (celda is! Map) continue;
      final slot = Slot.fromJsonOrNull(Map<String, dynamic>.from(celda));
      if (slot != null) celdas.add(slot);
    }
    filas.add(celdas);
  }
  return filas;
}

int? _entero(dynamic value) {
  if (value is int) return value;
  if (value is num) return value.toInt();
  if (value is String) return int.tryParse(value);
  return null;
}

class Slot {
  final String id;
  final int x;
  final int y;
  final SlotType type;
  final String? label;
  final int? equipoId;
  final Equipment? equipo;

  Slot({
    required this.id,
    required this.x,
    required this.y,
    required this.type,
    this.label,
    this.equipoId,
    this.equipo,
  });

  factory Slot.fromJson(Map<String, dynamic> json) {
    final slot = fromJsonOrNull(json);
    if (slot == null) throw FormatException('Celda de plano sin posición: $json');
    return slot;
  }

  /// `null` cuando la celda no se puede ubicar en la grilla (sin `x`/`y`).
  /// Un `equipo` que no se puede leer no invalida la celda: queda el
  /// `equipoId`, que es lo que necesita el índice de posiciones.
  static Slot? fromJsonOrNull(Map<String, dynamic> json) {
    final x = _entero(json['x']);
    final y = _entero(json['y']);
    if (x == null || y == null) return null;
    Equipment? equipo;
    if (json['equipo'] is Map) {
      try {
        equipo = Equipment.fromJson(Map<String, dynamic>.from(json['equipo']));
      } catch (_) {
        equipo = null;
      }
    }
    return Slot(
      id: json['id']?.toString() ?? '$x,$y',
      x: x,
      y: y,
      type: _slotTypeFromString(json['type']),
      label: json['label']?.toString(),
      equipoId: _entero(json['equipoId']) ?? equipo?.id,
      equipo: equipo,
    );
  }

  static SlotType _slotTypeFromString(dynamic type) {
    switch (type) {
      case 'ESTUDIANTE':
        return SlotType.estudiante;
      case 'DOCENTE':
        return SlotType.docente;
      case 'PROYECTOR':
        return SlotType.proyector;
      case 'PASILLO':
        return SlotType.pasillo;
      case 'BLOQUEADO':
        return SlotType.bloqueado;
      case 'VACIO':
        return SlotType.vacio;
      default:
        return SlotType.vacio;
    }
  }
}

enum SlotType {
  estudiante,
  docente,
  proyector,
  pasillo,
  bloqueado,
  vacio,
}

class Piso {
  final int id;
  final String nombre;
  final int numero;
  final String tipo; // 'LABORATORIO' | 'AULA'
  final List<List<Casilla>> layoutJson;
  final List<Laboratorio>? laboratorios;
  // final List<Aula>? aulas; // TODO: Implementar modelo Aula si es necesario

  Piso({
    required this.id,
    required this.nombre,
    required this.numero,
    this.tipo = 'LABORATORIO',
    this.layoutJson = const [],
    this.laboratorios,
  });

  factory Piso.fromJson(Map<String, dynamic> json) {
    return Piso(
      id: json['id'],
      nombre: json['nombre'] ?? 'Piso ${json['numero']}',
      numero: json['numero'],
      tipo: json['tipo'] ?? 'LABORATORIO',
      layoutJson: json['layoutJson'] is List
          ? (json['layoutJson'] as List)
              .whereType<List>()
              .map((row) => row
                  .whereType<Map>()
                  .map((cell) => Casilla.fromJson(Map<String, dynamic>.from(cell)))
                  .toList())
              .toList()
          : [],
      laboratorios: json['laboratorios'] != null
          ? (json['laboratorios'] as List)
              .map((l) => Laboratorio.fromJson(l))
              .toList()
          : null,
    );
  }
}

class Casilla {
  final String? id;
  final String? label;
  final bool bloqueado;
  final int? labId;
  final int? salaId;
  final String? salaNombre;
  final int? x;
  final int? y;

  Casilla({
    this.id,
    this.label,
    this.bloqueado = false,
    this.labId,
    this.salaId,
    this.salaNombre,
    this.x,
    this.y,
  });

  factory Casilla.fromJson(Map<String, dynamic> json) {
    return Casilla(
      id: json['id']?.toString(),
      label: json['label'],
      bloqueado: json['bloqueado'] ?? false,
      labId: json['labId'],
      salaId: json['salaId'],
      salaNombre: json['salaNombre'],
      x: json['x'],
      y: json['y'],
    );
  }
}
