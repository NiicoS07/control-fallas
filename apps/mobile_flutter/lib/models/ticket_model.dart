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

  Ticket mergeServerJson(Map<String, dynamic> json) {
    final parentVersion = json['version'] as int?;
    final parentIsOlder = parentVersion != null && parentVersion < version;
    final parentJson = parentIsOlder ? <String, dynamic>{} : json;
    final incoming = Ticket.fromJson({...parentJson, 'itemsEquipo': null});
    final rawItems = json['itemsEquipo'] as List?;
    final patches = {
      if (rawItems != null)
        for (final raw in rawItems)
          raw['id'] as int: Map<String, dynamic>.from(raw as Map),
    };
    // Membership belongs to the parent. A stale/unversioned parent may
    // update known child aggregates but cannot add, remove or reorder items.
    final replaceMembership =
        rawItems != null && parentVersion != null && !parentIsOlder;
    final nextItems = replaceMembership
        ? rawItems.map((raw) {
            final patch = Map<String, dynamic>.from(raw as Map);
            final previous = itemsEquipo
                .where((i) => i.id == patch['id'])
                .firstOrNull;
            return previous?.mergeServerJson(
                  patch,
                  ticketVersion: parentVersion,
                ) ??
                TicketEquipmentItem.fromJson(
                  patch,
                  ticketVersion: parentVersion,
                );
          }).toList()
        : itemsEquipo.map((previous) {
            final patch = patches[previous.id];
            return patch == null
                ? previous
                : previous.mergeServerJson(patch, ticketVersion: parentVersion);
          }).toList();
    return Ticket(
      id: parentJson.containsKey('id') ? incoming.id : id,
      titulo: parentJson.containsKey('titulo') ? incoming.titulo : titulo,
      descripcion: parentJson.containsKey('descripcion')
          ? incoming.descripcion
          : descripcion,
      estado: parentJson.containsKey('estado') ? incoming.estado : estado,
      prioridad: parentJson.containsKey('prioridad')
          ? incoming.prioridad
          : prioridad,
      fechaCreacion: parentJson.containsKey('fechaReporte')
          ? incoming.fechaCreacion
          : fechaCreacion,
      asignado: parentJson.containsKey('asignadoA')
          ? incoming.asignado
          : asignado,
      reportadoPorNombre: parentJson.containsKey('reportadoPorNombre')
          ? incoming.reportadoPorNombre
          : reportadoPorNombre,
      itemsEquipo: nextItems,
      laboratorioId: parentJson.containsKey('laboratorioId')
          ? incoming.laboratorioId
          : laboratorioId,
      aulaId: parentJson.containsKey('aulaId') ? incoming.aulaId : aulaId,
      comentarios: parentJson.containsKey('comentarios')
          ? incoming.comentarios
          : comentarios,
      reaperturas: parentJson.containsKey('reaperturas')
          ? incoming.reaperturas
          : reaperturas,
      fechaCierre: parentJson.containsKey('fechaCierre')
          ? incoming.fechaCierre
          : fechaCierre,
      tipo: parentJson.containsKey('tipo') ? incoming.tipo : tipo,
      mantencionProgramada: parentJson.containsKey('mantencionProgramada')
          ? incoming.mantencionProgramada
          : mantencionProgramada,
      periodo: parentJson.containsKey('periodo') ? incoming.periodo : periodo,
      version: parentJson.containsKey('version') ? incoming.version : version,
      asignaciones: parentJson.containsKey('asignaciones')
          ? incoming.asignaciones
          : asignaciones,
      solicitudOrigenId: parentJson.containsKey('solicitudOrigenId')
          ? incoming.solicitudOrigenId
          : solicitudOrigenId,
      mantencionesDerivadas: parentJson.containsKey('mantencionesDerivadas')
          ? incoming.mantencionesDerivadas
          : mantencionesDerivadas,
      alcanceEspacioCompleto: parentJson.containsKey('alcanceEspacioCompleto')
          ? incoming.alcanceEspacioCompleto
          : alcanceEspacioCompleto,
      cerradoConExcepciones: parentJson.containsKey('cerradoConExcepciones')
          ? incoming.cerradoConExcepciones
          : cerradoConExcepciones,
      categoriaMantencionId: parentJson.containsKey('categoriaMantencionId')
          ? incoming.categoriaMantencionId
          : categoriaMantencionId,
      categoriaMantencion: parentJson.containsKey('categoriaMantencion')
          ? incoming.categoriaMantencion
          : categoriaMantencion,
      solicitudItemOrigen: parentJson.containsKey('solicitudItemOrigen')
          ? incoming.solicitudItemOrigen
          : solicitudItemOrigen,
    );
  }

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
              ?.map(
                (item) => TicketEquipmentItem.fromJson(
                  item,
                  ticketVersion: json['version'] as int?,
                ),
              )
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
  final int? fallasDerivadasTicketVersion;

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
    this.fallasDerivadasTicketVersion,
  });

  TicketEquipmentItem mergeServerJson(
    Map<String, dynamic> json, {
    int? ticketVersion,
  }) {
    final incomingVersion = json['version'] as int?;
    final itemJson = incomingVersion == null || incomingVersion < version
        ? <String, dynamic>{}
        : json;
    final incoming = TicketEquipmentItem.fromJson({
      'id': id,
      'equipoId': equipoId,
      ...itemJson,
    });
    // Linked failures change Ticket.version without changing Item.version.
    // Their snapshot must therefore be ordered by its parent context.
    final acceptFailures =
        json.containsKey('fallasDerivadas') &&
        (ticketVersion == null
            ? fallasDerivadasTicketVersion == null
            : fallasDerivadasTicketVersion == null ||
                  ticketVersion >= fallasDerivadasTicketVersion!);
    final failurePatches = {
      for (final raw in json['fallasDerivadas'] as List? ?? const [])
        raw['id'] as int: Map<String, dynamic>.from(raw as Map),
    };
    final previousFailures = {
      for (final failure in fallasDerivadas) failure.id: failure,
    };
    final failureIds = acceptFailures
        ? failurePatches.keys
        : previousFailures.keys;
    final nextFailures = failureIds.map((id) {
      final previous = previousFailures[id];
      final patch = failurePatches[id];
      if (previous == null) return FallaDerivadaInfo.fromJson(patch!);
      return patch == null
          ? previous
          : previous.mergeServerJson(patch, allowUnversioned: acceptFailures);
    }).toList();
    return TicketEquipmentItem(
      id: itemJson.containsKey('id') ? incoming.id : id,
      version: itemJson.containsKey('version') ? incoming.version : version,
      resultadoPorNombre: itemJson.containsKey('resultadoPorNombre')
          ? incoming.resultadoPorNombre
          : resultadoPorNombre,
      equipoId: itemJson.containsKey('equipoId') ? incoming.equipoId : equipoId,
      tipoFallaId: itemJson.containsKey('tipoFallaId')
          ? incoming.tipoFallaId
          : tipoFallaId,
      descripcionFalla: itemJson.containsKey('descripcionFalla')
          ? incoming.descripcionFalla
          : descripcionFalla,
      estado: itemJson.containsKey('estado') ? incoming.estado : estado,
      notasTecnico: itemJson.containsKey('notasTecnico')
          ? incoming.notasTecnico
          : notasTecnico,
      fechaResolucion: itemJson.containsKey('fechaResolucion')
          ? incoming.fechaResolucion
          : fechaResolucion,
      equipo: json['equipo'] is Map
          ? equipo?.mergeServerJson(
                  Map<String, dynamic>.from(json['equipo']),
                ) ??
                EquipmentInfo.fromJson(
                  Map<String, dynamic>.from(json['equipo']),
                )
          : equipo,
      tipoFalla: itemJson.containsKey('tipoFalla')
          ? incoming.tipoFalla
          : tipoFalla,
      resultado: itemJson.containsKey('resultado')
          ? incoming.resultado
          : resultado,
      detalle: itemJson.containsKey('detalle') ? incoming.detalle : detalle,
      fallasDerivadas: nextFailures,
      fallasDerivadasTicketVersion: acceptFailures
          ? ticketVersion
          : fallasDerivadasTicketVersion,
    );
  }

  factory TicketEquipmentItem.fromJson(
    Map<String, dynamic> json, {
    int? ticketVersion,
  }) {
    return TicketEquipmentItem(
      fallasDerivadasTicketVersion: json.containsKey('fallasDerivadas')
          ? ticketVersion
          : null,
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
  final int? version;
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
    this.version,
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

  EquipmentInfo mergeServerJson(Map<String, dynamic> json) {
    final incomingVersion = json['version'] as int?;
    // An absent version is unknown, never confirmation of the cached version.
    if (version != null &&
        (incomingVersion == null || incomingVersion < version!)) {
      return this;
    }
    final incoming = EquipmentInfo.fromJson({'id': id, ...json});
    return EquipmentInfo(
      version: json['version'] ?? version,
      id: json.containsKey('id') ? incoming.id : id,
      codigoQR: json.containsKey('codigoQR') ? incoming.codigoQR : codigoQR,
      estado: json.containsKey('estado') ? incoming.estado : estado,
      estadoTecnico: json.containsKey('estadoTecnico')
          ? incoming.estadoTecnico
          : estadoTecnico,
      estadoOperativo: json.containsKey('estadoOperativo')
          ? incoming.estadoOperativo
          : estadoOperativo,
      tipo: json.containsKey('tipo') ? incoming.tipo : tipo,
      marca: json.containsKey('marca') ? incoming.marca : marca,
      modelo: json.containsKey('modelo') ? incoming.modelo : modelo,
      numeroSerie: json.containsKey('numeroSerie')
          ? incoming.numeroSerie
          : numeroSerie,
    );
  }

  factory EquipmentInfo.fromJson(Map<String, dynamic> json) {
    return EquipmentInfo(
      version: json['version'] as int?,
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
  final int? version;
  final String titulo;
  final String estado;
  final DateTime fechaReporte;

  const FallaDerivadaInfo({
    required this.id,
    this.version,
    required this.titulo,
    required this.estado,
    required this.fechaReporte,
  });

  FallaDerivadaInfo mergeServerJson(
    Map<String, dynamic> json, {
    required bool allowUnversioned,
  }) {
    final incomingVersion = json['version'] as int?;
    if (incomingVersion == null) {
      if (version != null || !allowUnversioned) return this;
    } else if (version != null && incomingVersion < version!) {
      return this;
    }
    return FallaDerivadaInfo(
      id: id,
      version: incomingVersion ?? version,
      titulo: json.containsKey('titulo') ? json['titulo'] : titulo,
      estado: json.containsKey('estado') ? json['estado'] : estado,
      fechaReporte: json['fechaReporte'] == null
          ? fechaReporte
          : DateTime.parse(json['fechaReporte']),
    );
  }

  factory FallaDerivadaInfo.fromJson(Map<String, dynamic> json) {
    return FallaDerivadaInfo(
      id: json['id'],
      version: json['version'] as int?,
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
