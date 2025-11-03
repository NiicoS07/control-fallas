class Ticket {
  final int id;
  final String titulo;
  final String? descripcion;
  final String estado;
  final String prioridad;
  final DateTime fechaCreacion;
  final User? asignado;
  final String? reportadoPorNombre;

  Ticket({
    required this.id,
    required this.titulo,
    this.descripcion,
    required this.estado,
    required this.prioridad,
    required this.fechaCreacion,
    this.asignado,
    this.reportadoPorNombre,
  });

  factory Ticket.fromJson(Map<String, dynamic> json) {
    return Ticket(
      id: json['id'],
      titulo: json['titulo'] ?? 'Sin título',
      descripcion: json['descripcion'],
      estado: json['estado'] ?? 'PENDIENTE',
      prioridad: json['prioridad'] ?? 'MEDIA',
      fechaCreacion: json['fechaReporte'] != null
          ? DateTime.parse(json['fechaReporte'])
          : DateTime.now(),
      asignado: json['asignadoA'] != null
          ? User(
              id: 0,
              nombre: json['asignadoANombre'] ?? 'Sin asignar',
              apellido: '',
            )
          : null,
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
      case 'BAJA':
        return 'Baja';
      case 'MEDIA':
        return 'Media';
      case 'ALTA':
        return 'Alta';
      case 'CRITICA':
        return 'Crítica';
      default:
        return prioridad;
    }
  }
}

class User {
  final int id;
  final String nombre;
  final String apellido;

  User({
    required this.id,
    required this.nombre,
    required this.apellido,
  });

  factory User.fromJson(Map<String, dynamic> json) {
    return User(
      id: json['id'],
      nombre: json['nombre'],
      apellido: json['apellido'],
    );
  }

  String get fullName => '$nombre $apellido';
}
