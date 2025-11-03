import 'equipment_model.dart';

class Laboratorio {
  final int id;
  final String nombre;
  final String? numero;
  final int? pisoId;
  final Piso? piso;
  final List<List<Slot>> layoutJson;

  Laboratorio({
    required this.id,
    required this.nombre,
    this.numero,
    this.pisoId,
    this.piso,
    required this.layoutJson,
  });

  factory Laboratorio.fromJson(Map<String, dynamic> json) {
    return Laboratorio(
      id: json['id'],
      nombre: json['nombre'],
      numero: json['numero'],
      pisoId: json['pisoId'],
      piso: json['piso'] != null ? Piso.fromJson(json['piso']) : null,
      layoutJson: json['layoutJson'] != null
          ? (json['layoutJson'] as List)
              .map((row) => (row as List)
                  .map((slot) => Slot.fromJson(slot))
                  .toList())
              .toList()
          : [],
    );
  }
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
    return Slot(
      id: json['id'],
      x: json['x'],
      y: json['y'],
      type: _slotTypeFromString(json['type']),
      label: json['label'],
      equipoId: json['equipoId'],
      equipo: json['equipo'] != null
          ? Equipment.fromJson(json['equipo'])
          : null,
    );
  }

  static SlotType _slotTypeFromString(String type) {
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

  Piso({
    required this.id,
    required this.nombre,
    required this.numero,
  });

  factory Piso.fromJson(Map<String, dynamic> json) {
    return Piso(
      id: json['id'],
      nombre: json['nombre'] ?? 'Piso ${json['numero']}',
      numero: json['numero'],
    );
  }
}
