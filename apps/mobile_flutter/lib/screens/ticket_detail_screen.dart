import 'package:flutter/material.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';
import '../services/api_service.dart';
import '../models/ticket_model.dart';
import 'qr_scanner_screen.dart';
import 'lab_map_screen.dart';

class TicketDetailScreen extends StatefulWidget {
  final Ticket ticket;

  const TicketDetailScreen({
    Key? key,
    required this.ticket,
  }) : super(key: key);

  @override
  State<TicketDetailScreen> createState() => _TicketDetailScreenState();
}

class _TicketDetailScreenState extends State<TicketDetailScreen> {
  final ApiService _apiService = ApiService();
  final TextEditingController _commentController = TextEditingController();
  late Ticket _ticket;
  bool _isLoading = false;
  bool _repairStarted = false;

  @override
  void initState() {
    super.initState();
    _ticket = widget.ticket;
    _repairStarted = _ticket.estado == 'EN_REVISION';
  }

  @override
  void dispose() {
    _commentController.dispose();
    super.dispose();
  }

  Color _getStatusColor(String estado) {
    switch (estado) {
      case 'PENDIENTE':
        return Colors.grey;
      case 'EN_REVISION':
        return Colors.blue;
      case 'REPARADO':
        return Colors.green;
      case 'CERRADO':
        return Colors.grey[800]!;
      default:
        return Colors.grey;
    }
  }

  Color _getPriorityColor(String prioridad) {
    switch (prioridad) {
      case 'CRITICA':
        return Colors.red;
      case 'ALTA':
        return Colors.orange;
      case 'MEDIA':
        return Colors.yellow[700]!;
      case 'BAJA':
        return Colors.green;
      default:
        return Colors.grey;
    }
  }

