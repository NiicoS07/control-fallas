import '../utils/estado_presentacion.dart';

class Ticket {
  final String id;
  final String titulo;
  final String? descripcion;
  final String estado;
  final String prioridad;
  final DateTime fechaCreacion;
  final User? asignado;
  final String? reportadoPorNombre;
  final List<TicketEquipmentItem> itemsEquipo;
  final int? laboratorioId;
  final int? aulaId;
  final List<TicketComment> comentarios;
  final List<TicketReapertura> reaperturas;
  final DateTime? fechaCierre;

  /// `FALLA` (por defecto, incluye los tickets de antes de que existiera esta
  /// columna) o `SOLICITUD`: una solicitud no sigue el flujo de reparación,
  /// cada equipo lleva su propio `resultado` (ver `TicketEquipmentItem`).
  final String tipo;
  final bool mantencionProgramada;
  final String? periodo;
  final int version;
  final List<MantencionAsignacion> asignaciones;
  final int? solicitudOrigenId;
  final List<MantencionDerivadaInfo> mantencionesDerivadas;
  bool get solicitudConvertida =>
      esSolicitud && mantencionesDerivadas.isNotEmpty;
  bool participa(String? usuarioId) =>
      usuarioId != null && asignaciones.any((a) => a.usuarioId == usuarioId);
  bool get abierta => esTicketAbierto(estado);

  /// Solo en SOLICITUD: se pidió para el laboratorio o aula completo, no
  /// equipos sueltos.
  final bool alcanceEspacioCompleto;

  /// Solo en SOLICITUD: se cerró con equipos OMITIDO.
  final bool cerradoConExcepciones;

  /// Solo en SOLICITUD: categoría con la que se anota el registro de
  /// mantención al cerrarla (la relación completa, cuando el detalle la
  /// trae; la lista de tickets solo trae el id).
  final int? categoriaMantencionId;
  final CategoriaMantencionInfo? categoriaMantencion;

  /// Solo en una FALLA nacida de una solicitud: de qué equipo/solicitud
  /// salió. Solo lo trae el detalle del ticket, no la lista.
  final SolicitudItemOrigenInfo? solicitudItemOrigen;

  Ticket({
    required this.id,
    required this.titulo,
    this.descripcion,
    required this.estado,
    required this.prioridad,
    required this.fechaCreacion,
    this.asignado,
    this.reportadoPorNombre,
    this.itemsEquipo = const [],
    this.laboratorioId,
    this.aulaId,
    this.comentarios = const [],
    this.reaperturas = const [],
    this.fechaCierre,
    this.tipo = 'FALLA',
    this.mantencionProgramada = false,
    this.periodo,
    this.version = 1,
    this.asignaciones = const [],
    this.solicitudOrigenId,
    this.mantencionesDerivadas = const [],
    this.alcanceEspacioCompleto = false,
    this.cerradoConExcepciones = false,
    this.categoriaMantencionId,
    this.categoriaMantencion,
    this.solicitudItemOrigen,
  });

  bool get esSolicitud => tipo == 'SOLICITUD';

