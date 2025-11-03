class Equipment {
  final int id;
  final String tipo;
  final String? marca;
  final String? modelo;
  final String? numeroSerie;
  final String estado;
  final Location? ubicacion;
  final List<TicketHistory> historialTickets;

  Equipment({
    required this.id,
    required this.tipo,
    this.marca,
    this.modelo,
    this.numeroSerie,
    required this.estado,
    this.ubicacion,
    required this.historialTickets,
  });

  factory Equipment.fromJson(Map<String, dynamic> json) {
    return Equipment(
      id: json['id'],
      tipo: json['tipo'],
      marca: json['marca'],
      modelo: json['modelo'],
      numeroSerie: json['numeroSerie'],
      estado: json['estado'],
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
  final Aula? aula;
  final Laboratorio? laboratorio;
  final Piso? piso;

  Location({
    this.aula,
    this.laboratorio,
    this.piso,
  });

  factory Location.fromJson(Map<String, dynamic> json) {
    return Location(
      aula: json['aula'] != null ? Aula.fromJson(json['aula']) : null,
      laboratorio: json['laboratorio'] != null
          ? Laboratorio.fromJson(json['laboratorio'])
          : null,
      piso: json['piso'] != null ? Piso.fromJson(json['piso']) : null,
    );
  }

  String getDisplayName() {
    if (aula != null) return 'Aula ${aula!.nombre}';
    if (laboratorio != null) return 'Lab ${laboratorio!.nombre}';
    return 'Sin ubicación';
  }
}

class Aula {
  final int id;
  final String nombre;

  Aula({required this.id, required this.nombre});

  factory Aula.fromJson(Map<String, dynamic> json) {
    return Aula(
      id: json['id'],
      nombre: json['nombre'],
    );
  }
}

class Laboratorio {
  final int id;
  final String nombre;

  Laboratorio({required this.id, required this.nombre});

  factory Laboratorio.fromJson(Map<String, dynamic> json) {
    return Laboratorio(
      id: json['id'],
      nombre: json['nombre'],
    );
  }
}

class Piso {
  final int id;
  final int numero;

  Piso({required this.id, required this.numero});

  factory Piso.fromJson(Map<String, dynamic> json) {
    return Piso(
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

  TicketHistory({
    required this.id,
    required this.titulo,
    required this.estado,
    required this.fechaCreacion,
  });

  factory TicketHistory.fromJson(Map<String, dynamic> json) {
    return TicketHistory(
      id: json['id'],
      titulo: json['titulo'],
      estado: json['estado'],
      fechaCreacion: DateTime.parse(json['fechaCreacion']),
    );
  }
}
