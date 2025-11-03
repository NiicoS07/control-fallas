class Equipment {
  final int id;
  final String tipo;
  final String? marca;
  final String? modelo;
  final String? numeroSerie;
  final String estado;
  final String? rol;
  final Location? ubicacion;
  final List<TicketHistory> historialTickets;

  Equipment({
    required this.id,
    required this.tipo,
    this.marca,
    this.modelo,
    this.numeroSerie,
    required this.estado,
    this.rol,
    this.ubicacion,
    required this.historialTickets,
  });

  factory Equipment.fromJson(Map<String, dynamic> json) {
    return Equipment(
      id: json['id'],
      tipo: json['tipo'] is Map ? json['tipo']['nombre'] : json['tipo'],
      marca: json['marca'] != null
          ? (json['marca'] is Map ? json['marca']['nombre'] : json['marca'])
          : null,
      modelo: json['modelo'] != null
          ? (json['modelo'] is Map ? json['modelo']['nombre'] : json['modelo'])
          : null,
      numeroSerie: json['numeroSerie'],
      estado: json['estado'],
      rol: json['rol'],
      ubicacion: json['ubicacion'] != null
          ? Location.fromJson(json['ubicacion'])
          : null,
      historialTickets: (json['historialTickets'] as List?)
          ?.map((ticket) => TicketHistory.fromJson(ticket))
          .toList() ?? [],
    );
  }

  String getEstadoDisplay() {
    switch (estado) {
      case 'DISPONIBLE':
        return 'Disponible';
      case 'EN_USO':
        return 'En Uso';
      case 'MANTENIMIENTO':
        return 'En Mantenimiento';
      case 'REPARACION':
        return 'En Reparación';
      case 'FUERA_SERVICIO':
        return 'Fuera de Servicio';
      default:
        return estado;
    }
  }
}

class Location {
  final AulaInfo? aula;
  final LaboratorioInfo? laboratorio;
  final PisoInfo? piso;

  Location({
    this.aula,
    this.laboratorio,
    this.piso,
  });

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
    return AulaInfo(
      id: json['id'],
      nombre: json['nombre'],
    );
  }
}

class LaboratorioInfo {
  final int id;
  final String nombre;

  LaboratorioInfo({required this.id, required this.nombre});

  factory LaboratorioInfo.fromJson(Map<String, dynamic> json) {
    return LaboratorioInfo(
      id: json['id'],
      nombre: json['nombre'],
    );
  }
}

class PisoInfo {
  final int id;
  final int numero;

  PisoInfo({required this.id, required this.numero});

  factory PisoInfo.fromJson(Map<String, dynamic> json) {
    return PisoInfo(
      id: json['id'],
      numero: json['numero'],
    );
  }
}

class TicketHistory {
  final int id;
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
      id: json['id'],
      titulo: json['titulo'],
      estado: json['estado'],
      fechaCreacion: DateTime.parse(json['fechaReporte'] ?? json['fechaCreacion']),
      descripcion: json['descripcion'],
      prioridad: json['prioridad'],
      reportadoPorNombre: json['reportadoPorNombre'],
    );
  }

  String getEstadoDisplay() {
    switch (estado) {
      case 'PENDIENTE':
        return 'Pendiente';
      case 'EN_PROGRESO':
        return 'En Progreso';
      case 'RESUELTO':
        return 'Resuelto';
      case 'CERRADO':
        return 'Cerrado';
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