  factory Ticket.fromJson(Map<String, dynamic> json) {
    return Ticket(
      id: json['id'].toString(),
      titulo: json['titulo'] ?? 'Sin título',
      descripcion: json['descripcion'],
      estado: json['estado'] ?? 'PENDIENTE',
      prioridad: json['prioridad'] ?? 'MEDIA',
      fechaCreacion: json['fechaReporte'] != null
          ? DateTime.parse(json['fechaReporte'])
          : DateTime.now(),
      asignado: json['asignadoA'] != null
          ? User(
              id: json['asignadoA'].toString(),
              nombre: json['asignadoANombre'] ?? 'Sin asignar',
              apellido:
                  '', // No hay apellido en el schema, solo nombre completo
            )
          : null,
      reportadoPorNombre: json['reportadoPorNombre'],
      itemsEquipo:
          (json['itemsEquipo'] as List?)
              ?.map((item) => TicketEquipmentItem.fromJson(item))
              .toList() ??
          [],
      laboratorioId: json['laboratorioId'],
      aulaId: json['aulaId'],
      comentarios:
          (json['comentarios'] as List?)
              ?.map((comment) => TicketComment.fromJson(comment))
              .toList() ??
          [],
      reaperturas:
          (json['reaperturas'] as List?)
              ?.map((reapertura) => TicketReapertura.fromJson(reapertura))
              .toList() ??
          [],
      fechaCierre: json['fechaCierre'] != null
          ? DateTime.parse(json['fechaCierre'])
          : null,
      tipo: json['tipo'] ?? 'FALLA',
      mantencionProgramada: json['mantencionProgramada'] == true,
      periodo: json['periodo'],
      version: json['version'] ?? 1,
      asignaciones: (json['asignaciones'] as List? ?? [])
          .map((a) => MantencionAsignacion.fromJson(a))
          .toList(),
      solicitudOrigenId: json['solicitudOrigenId'],
      mantencionesDerivadas: (json['mantencionesDerivadas'] as List? ?? [])
          .map((m) => MantencionDerivadaInfo.fromJson(m))
          .toList(),
      alcanceEspacioCompleto: json['alcanceEspacioCompleto'] == true,
      cerradoConExcepciones: json['cerradoConExcepciones'] == true,
      categoriaMantencionId: json['categoriaMantencionId'],
      categoriaMantencion: json['categoriaMantencion'] != null
          ? CategoriaMantencionInfo.fromJson(json['categoriaMantencion'])
          : null,
      solicitudItemOrigen: json['solicitudItemOrigen'] != null
          ? SolicitudItemOrigenInfo.fromJson(json['solicitudItemOrigen'])
          : null,
    );
  }

  String getEstadoDisplay() => humanizarEstadoTicket(estado, tipo: tipo);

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

class MantencionDerivadaInfo {
  final int id;
  final String estado;
  final String? periodo;
  const MantencionDerivadaInfo({
    required this.id,
    required this.estado,
    this.periodo,
  });
  factory MantencionDerivadaInfo.fromJson(Map<String, dynamic> json) =>
      MantencionDerivadaInfo(
        id: json['id'],
        estado: json['estado'] ?? 'PENDIENTE',
        periodo: json['periodo'],
      );
}

class MantencionAsignacion {
  final String usuarioId;
  final String nombre;
  const MantencionAsignacion({required this.usuarioId, required this.nombre});
  factory MantencionAsignacion.fromJson(Map<String, dynamic> json) =>
      MantencionAsignacion(
        usuarioId: json['usuarioId'].toString(),
        nombre: json['nombre'] ?? 'Soporte',
      );
}

class User {
  final String id;
  final String nombre;
  final String apellido;

  User({required this.id, required this.nombre, required this.apellido});

  factory User.fromJson(Map<String, dynamic> json) {
    return User(
      id: json['id'].toString(),
      nombre: json['nombre'] ?? '',
      apellido: json['apellido'] ?? '',
    );
  }

  String get fullName => '$nombre $apellido';
}

class TicketEquipmentItem {
  final int id;
  final int version;
  final String? resultadoPorNombre;
  final int equipoId;
  final int? tipoFallaId;
  final String? descripcionFalla;
  final String estado;
  final String? notasTecnico;
  final DateTime? fechaResolucion;
  final EquipmentInfo? equipo;
  final FallaType? tipoFalla;

  /// Solo en los items de una SOLICITUD: cómo quedó este equipo
  /// (`PENDIENTE`/`APLICADO`/`CON_FALLA`/`OMITIDO`). `null` en los items de
  /// una falla, que se rigen por `estado`.
  final String? resultado;

  /// Texto libre de soporte sobre este equipo en una solicitud: versión,
  /// método o el síntoma cuando quedó CON_FALLA.
  final String? detalle;

  /// Fallas que soporte abrió desde este item cuando quedó CON_FALLA. Solo
  /// lo trae el detalle del ticket (`GET /api/tickets/[id]`), no la lista.
  final List<FallaDerivadaInfo> fallasDerivadas;

  TicketEquipmentItem({
    required this.id,
    this.version = 1,
    this.resultadoPorNombre,
    required this.equipoId,
    this.tipoFallaId,
    this.descripcionFalla,
    required this.estado,
    this.notasTecnico,
    this.fechaResolucion,
    this.equipo,
    this.tipoFalla,
    this.resultado,
    this.detalle,
    this.fallasDerivadas = const [],
  });

