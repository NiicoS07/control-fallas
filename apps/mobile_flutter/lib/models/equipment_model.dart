import '../utils/estado_presentacion.dart';
import 'ticket_model.dart' show EquipmentInfo;

class Equipment {
  final int? version;
  final int id;
  final String tipo;
  final String
  iconoTipo; // Icono del tipo de equipo (monitor-speaker, laptop, etc.)
  final String? marca;
  final String? modelo;
  final String? numeroSerie;
  final String estadoOperativo; // ACTIVO, INACTIVO, DADO_BAJA
  final String estadoTecnico; // OK, FALLA_REPORTADA, EN_REPARACION, REPARADO
  final String? rol;
  final Location? ubicacion;
  final List<TicketHistory> historialTickets;

  // Legacy field for backward compatibility
  String get estado => estadoTecnico;

  Equipment({
    this.version,
    required this.id,
    required this.tipo,
    required this.iconoTipo,
    this.marca,
    this.modelo,
    this.numeroSerie,
    required this.estadoOperativo,
    required this.estadoTecnico,
    this.rol,
    this.ubicacion,
    required this.historialTickets,
  });

  Equipment withConfirmedState(EquipmentInfo confirmed) {
    if ((confirmed.version ?? -1) < (version ?? -1)) return this;
    return Equipment(
      id: id,
      version: confirmed.version,
      tipo: tipo,
      iconoTipo: iconoTipo,
      marca: marca,
      modelo: modelo,
      numeroSerie: numeroSerie,
      estadoOperativo: confirmed.estadoOperativo,
      estadoTecnico: confirmed.estadoTecnico,
      rol: rol,
      ubicacion: ubicacion,
      historialTickets: historialTickets,
    );
  }

  factory Equipment.fromJson(Map<String, dynamic> json) {
    // Handle both new and old API responses
    String estadoOp = json['estadoOperativo'] ?? 'INACTIVO';
    String estadoTec = json['estadoTecnico'] ?? 'OK';

    // Fallback: if old 'estado' field exists but new fields don't
    if (json.containsKey('estado') && !json.containsKey('estadoOperativo')) {
      final oldEstado = json['estado'] as String;
      // Map old estados to new system
      switch (oldEstado) {
        case 'DISPONIBLE':
        case 'EN_USO':
          estadoOp = 'ACTIVO';
          estadoTec = 'OK';
          break;
        case 'MANTENIMIENTO':
        case 'REPARACION':
          estadoOp = 'ACTIVO';
          estadoTec = 'EN_REPARACION';
          break;
        case 'FUERA_SERVICIO':
          estadoOp = 'INACTIVO';
          estadoTec = 'FALLA_REPORTADA';
          break;
        default:
          estadoOp = 'INACTIVO';
          estadoTec = 'OK';
      }
    }

    // Extraer icono del tipo
    String iconoTipo = 'monitor-speaker'; // Default
    if (json['tipo'] is Map && json['tipo']['icono'] != null) {
      iconoTipo = json['tipo']['icono'];
    }

    return Equipment(
      version: json['version'] as int?,
      id: json['id'],
      // El tipo puede venir como relación, como texto o no venir: el plano de
      // un espacio lo muestra tal cual, así que nunca puede quedar en null.
      tipo:
          (json['tipo'] is Map ? json['tipo']['nombre'] : json['tipo'])
              ?.toString() ??
          'Equipo',
      iconoTipo: iconoTipo,
      marca: json['marca'] != null
          ? (json['marca'] is Map ? json['marca']['nombre'] : json['marca'])
          : null,
      modelo: json['modelo'] != null
          ? (json['modelo'] is Map ? json['modelo']['nombre'] : json['modelo'])
          : null,
      numeroSerie: json['numeroSerie'],
      estadoOperativo: estadoOp,
      estadoTecnico: estadoTec,
      rol: json['rol'],
      ubicacion: json['ubicacion'] != null
          ? Location.fromJson(json['ubicacion'])
          : null,
      historialTickets:
          (json['historialTickets'] as List?)
              ?.map((ticket) => TicketHistory.fromJson(ticket))
              .toList() ??
          [],
    );
  }

  String getEstadoOperativoDisplay() => humanizarEstado(estadoOperativo);

  String getEstadoTecnicoDisplay() => humanizarEstado(estadoTecnico);

  // Legacy method for backward compatibility
  String getEstadoDisplay() {
    return getEstadoTecnicoDisplay();
  }
}

class Location {
  final AulaInfo? aula;
  final LaboratorioInfo? laboratorio;
  final PisoInfo? piso;

  Location({this.aula, this.laboratorio, this.piso});

  factory Location.fromJson(Map<String, dynamic> json) {
    return Location(
      aula: json['aula'] != null ? AulaInfo.fromJson(json['aula']) : null,
      laboratorio: json['laboratorio'] != null
          ? LaboratorioInfo.fromJson(json['laboratorio'])
          : null,
      piso: json['piso'] != null ? PisoInfo.fromJson(json['piso']) : null,
    );
  }

  String getDisplayName() {
    if (aula != null) return 'Aula ${aula!.nombre}';
    if (laboratorio != null) return 'Lab ${laboratorio!.nombre}';
    return 'Sin ubicación';
  }
}

class AulaInfo {
  final int id;
  final String nombre;

  AulaInfo({required this.id, required this.nombre});

  factory AulaInfo.fromJson(Map<String, dynamic> json) {
    return AulaInfo(id: json['id'], nombre: json['nombre']);
  }
}

class LaboratorioInfo {
  final int id;
  final String nombre;

  LaboratorioInfo({required this.id, required this.nombre});

  factory LaboratorioInfo.fromJson(Map<String, dynamic> json) {
    return LaboratorioInfo(id: json['id'], nombre: json['nombre']);
  }
}

class PisoInfo {
  final int id;
  final int numero;

  PisoInfo({required this.id, required this.numero});

  factory PisoInfo.fromJson(Map<String, dynamic> json) {
    return PisoInfo(id: json['id'], numero: json['numero']);
  }
}

class TicketHistory {
  final String id;
  final String titulo;
  final String estado;
  final DateTime fechaCreacion;
  final String? descripcion;
  final String? prioridad;
  final String? reportadoPorNombre;

  TicketHistory({
    required this.id,
    required this.titulo,
    required this.estado,
    required this.fechaCreacion,
    this.descripcion,
    this.prioridad,
    this.reportadoPorNombre,
  });

  factory TicketHistory.fromJson(Map<String, dynamic> json) {
    return TicketHistory(
      id: json['id'].toString(),
      titulo: json['titulo'],
      estado: json['estado'],
      fechaCreacion: DateTime.parse(
        json['fechaReporte'] ?? json['fechaCreacion'],
      ),
      descripcion: json['descripcion'],
      prioridad: json['prioridad'],
      reportadoPorNombre: json['reportadoPorNombre'],
    );
  }

  String getEstadoDisplay() {
    switch (estado) {
      case 'PENDIENTE':
        return 'Pendiente';
      case 'EN_REVISION':
        return 'En Revisión';
      case 'RESUELTO':
        return 'Resuelto';
      case 'CERRADO':
        return 'Cerrado';
      case 'CANCELADO':
        return 'Cancelado';
      default:
        return estado;
    }
  }

  String getPrioridadDisplay() {
    switch (prioridad) {
      case 'CRITICA':
        return 'Crítica';
      case 'ALTA':
        return 'Alta';
      case 'MEDIA':
        return 'Media';
      case 'BAJA':
        return 'Baja';
      default:
        return prioridad ?? 'Media';
    }
  }
}
