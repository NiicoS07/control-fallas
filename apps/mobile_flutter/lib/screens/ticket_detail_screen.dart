import 'package:flutter/material.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';
import '../services/api_service.dart';
import '../models/ticket_model.dart';
import '../theme/app_theme.dart';
import 'qr_scanner_screen.dart';
import 'lab_map_screen.dart';
import 'ticket_chat_screen.dart';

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
  late Ticket _ticket;
  bool _isLoading = false;
  Map<int, TextEditingController> _notesControllers = {};

  @override
  void initState() {
    super.initState();
    _ticket = widget.ticket;
    // Inicializar controladores para cada equipo EN_REVISION
    for (var item in _ticket.itemsEquipo) {
      if (item.estado == 'EN_REVISION') {
        _notesControllers[item.id] = TextEditingController(text: item.notasTecnico ?? '');
      }
    }
  }

  @override
  void dispose() {
    // Liberar controladores
    for (var controller in _notesControllers.values) {
      controller.dispose();
    }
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

  Color _getItemStatusColor(String estado) {
    switch (estado) {
      case 'PENDIENTE':
        return Colors.amber;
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

  // Recargar ticket desde el servidor
  Future<void> _reloadTicket() async {
    setState(() {
      _isLoading = true;
    });

    try {
      final tickets = await _apiService.getAssignedTickets();
      final updatedTicket = tickets.firstWhere(
        (t) => t['id'] == _ticket.id,
        orElse: () => null,
      );

      if (updatedTicket != null && mounted) {
        setState(() {
          _ticket = Ticket.fromJson(updatedTicket);
          _isLoading = false;
        });

        // Actualizar controladores de notas
        for (var item in _ticket.itemsEquipo) {
          if (item.estado == 'EN_REVISION' && !_notesControllers.containsKey(item.id)) {
            _notesControllers[item.id] = TextEditingController(text: item.notasTecnico ?? '');
          }
        }
      }
    } catch (e) {
      setState(() {
        _isLoading = false;
      });
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Error al recargar ticket: $e'),
            backgroundColor: Colors.red,
          ),
        );
      }
    }
  }

  // Escanear QR e iniciar reparación de un item específico
  Future<void> _scanQRForItem(TicketEquipmentItem item) async {
    final result = await Navigator.of(context).push<String>(
      MaterialPageRoute(
        builder: (_) => const QRScannerScreen(returnCodeOnly: true),
      ),
    );

    if (result != null && mounted) {
      setState(() {
        _isLoading = true;
      });

      try {
        final response = await _apiService.startItemRepair(item.id, result);

        // Si ya estaba en reparación, solo mostrar mensaje
        if (response['alreadyInRepair'] == true) {
          if (mounted) {
            ScaffoldMessenger.of(context).showSnackBar(
              const SnackBar(
                content: Text('Este equipo ya está en reparación'),
                backgroundColor: Colors.orange,
                duration: Duration(seconds: 2),
              ),
            );
          }
        } else {
          if (mounted) {
            ScaffoldMessenger.of(context).showSnackBar(
              const SnackBar(
                content: Text('Reparación iniciada. Equipo marcado en reparación.'),
                backgroundColor: Colors.green,
              ),
            );
          }
        }

        // Recargar ticket
        await _reloadTicket();
      } catch (e) {
        setState(() {
          _isLoading = false;
        });
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text('Error: $e'),
              backgroundColor: Colors.red,
              duration: const Duration(seconds: 4),
            ),
          );
        }
      }
    }
  }

  // Marcar item como resuelto
  Future<void> _markItemResolved(TicketEquipmentItem item) async {
    setState(() {
      _isLoading = true;
    });

    try {
      final notas = _notesControllers[item.id]?.text.trim();
      final response = await _apiService.markItemResolved(
        item.id,
        notasTecnico: notas,
      );

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              response['allItemsResolved'] == true
                  ? 'Equipo resuelto. ¡Todos los equipos están reparados!'
                  : 'Equipo marcado como resuelto',
            ),
            backgroundColor: Colors.green,
          ),
        );
      }

      // Recargar ticket
      await _reloadTicket();
    } catch (e) {
      setState(() {
        _isLoading = false;
      });
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Error: $e'),
            backgroundColor: Colors.red,
          ),
        );
      }
    }
  }

  // Liberar ticket (quitar asignación)
  Future<void> _liberarTicket() async {
    final palette = context.palette;
    final confirm = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: palette.secondary,
        title: Text(
          '¿Liberar este ticket?',
          style: TextStyle(color: palette.foreground),
        ),
        content: Text(
          'El ticket volverá a estado PENDIENTE y estará disponible para que otro técnico lo tome.',
          style: TextStyle(color: palette.mutedForeground),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(
              'Cancelar',
              style: TextStyle(color: palette.mutedForeground),
            ),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(context).pop(true),
            style: ElevatedButton.styleFrom(
              backgroundColor: Colors.orange[700],
              foregroundColor: Colors.white,
            ),
            child: Text('Liberar'),
          ),
        ],
      ),
    );

    if (confirm == true) {
      setState(() {
        _isLoading = true;
      });

      try {
        await _apiService.liberarTicket(_ticket.id);

        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Ticket liberado exitosamente'),
              backgroundColor: Colors.orange,
            ),
          );

          // Volver a la pantalla anterior
          Navigator.of(context).pop();
        }
      } catch (e) {
        if (mounted) {
          setState(() {
            _isLoading = false;
          });

          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text('Error: ${e.toString().replaceAll('Exception: ', '')}'),
              backgroundColor: Colors.red,
            ),
          );
        }
      }
    }
  }

  // Cerrar ticket (solo cuando todos los items están REPARADO)
  Future<void> _closeTicket() async {
    final palette = context.palette;
    final confirm = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: palette.secondary,
        title: Text(
          '¿Cerrar ticket?',
          style: TextStyle(color: palette.foreground),
        ),
        content: Text(
          'Esta acción marcará el ticket como cerrado y los equipos como activos. ¿Deseas continuar?',
          style: TextStyle(color: palette.mutedForeground),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(
              'Cancelar',
              style: TextStyle(color: palette.mutedForeground),
            ),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(context).pop(true),
            style: ElevatedButton.styleFrom(
              backgroundColor: palette.primary,
              foregroundColor: palette.background,
            ),
            child: Text('Cerrar Ticket'),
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

        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Ticket cerrado exitosamente'),
              backgroundColor: Colors.green,
            ),
          );
          // Volver a la pantalla anterior
          Navigator.of(context).pop();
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
    final palette = context.palette;
    final textTheme = Theme.of(context).textTheme;
    // Verificar si todos los items están REPARADO
    final allItemsResolved = _ticket.itemsEquipo.isNotEmpty &&
        _ticket.itemsEquipo.every((item) => item.estado == 'REPARADO');

    return Scaffold(
      backgroundColor: palette.background,
      appBar: AppBar(
        backgroundColor: palette.background,
        surfaceTintColor: Colors.transparent,
        title: Text(
          'Detalles del Ticket',
          style: textTheme.titleLarge?.copyWith(
            fontWeight: FontWeight.bold,
            color: palette.foreground,
          ),
        ),
        leading: IconButton(
          icon: Icon(Icons.arrow_back, color: palette.foreground),
          onPressed: () => Navigator.of(context).pop(),
        ),
        actions: [
          IconButton(
            icon: Icon(Icons.refresh, color: palette.foreground),
            onPressed: _reloadTicket,
            tooltip: 'Recargar',
          ),
        ],
      ),
      body: _isLoading
          ? Center(
              child: SpinKitFadingCircle(
                color: palette.primary,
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
                    color: palette.secondary,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                      side: BorderSide(
                        color: palette.border,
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
                            style: TextStyle(
                              color: palette.foreground,
                              fontSize: 20,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          SizedBox(height: 12),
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
                              SizedBox(width: 12),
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
                          SizedBox(height: 12),
                          Row(
                            children: [
                              Icon(
                                Icons.access_time,
                                size: 16,
                                color: palette.mutedForeground,
                              ),
                              SizedBox(width: 6),
                              Text(
                                '${_ticket.fechaCreacion.day}/${_ticket.fechaCreacion.month}/${_ticket.fechaCreacion.year}',
                                style: TextStyle(
                                  color: palette.mutedForeground,
                                  fontSize: 14,
                                ),
                              ),
                              if (_ticket.reportadoPorNombre != null) ...[
                                SizedBox(width: 16),
                                Icon(
                                  Icons.person,
                                  size: 16,
                                  color: palette.mutedForeground,
                                ),
                                SizedBox(width: 6),
                                Text(
                                  _ticket.reportadoPorNombre!,
                                  style: TextStyle(
                                    color: palette.mutedForeground,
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

                  SizedBox(height: 16),

                  // Descripción general
                  if (_ticket.descripcion != null &&
                      _ticket.descripcion!.isNotEmpty)
                    Card(
                      color: palette.secondary,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                        side: BorderSide(
                          color: palette.border,
                          width: 1,
                        ),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Notas Generales',
                              style: TextStyle(
                                color: palette.foreground,
                                fontSize: 18,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                            SizedBox(height: 12),
                            Text(
                              _ticket.descripcion!,
                              style: TextStyle(
                                color: palette.mutedForeground,
                                fontSize: 16,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),

                  SizedBox(height: 16),

                  // Banner informativo sobre seguimiento individual
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                        colors: [
                          Colors.blue[700]!.withOpacity(0.2),
                          Colors.indigo[700]!.withOpacity(0.2),
                        ],
                      ),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: Colors.blue.withOpacity(0.3),
                        width: 1,
                      ),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          Icons.qr_code_scanner,
                          color: Colors.blue[300],
                          size: 24,
                        ),
                        SizedBox(width: 12),
                        Expanded(
                          child: Text(
                            'Cada equipo tiene seguimiento independiente. Escanea el QR de cada uno para iniciar la reparación.',
                            style: TextStyle(
                              color: palette.foreground,
                              fontSize: 13,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),

                  SizedBox(height: 12),

                  // Banner informativo sobre estado ACTIVO
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                        colors: [
                          Colors.green[700]!.withOpacity(0.2),
                          Colors.teal[700]!.withOpacity(0.2),
                        ],
                      ),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: Colors.green.withOpacity(0.3),
                        width: 1,
                      ),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          Icons.check_circle_outline,
                          color: Colors.green[300],
                          size: 22,
                        ),
                        SizedBox(width: 12),
                        Expanded(
                          child: Text(
                            'Los equipos se marcarán como ACTIVO cuando cierres el ticket completo.',
                            style: TextStyle(
                              color: palette.foreground,
                              fontSize: 12,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),

                  SizedBox(height: 16),

                  // EQUIPOS con seguimiento individual
                  if (_ticket.itemsEquipo.isNotEmpty)
                    Card(
                      color: palette.secondary,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                        side: BorderSide(
                          color: palette.border,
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
                                Text(
                                  'Equipos (Seguimiento Individual)',
                                  style: TextStyle(
                                    color: palette.foreground,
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
                                    color: palette.primary,
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                  child: Text(
                                    '${_ticket.itemsEquipo.length}',
                                    style: TextStyle(
                                      color: palette.background,
                                      fontSize: 12,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            SizedBox(height: 16),
                            ..._ticket.itemsEquipo.asMap().entries.map((entry) {
                              final index = entry.key;
                              final item = entry.value;
                              return _buildEquipmentItemCard(
                                palette,
                                item,
                                index + 1,
                              );
                            }).toList(),
                          ],
                        ),
                      ),
                    ),

                  SizedBox(height: 16),

                  // Chat con profesor
                  Card(
                    color: palette.secondary,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                      side: BorderSide(
                        color: Colors.blue.withOpacity(0.3),
                        width: 1,
                      ),
                    ),
                    child: InkWell(
                      onTap: () {
                        Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => TicketChatScreen(ticket: _ticket),
                          ),
                        ).then((_) {
                          // Recargar ticket al volver del chat
                          _reloadTicket();
                        });
                      },
                      borderRadius: BorderRadius.circular(12),
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: Row(
                          children: [
                            Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                gradient: LinearGradient(
                                  colors: [Colors.blue[600]!, Colors.blue[500]!],
                                ),
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Icon(
                                Icons.chat_bubble,
                                color: Colors.white,
                                size: 28,
                              ),
                            ),
                            SizedBox(width: 16),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Chat con Profesor',
                                    style: TextStyle(
                                      color: palette.foreground,
                                      fontSize: 18,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                  SizedBox(height: 4),
                                  Text(
                                    _ticket.comentarios.isNotEmpty
                                        ? '${_ticket.comentarios.length} mensaje${_ticket.comentarios.length == 1 ? '' : 's'}'
                                        : 'Sin mensajes aún',
                                    style: TextStyle(
                                      color: palette.mutedForeground,
                                      fontSize: 14,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            Icon(
                              Icons.arrow_forward_ios,
                              color: palette.mutedForeground,
                              size: 20,
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),

                  SizedBox(height: 16),

                  // Ver en mapa
                  if (_ticket.laboratorioId != null || _ticket.aulaId != null)
                    Card(
                      color: palette.secondary,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                        side: BorderSide(
                          color: palette.border,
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
                                  color: palette.primary
                                      .withOpacity(0.2),
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: Icon(
                                  Icons.map,
                                  color: palette.primary,
                                  size: 28,
                                ),
                              ),
                              SizedBox(width: 16),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'Ver Ubicación en Mapa',
                                      style: TextStyle(
                                        color: palette.foreground,
                                        fontSize: 18,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                    SizedBox(height: 4),
                                    Text(
                                      'Ver equipos en el layout del laboratorio',
                                      style: TextStyle(
                                        color: palette.mutedForeground,
                                        fontSize: 14,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              Icon(
                                Icons.arrow_forward_ios,
                                color: palette.mutedForeground,
                                size: 20,
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),

                  SizedBox(height: 16),

                  // Botón cerrar ticket (solo si todos están REPARADO)
                  if (allItemsResolved && _ticket.estado != 'CERRADO')
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton.icon(
                        onPressed: _closeTicket,
                        icon: Icon(Icons.check_circle),
                        label: Text('Cerrar Ticket'),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: Colors.green,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(
                            vertical: 16,
                          ),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                          ),
                        ),
                      ),
                    ),

                  // Botón liberar ticket (si está asignado a mí y no está cerrado)
                  if (_ticket.asignado != null && _ticket.estado != 'CERRADO' && _ticket.estado != 'CANCELADO') ...[
                    SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      child: OutlinedButton.icon(
                        onPressed: _liberarTicket,
                        icon: Icon(Icons.person_remove),
                        label: Text('Liberar Ticket'),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: Colors.orange[700],
                          side: BorderSide(color: Colors.orange[700]!),
                          padding: const EdgeInsets.symmetric(
                            vertical: 16,
                          ),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                          ),
                        ),
                      ),
                    ),
                  ],

                  SizedBox(height: 80),
                ],
              ),
            ),
    );
  }

  // Widget para cada item de equipo con su estado y acciones
  Widget _buildEquipmentItemCard(
    AppColorPalette palette,
    TicketEquipmentItem item,
    int number,
  ) {
    final statusColor = _getItemStatusColor(item.estado);

    return Container(
      margin: const EdgeInsets.only(bottom: 16),
      decoration: BoxDecoration(
        color: palette.background,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: statusColor.withOpacity(0.3),
          width: 2,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Header del equipo
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: statusColor.withOpacity(0.1),
              borderRadius: const BorderRadius.only(
                topLeft: Radius.circular(10),
                topRight: Radius.circular(10),
              ),
            ),
            child: Row(
              children: [
                // Número
                Container(
                  width: 32,
                  height: 32,
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                      colors: [
                        palette.primary,
                        Colors.deepOrange[700]!,
                      ],
                    ),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Center(
                    child: Text(
                      '$number',
                      style: TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.bold,
                        fontSize: 16,
                      ),
                    ),
                  ),
                ),
                SizedBox(width: 12),
                // Info del equipo
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        item.equipo?.tipo ?? 'Equipo #${item.equipoId}',
                        style: TextStyle(
                          color: palette.foreground,
                          fontSize: 16,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      if (item.equipo?.marca != null ||
                          item.equipo?.modelo != null)
                        Text(
                          [
                            item.equipo?.marca,
                            item.equipo?.modelo
                          ].where((e) => e != null).join(' - '),
                          style: TextStyle(
                            color: palette.mutedForeground,
                            fontSize: 13,
                          ),
                        ),
                    ],
                  ),
                ),
                // Badge de estado
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 6,
                  ),
                  decoration: BoxDecoration(
                    color: statusColor.withOpacity(0.2),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(
                      color: statusColor,
                      width: 1.5,
                    ),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: 8,
                        height: 8,
                        decoration: BoxDecoration(
                          color: statusColor,
                          shape: BoxShape.circle,
                        ),
                      ),
                      SizedBox(width: 6),
                      Text(
                        item.getEstadoDisplay(),
                        style: TextStyle(
                          color: statusColor,
                          fontSize: 12,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),

          // Contenido del equipo
          Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Descripción de la falla
                if (item.descripcionFalla != null &&
                    item.descripcionFalla!.isNotEmpty)
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: Colors.red.withOpacity(0.1),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(
                        color: Colors.red.withOpacity(0.3),
                        width: 1,
                      ),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(
                          Icons.warning_rounded,
                          color: Colors.red,
                          size: 20,
                        ),
                        SizedBox(width: 8),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              if (item.tipoFalla != null)
                                Text(
                                  item.tipoFalla!.nombre,
                                  style: TextStyle(
                                    color: Colors.red,
                                    fontSize: 14,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              SizedBox(height: 4),
                              Text(
                                item.descripcionFalla!,
                                style: TextStyle(
                                  color: Colors.red[200],
                                  fontSize: 13,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),

                SizedBox(height: 12),

                // Acciones según el estado del item
                if (item.estado == 'PENDIENTE') ...[
                  // Botón escanear QR
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      onPressed: () => _scanQRForItem(item),
                      icon: Icon(Icons.qr_code_scanner),
                      label: Text('Escanear QR para Comenzar'),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: palette.primary,
                        foregroundColor: palette.background,
                        padding: const EdgeInsets.symmetric(
                          vertical: 14,
                        ),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(10),
                        ),
                      ),
                    ),
                  ),
                ] else if (item.estado == 'EN_REVISION') ...[
                  // Campo de notas y botón marcar resuelto
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: Colors.blue.withOpacity(0.1),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(
                        color: Colors.blue.withOpacity(0.3),
                        width: 1,
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Icon(
                              Icons.build,
                              color: Colors.blue,
                              size: 18,
                            ),
                            SizedBox(width: 8),
                            Text(
                              'Notas del Técnico',
                              style: TextStyle(
                                color: Colors.blue,
                                fontSize: 14,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ],
                        ),
                        SizedBox(height: 10),
                        TextField(
                          controller: _notesControllers[item.id],
                          maxLines: 3,
                          style: TextStyle(color: palette.foreground),
                          decoration: InputDecoration(
                            hintText:
                                'Describe las acciones realizadas...',
                            hintStyle: TextStyle(
                              color: palette.mutedForeground,
                              fontSize: 13,
                            ),
                            filled: true,
                            fillColor: palette.secondary,
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(8),
                              borderSide: BorderSide(
                                color: palette.border,
                              ),
                            ),
                            enabledBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(8),
                              borderSide: BorderSide(
                                color: palette.border,
                              ),
                            ),
                            focusedBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(8),
                              borderSide: BorderSide(
                                color: Colors.blue,
                                width: 2,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      onPressed: () => _markItemResolved(item),
                      icon: Icon(Icons.check_circle),
                      label: Text('Marcar como Resuelto'),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: Colors.green,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(
                          vertical: 14,
                        ),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(10),
                        ),
                      ),
                    ),
                  ),
                ] else if (item.estado == 'REPARADO') ...[
                  // Mostrar check verde y notas si existen
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: Colors.green.withOpacity(0.1),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(
                        color: Colors.green.withOpacity(0.3),
                        width: 1,
                      ),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          Icons.check_circle,
                          color: Colors.green,
                          size: 24,
                        ),
                        SizedBox(width: 12),
                        Expanded(
                          child: Text(
                            'Equipo Reparado',
                            style: TextStyle(
                              color: Colors.green,
                              fontSize: 16,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                        if (item.fechaResolucion != null)
                          Text(
                            '${item.fechaResolucion!.day}/${item.fechaResolucion!.month}',
                            style: TextStyle(
                              color: Colors.green[300],
                              fontSize: 12,
                            ),
                          ),
                      ],
                    ),
                  ),
                  if (item.notasTecnico != null &&
                      item.notasTecnico!.isNotEmpty) ...[
                    SizedBox(height: 8),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: palette.secondary,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Notas:',
                            style: TextStyle(
                              color: palette.mutedForeground,
                              fontSize: 12,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          SizedBox(height: 4),
                          Text(
                            item.notasTecnico!,
                            style: TextStyle(
                              color: palette.mutedForeground,
                              fontSize: 12,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