  factory TicketEquipmentItem.fromJson(Map<String, dynamic> json) {
    return TicketEquipmentItem(
      id: json['id'],
      version: json['version'] ?? 1,
      resultadoPorNombre: json['resultadoPorNombre'],
      equipoId: json['equipoId'],
      tipoFallaId: json['tipoFallaId'],
      descripcionFalla: json['descripcionFalla'],
      estado: json['estado'] ?? 'PENDIENTE',
      notasTecnico: json['notasTecnico'],
      fechaResolucion: json['fechaResolucion'] != null
          ? DateTime.parse(json['fechaResolucion'])
          : null,
      equipo: json['equipo'] != null
          ? EquipmentInfo.fromJson(json['equipo'])
          : null,
      tipoFalla: json['tipoFalla'] != null
          ? FallaType.fromJson(json['tipoFalla'])
          : null,
      resultado: json['resultado'],
      detalle: json['detalle'],
      fallasDerivadas:
          (json['fallasDerivadas'] as List?)
              ?.map((falla) => FallaDerivadaInfo.fromJson(falla))
              .toList() ??
          const [],
    );
  }

  String getEstadoDisplay() => humanizarEstado(estado);
}

class EquipmentInfo {
  final int id;
  final String? codigoQR;
  final String estado;
  final String estadoTecnico;
  final String estadoOperativo;
  final String? tipo;
  final String? marca;
  final String? modelo;
  final String? numeroSerie;

  EquipmentInfo({
    required this.id,
    this.codigoQR,
    required this.estado,
    this.estadoTecnico = 'OK',
    this.estadoOperativo = 'ACTIVO',
    this.tipo,
    this.marca,
    this.modelo,
    this.numeroSerie,
  });

  factory EquipmentInfo.fromJson(Map<String, dynamic> json) {
    return EquipmentInfo(
      id: json['id'],
      codigoQR: json['codigoQR'],
      estado: json['estadoOperativo'] ?? json['estado'] ?? 'ACTIVO',
      estadoTecnico: json['estadoTecnico'] ?? 'OK',
      estadoOperativo: json['estadoOperativo'] ?? json['estado'] ?? 'ACTIVO',
      tipo: json['tipo'] != null
          ? (json['tipo'] is Map ? json['tipo']['nombre'] : json['tipo'])
          : null,
      marca: json['marca'] != null
          ? (json['marca'] is Map ? json['marca']['nombre'] : json['marca'])
          : null,
      modelo: json['modelo'] != null
          ? (json['modelo'] is Map ? json['modelo']['nombre'] : json['modelo'])
          : null,
      numeroSerie: json['numeroSerie'],
    );
  }
}

class FallaType {
  final int id;
  final String nombre;
  final String? descripcion;

  FallaType({required this.id, required this.nombre, this.descripcion});

  factory FallaType.fromJson(Map<String, dynamic> json) {
    return FallaType(
      id: json['id'],
      nombre: json['nombre'],
      descripcion: json['descripcion'],
    );
  }
}

enum MessageStatus {
  sending, // Enviando (reloj o tick simple)
  sent, // Enviado (doble tick gris)
  read, // Leído (doble tick azul)
}

class TicketComment {
  final int id;
  final String mensaje;
  final DateTime createdAt;
  final String? autorNombre;
  final String? autorTipo; // 'PROFESOR', 'DOCENTE', 'SOPORTE_TECNICO'
  final MessageStatus status;
  final bool
  isOptimistic; // True si es un mensaje temporal (no confirmado por servidor)

  TicketComment({
    required this.id,
    required this.mensaje,
    required this.createdAt,
    this.autorNombre,
    this.autorTipo,
    this.status = MessageStatus.sent,
    this.isOptimistic = false,
  });

  factory TicketComment.fromJson(Map<String, dynamic> json) {
    return TicketComment(
      id: json['id'],
      mensaje: json['mensaje'] ?? json['contenido'] ?? '',
      createdAt: json['createdAt'] != null
          ? DateTime.parse(json['createdAt'])
          : DateTime.now(),
      autorNombre: json['autorNombre'] ?? json['autor'],
      autorTipo: json['autorTipo'],
      status: MessageStatus.sent, // Mensajes del servidor ya están enviados
      isOptimistic: false,
    );
  }

  // Crear mensaje optimista (temporal)
  TicketComment.optimistic({
    required this.mensaje,
    required this.autorNombre,
    required this.autorTipo,
  }) : id = DateTime.now().millisecondsSinceEpoch, // ID temporal
       createdAt = DateTime.now(),
       status = MessageStatus.sending,
       isOptimistic = true;