  Future<void> _scanQRToStartRepair() async {
    final result = await Navigator.of(context).push<String>(
      MaterialPageRoute(
        builder: (_) => const QRScannerScreen(returnCodeOnly: true),
      ),
    );

    if (result != null && mounted) {
      // Verificar que el QR escaneado corresponde a un equipo del ticket
      final equipoEncontrado = _ticket.itemsEquipo.any(
        (item) => item.equipo?.codigoQR == result,
      );

      if (!equipoEncontrado) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
                'Este equipo no pertenece al ticket. Escanea uno de los equipos listados.'),
            backgroundColor: Colors.orange,
            duration: Duration(seconds: 4),
          ),
        );
        return;
      }

      setState(() {
        _isLoading = true;
      });

      try {
        // Primero obtener el ID del equipo escaneado
        final equipoItem = _ticket.itemsEquipo.firstWhere(
          (item) => item.equipo?.codigoQR == result,
        );

        // Actualizar estado del equipo a EN_REPARACION
        await _apiService.updateEquipmentStatus(
          equipoItem.equipoId,
          'EN_REPARACION',
        );

        // Actualizar ticket a EN_REVISION
        await _apiService.updateTicketStatus(_ticket.id, 'EN_REVISION');

        setState(() {
          _ticket = Ticket(
            id: _ticket.id,
            titulo: _ticket.titulo,
            descripcion: _ticket.descripcion,
            estado: 'EN_REVISION',
            prioridad: _ticket.prioridad,
            fechaCreacion: _ticket.fechaCreacion,
            asignado: _ticket.asignado,
            reportadoPorNombre: _ticket.reportadoPorNombre,
            itemsEquipo: _ticket.itemsEquipo,
            laboratorioId: _ticket.laboratorioId,
            aulaId: _ticket.aulaId,
            comentarios: _ticket.comentarios,
          );
          _repairStarted = true;
          _isLoading = false;
        });

        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Reparación iniciada. Equipo marcado en reparación.'),
              backgroundColor: Colors.green,
            ),
          );
        }
      } catch (e) {
        setState(() {
          _isLoading = false;
        });
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text('Error al iniciar reparación: $e'),
              backgroundColor: Colors.red,
            ),
          );
        }
      }
    }
  }

  Future<void> _addComment() async {
    if (_commentController.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('El comentario no puede estar vacío'),
          backgroundColor: Colors.orange,
        ),
      );
      return;
    }

    setState(() {
      _isLoading = true;
    });

    try {
      await _apiService.addComment(_ticket.id, _commentController.text.trim());
      _commentController.clear();
      setState(() {
        _isLoading = false;
      });

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Comentario agregado'),
            backgroundColor: Colors.green,
          ),
        );
      }
    } catch (e) {
      setState(() {
        _isLoading = false;
      });
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Error al agregar comentario: $e'),
            backgroundColor: Colors.red,
          ),
        );
      }
    }
  }

  Future<void> _markAsResolved() async {
    setState(() {
      _isLoading = true;
    });

    try {
      await _apiService.updateTicketStatus(_ticket.id, 'REPARADO');
      setState(() {
        _ticket = Ticket(
          id: _ticket.id,
          titulo: _ticket.titulo,
          descripcion: _ticket.descripcion,
          estado: 'REPARADO',
          prioridad: _ticket.prioridad,
          fechaCreacion: _ticket.fechaCreacion,
          asignado: _ticket.asignado,
          reportadoPorNombre: _ticket.reportadoPorNombre,
          itemsEquipo: _ticket.itemsEquipo,
          laboratorioId: _ticket.laboratorioId,
          aulaId: _ticket.aulaId,
          comentarios: _ticket.comentarios,
        );
        _isLoading = false;
      });

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Ticket marcado como resuelto'),
            backgroundColor: Colors.green,
          ),
        );
      }
    } catch (e) {
      setState(() {
        _isLoading = false;
      });
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Error al marcar como resuelto: $e'),
            backgroundColor: Colors.red,
          ),
        );
      }
    }
  }

  Future<void> _closeTicket() async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: const Color(0xFF1e293b),
        title: const Text(
          '¿Cerrar ticket?',
          style: TextStyle(color: Color(0xFFf8fafc)),
        ),
        content: const Text(
          'Esta acción marcará el ticket como cerrado y los equipos como activos. ¿Deseas continuar?',
          style: TextStyle(color: Color(0xFF94a3b8)),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text(
              'Cancelar',
              style: TextStyle(color: Color(0xFF94a3b8)),
            ),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(context).pop(true),
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFFf97316),
              foregroundColor: const Color(0xFF0f172a),
            ),
            child: const Text('Cerrar Ticket'),
          ),
        ],
      ),
    );

    if (confirm == true) {
      setState(() {
        _isLoading = true;
      });

      try {
        await _apiService.closeTicket(_ticket.id);
        setState(() {
          _ticket = Ticket(
            id: _ticket.id,
            titulo: _ticket.titulo,
            descripcion: _ticket.descripcion,
            estado: 'CERRADO',
            prioridad: _ticket.prioridad,
            fechaCreacion: _ticket.fechaCreacion,
            asignado: _ticket.asignado,
            reportadoPorNombre: _ticket.reportadoPorNombre,
            itemsEquipo: _ticket.itemsEquipo,
            laboratorioId: _ticket.laboratorioId,
            aulaId: _ticket.aulaId,
            comentarios: _ticket.comentarios,
          );
          _isLoading = false;
        });

        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Ticket cerrado exitosamente'),
              backgroundColor: Colors.green,
            ),
          );
        }
      } catch (e) {
        setState(() {
          _isLoading = false;
        });
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text('Error al cerrar ticket: $e'),
              backgroundColor: Colors.red,
            ),
          );
        }
      }
    }
  }

  void _viewEquipmentOnMap() {
    final labId = _ticket.laboratorioId ?? _ticket.aulaId;
    if (labId != null && _ticket.itemsEquipo.isNotEmpty) {
      Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => LabMapScreen(
            laboratorioId: labId,
            highlightEquipoId: _ticket.itemsEquipo.first.equipoId,
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF0f172a),
      appBar: AppBar(
        title: const Text(
          'Detalles del Ticket',
          style: TextStyle(
            fontWeight: FontWeight.bold,
            color: Color(0xFFf8fafc),
          ),
        ),
        backgroundColor: const Color(0xFF1e293b),
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back, color: Color(0xFFf8fafc)),
          onPressed: () => Navigator.of(context).pop(),
        ),
      ),
      body: _isLoading
          ? const Center(
              child: SpinKitFadingCircle(
                color: Color(0xFFf97316),
                size: 50.0,
              ),
            )
          : SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // Header con título y estado
                  Card(
                    color: const Color(0xFF1e293b),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                      side: const BorderSide(
                        color: Color(0xFF334155),
                        width: 1,
                      ),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            _ticket.titulo,
                            style: const TextStyle(
                              color: Color(0xFFf8fafc),
                              fontSize: 20,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(height: 12),
                          Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 12,
                                  vertical: 6,
                                ),
                                decoration: BoxDecoration(
                                  color: _getStatusColor(_ticket.estado)
                                      .withOpacity(0.2),
                                  borderRadius: BorderRadius.circular(6),
                                ),
                                child: Text(
                                  _ticket.getEstadoDisplay(),
                                  style: TextStyle(
                                    color: _getStatusColor(_ticket.estado),
                                    fontSize: 14,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 12),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 12,
                                  vertical: 6,
                                ),
                                decoration: BoxDecoration(
                                  color: _getPriorityColor(_ticket.prioridad)
                                      .withOpacity(0.2),
                                  borderRadius: BorderRadius.circular(6),
                                  border: Border.all(
                                    color: _getPriorityColor(_ticket.prioridad),
                                    width: 1,
                                  ),
                                ),
                                child: Text(
                                  _ticket.getPrioridadDisplay(),
                                  style: TextStyle(
                                    color: _getPriorityColor(_ticket.prioridad),
                                    fontSize: 14,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 12),
                          Row(
                            children: [
                              const Icon(
                                Icons.access_time,
                                size: 16,
                                color: Color(0xFF64748b),
                              ),
                              const SizedBox(width: 6),
                              Text(
                                '${_ticket.fechaCreacion.day}/${_ticket.fechaCreacion.month}/${_ticket.fechaCreacion.year}',
                                style: const TextStyle(
                                  color: Color(0xFF64748b),
                                  fontSize: 14,
                                ),
                              ),
                              if (_ticket.reportadoPorNombre != null) ...[
                                const SizedBox(width: 16),
                                const Icon(
                                  Icons.person,
                                  size: 16,
                                  color: Color(0xFF64748b),
                                ),
                                const SizedBox(width: 6),
                                Text(
                                  _ticket.reportadoPorNombre!,
                                  style: const TextStyle(
                                    color: Color(0xFF64748b),
                                    fontSize: 14,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),

                  const SizedBox(height: 16),

                  // Descripción
                  if (_ticket.descripcion != null &&
                      _ticket.descripcion!.isNotEmpty)
                    Card(
                      color: const Color(0xFF1e293b),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                        side: const BorderSide(
                          color: Color(0xFF334155),
                          width: 1,
                        ),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'Descripción General',
                              style: TextStyle(
                                color: Color(0xFFf8fafc),
                                fontSize: 18,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                            const SizedBox(height: 12),
                            Text(
                              _ticket.descripcion!,
                              style: const TextStyle(
                                color: Color(0xFF94a3b8),
                                fontSize: 16,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),

                  const SizedBox(height: 16),

                  // Equipos afectados con fallas
                  if (_ticket.itemsEquipo.isNotEmpty)
                    Card(
                      color: const Color(0xFF1e293b),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                        side: const BorderSide(
                          color: Color(0xFF334155),
                          width: 1,
                        ),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                const Text(
                                  'Equipos Afectados',
                                  style: TextStyle(
                                    color: Color(0xFFf8fafc),
                                    fontSize: 18,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 4,
                                  ),
                                  decoration: BoxDecoration(
                                    color: const Color(0xFFf97316),
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                  child: Text(
                                    '${_ticket.itemsEquipo.length}',
                                    style: const TextStyle(
                                      color: Color(0xFF0f172a),
                                      fontSize: 12,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 16),
                            ..._ticket.itemsEquipo.map((item) {
                              return Container(
                                margin: const EdgeInsets.only(bottom: 12),
                                padding: const EdgeInsets.all(16),
                                decoration: BoxDecoration(
                                  color: const Color(0xFF0f172a).withOpacity(0.5),
                                  borderRadius: BorderRadius.circular(8),
                                  border: Border.all(
                                    color: const Color(0xFF334155),
                                    width: 1,
                                  ),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      children: [
                                        const Icon(
                                          Icons.computer,
                                          color: Color(0xFFf97316),
                                          size: 24,
                                        ),
                                        const SizedBox(width: 12),
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                item.equipo?.tipo ??
                                                    'Equipo #${item.equipoId}',
                                                style: const TextStyle(
                                                  color: Color(0xFFf8fafc),
                                                  fontSize: 16,
                                                  fontWeight: FontWeight.w600,
                                                ),
                                              ),
                                              if (item.equipo?.marca != null ||
                                                  item.equipo?.modelo != null)
                                                Text(
                                                  [
                                                    item.equipo?.marca,
                                                    item.equipo?.modelo
                                                  ]
                                                      .where((e) => e != null)
                                                      .join(' - '),
                                                  style: const TextStyle(
                                                    color: Color(0xFF64748b),
                                                    fontSize: 14,
                                                  ),
                                                ),
                                            ],
                                          ),
                                        ),
                                      ],
                                    ),
                                    if (item.tipoFalla != null) ...[
                                      const SizedBox(height: 12),
                                      Container(
                                        padding: const EdgeInsets.all(12),
                                        decoration: BoxDecoration(
                                          color: Colors.red.withOpacity(0.1),
                                          borderRadius: BorderRadius.circular(6),
                                          border: Border.all(
                                            color: Colors.red.withOpacity(0.3),
                                          ),
                                        ),
                                        child: Row(
                                          children: [
                                            const Icon(
                                              Icons.warning_rounded,
                                              color: Colors.red,
                                              size: 20,
                                            ),
                                            const SizedBox(width: 8),
                                            Expanded(
                                              child: Column(
                                                crossAxisAlignment:
                                                    CrossAxisAlignment.start,
                                                children: [
                                                  Text(
                                                    item.tipoFalla!.nombre,
                                                    style: const TextStyle(
                                                      color: Colors.red,
                                                      fontSize: 14,
                                                      fontWeight: FontWeight.bold,
                                                    ),
                                                  ),
                                                  if (item.descripcionFalla !=
                                                      null)
                                                    Padding(
                                                      padding:
                                                          const EdgeInsets.only(
                                                              top: 4),
                                                      child: Text(
                                                        item.descripcionFalla!,
                                                        style: TextStyle(
                                                          color: Colors
                                                              .red[200],
                                                          fontSize: 12,
                                                        ),
                                                      ),
                                                    ),
                                                ],
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                    ],
                                  ],
                                ),
                              );
                            }).toList(),
                          ],
                        ),
                      ),
                    ),

                  const SizedBox(height: 16),

                  // Ver en mapa
                  if (_ticket.laboratorioId != null || _ticket.aulaId != null)
                    Card(
                      color: const Color(0xFF1e293b),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                        side: const BorderSide(
                          color: Color(0xFF334155),
                          width: 1,
                        ),
                      ),
                      child: InkWell(
                        onTap: _viewEquipmentOnMap,
                        borderRadius: BorderRadius.circular(12),
                        child: Padding(
                          padding: const EdgeInsets.all(20),
                          child: Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFf97316)
                                      .withOpacity(0.2),
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: const Icon(
                                  Icons.map,
                                  color: Color(0xFFf97316),
                                  size: 28,
                                ),
                              ),
                              const SizedBox(width: 16),
                              const Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'Ver Ubicación en Mapa',
                                      style: TextStyle(
                                        color: Color(0xFFf8fafc),
                                        fontSize: 18,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                    SizedBox(height: 4),
                                    Text(
                                      'Ver equipos en el layout del laboratorio',
                                      style: TextStyle(
                                        color: Color(0xFF94a3b8),
                                        fontSize: 14,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              const Icon(
                                Icons.arrow_forward_ios,
                                color: Color(0xFF64748b),
                                size: 20,
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),

                  const SizedBox(height: 16),

                  // Acciones según el estado
                  Card(
                    color: const Color(0xFF1e293b),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                      side: const BorderSide(
                        color: Color(0xFF334155),
                        width: 1,
                      ),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text(
                            'Acciones',
                            style: TextStyle(
                              color: Color(0xFFf8fafc),
                              fontSize: 18,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(height: 16),

                          // Iniciar reparación (solo si está PENDIENTE)
                          if (_ticket.estado == 'PENDIENTE')
                            SizedBox(
                              width: double.infinity,
                              child: ElevatedButton.icon(
                                onPressed: _scanQRToStartRepair,
                                icon: const Icon(Icons.qr_code_scanner),
                                label: const Text('Escanear QR para Comenzar'),
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: const Color(0xFFf97316),
                                  foregroundColor: const Color(0xFF0f172a),
                                  padding: const EdgeInsets.symmetric(
                                    vertical: 16,
                                  ),
                                ),
                              ),
                            ),

                          // Zona de reparación (si está EN_REVISION)
                          if (_repairStarted && _ticket.estado == 'EN_REVISION') ...[
                            // Comentarios durante reparación
                            Container(
                              padding: const EdgeInsets.all(16),
                              decoration: BoxDecoration(
                                color: Colors.blue.withOpacity(0.1),
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(
                                  color: Colors.blue.withOpacity(0.3),
                                ),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Row(
                                    children: [
                                      Icon(
                                        Icons.build,
                                        color: Colors.blue,
                                        size: 20,
                                      ),
                                      SizedBox(width: 8),
                                      Text(
                                        'En Reparación',
                                        style: TextStyle(
                                          color: Colors.blue,
                                          fontSize: 16,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 12),
                                  TextField(
                                    controller: _commentController,
                                    maxLines: 3,
                                    style:
                                        const TextStyle(color: Color(0xFFf8fafc)),
                                    decoration: InputDecoration(
                                      hintText:
                                          'Agregar comentario sobre la reparación...',
                                      hintStyle: const TextStyle(
                                        color: Color(0xFF64748b),
                                      ),
                                      filled: true,
                                      fillColor: const Color(0xFF0f172a),
                                      border: OutlineInputBorder(
                                        borderRadius: BorderRadius.circular(8),
                                        borderSide: const BorderSide(
                                          color: Color(0xFF334155),
                                        ),
                                      ),
                                      enabledBorder: OutlineInputBorder(
                                        borderRadius: BorderRadius.circular(8),
                                        borderSide: const BorderSide(
                                          color: Color(0xFF334155),
                                        ),
                                      ),
                                      focusedBorder: OutlineInputBorder(
                                        borderRadius: BorderRadius.circular(8),
                                        borderSide: const BorderSide(
                                          color: Colors.blue,
                                          width: 2,
                                        ),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(height: 12),
                                  SizedBox(
                                    width: double.infinity,
                                    child: ElevatedButton.icon(
                                      onPressed: _addComment,
                                      icon: const Icon(Icons.send),
                                      label: const Text('Agregar Comentario'),
                                      style: ElevatedButton.styleFrom(
                                        backgroundColor: Colors.blue,
                                        foregroundColor: Colors.white,
                                        padding: const EdgeInsets.symmetric(
                                          vertical: 14,
                                        ),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(height: 16),
                            SizedBox(
                              width: double.infinity,
                              child: ElevatedButton.icon(
                                onPressed: _markAsResolved,
                                icon: const Icon(Icons.check_circle),
                                label: const Text('Marcar como Resuelto'),
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: Colors.green,
                                  foregroundColor: Colors.white,
                                  padding: const EdgeInsets.symmetric(
                                    vertical: 16,
                                  ),
                                ),
                              ),
                            ),
                          ],

                          // Cerrar ticket (si está REPARADO)
                          if (_ticket.estado == 'REPARADO')
                            SizedBox(
                              width: double.infinity,
                              child: ElevatedButton.icon(
                                onPressed: _closeTicket,
                                icon: const Icon(Icons.close),
                                label: const Text('Cerrar Ticket'),
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: Colors.grey[700],
                                  foregroundColor: Colors.white,
                                  padding: const EdgeInsets.symmetric(
                                    vertical: 16,
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),

                  const SizedBox(height: 80),
                ],
              ),
            ),
    );
  }
}