  // Copiar con nuevos valores
  TicketComment copyWith({int? id, MessageStatus? status, bool? isOptimistic}) {
    return TicketComment(
      id: id ?? this.id,
      mensaje: mensaje,
      createdAt: createdAt,
      autorNombre: autorNombre,
      autorTipo: autorTipo,
      status: status ?? this.status,
      isOptimistic: isOptimistic ?? this.isOptimistic,
    );
  }

  bool get esProfesor => autorTipo == 'PROFESOR' || autorTipo == 'DOCENTE';
  bool get esSoporte => autorTipo == 'SOPORTE_TECNICO';
}

class TicketReapertura {
  final int id;
  final String? reabiertoPor;
  final String? reabiertoPorNombre;
  final String? reabiertoPorTipo;
  final String motivo;
  final List<int> equiposReabiertos;
  final DateTime fechaReapertura;

  TicketReapertura({
    required this.id,
    this.reabiertoPor,
    this.reabiertoPorNombre,
    this.reabiertoPorTipo,
    required this.motivo,
    required this.equiposReabiertos,
    required this.fechaReapertura,
  });

  factory TicketReapertura.fromJson(Map<String, dynamic> json) {
    return TicketReapertura(
      id: json['id'],
      reabiertoPor: json['reabiertoPor'],
      reabiertoPorNombre: json['reabiertoPorNombre'],
      reabiertoPorTipo: json['reabiertoPorTipo'],
      motivo: json['motivo'] ?? '',
      equiposReabiertos:
          (json['equiposReabiertos'] as List?)?.map((e) => e as int).toList() ??
          [],
      fechaReapertura: json['fechaReapertura'] != null
          ? DateTime.parse(json['fechaReapertura'])
          : DateTime.now(),
    );
  }
}

/// Categoría de mantención con la que se clasificó una SOLICITUD, cuando el
/// detalle del ticket la trae completa (la lista solo trae su id).
class CategoriaMantencionInfo {
  final int id;
  final String nombre;

  const CategoriaMantencionInfo({required this.id, required this.nombre});

  factory CategoriaMantencionInfo.fromJson(Map<String, dynamic> json) {
    return CategoriaMantencionInfo(
      id: json['id'],
      nombre: json['nombre'] ?? '',
    );
  }
}

/// De qué equipo/solicitud nació una FALLA enlazada, cuando el detalle del
/// ticket la trae.
class SolicitudItemOrigenInfo {
  final int id;
  final int ticketId;
  final int equipoId;

  const SolicitudItemOrigenInfo({
    required this.id,
    required this.ticketId,
    required this.equipoId,
  });

  factory SolicitudItemOrigenInfo.fromJson(Map<String, dynamic> json) {
    return SolicitudItemOrigenInfo(
      id: json['id'],
      ticketId: json['ticketId'],
      equipoId: json['equipoId'],
    );
  }
}

/// Falla que soporte abrió desde un equipo CON_FALLA de una solicitud. Solo
/// lo trae el detalle del ticket (`GET /api/tickets/[id]`).
class FallaDerivadaInfo {
  final int id;
  final String titulo;
  final String estado;
  final DateTime fechaReporte;

  const FallaDerivadaInfo({
    required this.id,
    required this.titulo,
    required this.estado,
    required this.fechaReporte,
  });

  factory FallaDerivadaInfo.fromJson(Map<String, dynamic> json) {
    return FallaDerivadaInfo(
      id: json['id'],
      titulo: json['titulo'] ?? '',
      estado: json['estado'] ?? 'PENDIENTE',
      fechaReporte: json['fechaReporte'] != null
          ? DateTime.parse(json['fechaReporte'])
          : DateTime.now(),
    );
  }
}

/// Categoría activa del catálogo de mantenciones (`GET
/// /api/mantenciones/categorias`), para el selector al cerrar una solicitud
/// de laboratorio sin categoría.
class CategoriaMantencion {
  final int id;
  final String nombre;
  final String? descripcion;

  const CategoriaMantencion({
    required this.id,
    required this.nombre,
    this.descripcion,
  });

  factory CategoriaMantencion.fromJson(Map<String, dynamic> json) {
    return CategoriaMantencion(
      id: json['id'],
      nombre: json['nombre'] ?? '',
      descripcion: json['descripcion'],
    );
  }
}
