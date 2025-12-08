import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';
import 'package:google_fonts/google_fonts.dart';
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
  Timer? _pollingTimer;
  String? _currentUserId;
  bool _isOwner = false;

  @override
  void initState() {
    super.initState();
    _ticket = widget.ticket;

    // Cargar usuario actual y verificar si es propietario
    _loadCurrentUser();

    // Inicializar controladores para cada equipo EN_REVISION
    for (var item in _ticket.itemsEquipo) {
      if (item.estado == 'EN_REVISION') {
        _notesControllers[item.id] = TextEditingController(text: item.notasTecnico ?? '');
      }
    }

    // Iniciar polling automático cada 5 segundos para actualizar el ticket (en segundo plano)
    _pollingTimer = Timer.periodic(const Duration(seconds: 5), (timer) {
      if (mounted) {
        _reloadTicket(showLoading: false); // Polling silencioso sin spinner
      }
    });
  }

  // Cargar usuario actual y verificar si es propietario del ticket
  Future<void> _loadCurrentUser() async {
    try {
      final currentUser = await _apiService.getCurrentUser();
      final userId = currentUser['id'];

      print('');
      print('═══════════════════════════════════════════════════════');
      print('🔍 DEBUG - Verificación de Propiedad del Ticket');
      print('═══════════════════════════════════════════════════════');
      print('📋 Ticket ID: ${_ticket.id}');
      print('👤 Usuario actual ID: $userId (tipo: ${userId.runtimeType})');
      print('👤 Usuario actual nombre: ${currentUser['nombre']}');
      print('-----------------------------------------------------------');
      print('🎯 Ticket asignado a ID: ${_ticket.asignado?.id} (tipo: ${_ticket.asignado?.id.runtimeType})');
      print('🎯 Ticket asignado a nombre: ${_ticket.asignado?.nombre}');
      print('═══════════════════════════════════════════════════════');

      setState(() {
        _currentUserId = userId.toString();
        _isOwner = _ticket.asignado != null && _currentUserId == _ticket.asignado!.id;

        print('✅ _currentUserId: $_currentUserId');
        print('✅ Comparación: $_currentUserId == ${_ticket.asignado?.id}');
        print('✅ _isOwner = $_isOwner');
        print('═══════════════════════════════════════════════════════');
        print('');
      });
    } catch (e) {
      print('❌ Error al cargar usuario actual: $e');
    }
  }

  @override
  void dispose() {
    // Cancelar polling timer
    _pollingTimer?.cancel();
    // Liberar controladores
    for (var controller in _notesControllers.values) {
      controller.dispose();
    }
    super.dispose();
  }

  Color _getStatusColor(AppColorPalette palette, String estado) {
    switch (estado) {
      case 'PENDIENTE':
        return palette.mutedForeground;
      case 'EN_REVISION':
        return palette.chart3;
      case 'REPARADO':
        return palette.chart2;
      case 'CERRADO':
        return palette.foreground;
      default:
        return palette.mutedForeground;
    }
  }

  Color _getItemStatusColor(AppColorPalette palette, String estado) {
    switch (estado) {
      case 'PENDIENTE':
        return palette.chart4;
      case 'EN_REVISION':
        return palette.chart3;
      case 'REPARADO':
        return palette.chart2;
      case 'CERRADO':
        return palette.foreground;
      default:
        return palette.mutedForeground;
    }
  }

  Color _getPriorityColor(AppColorPalette palette, String prioridad) {
    switch (prioridad) {
      case 'CRITICA':
        return palette.destructive;
      case 'ALTA':
        return palette.chart1;
      case 'MEDIA':
        return palette.chart4;
      case 'BAJA':
        return palette.chart2;
      default:
        return palette.mutedForeground;
    }
  }

  // Recargar ticket desde el servidor
  Future<void> _reloadTicket({bool showLoading = true}) async {
    if (showLoading) {
      setState(() {
        _isLoading = true;
      });
    }

    try {
      print('🔄 Recargando ticket desde servidor...');
      final tickets = await _apiService.getAssignedTickets();
      final updatedTicket = tickets.firstWhere(
        (t) => t['id'].toString() == _ticket.id.toString(),
        orElse: () => null,
      );

      if (updatedTicket != null && mounted) {
        print('📦 Ticket encontrado en respuesta del servidor');
        print('📦 JSON COMPLETO del ticket:');
        print('  - id: ${updatedTicket['id']}');
        print('  - titulo: ${updatedTicket['titulo']}');
        print('  - estado: ${updatedTicket['estado']}');
        print('  - asignadoA: ${updatedTicket['asignadoA']}');
        print('  - asignadoANombre: ${updatedTicket['asignadoANombre']}');
        print('  - reportadoPor: ${updatedTicket['reportadoPor']}');
        print('  - itemsEquipo: ${updatedTicket['itemsEquipo']}');

        setState(() {
          _ticket = Ticket.fromJson(updatedTicket);
          // Recalcular si es propietario cuando se actualiza el ticket
          _isOwner = _ticket.asignado != null && _currentUserId == _ticket.asignado!.id;
          if (showLoading) {
            _isLoading = false;
          }
        });

        print('✅ Ticket actualizado. Total de items: ${_ticket.itemsEquipo.length}');
        for (var item in _ticket.itemsEquipo) {
          print('  📋 Item ${item.id}: estado="${item.estado}" (tipo: ${item.equipo?.tipo ?? "sin tipo"})');
        }

        // Actualizar controladores de notas
        for (var item in _ticket.itemsEquipo) {
          if (item.estado == 'EN_REVISION' && !_notesControllers.containsKey(item.id)) {
            _notesControllers[item.id] = TextEditingController(text: item.notasTecnico ?? '');
          }
        }
      } else {
        print('⚠️ Ticket no encontrado en la respuesta del servidor');
        if (showLoading && mounted) {
          setState(() {
            _isLoading = false;
          });
        }
      }
    } catch (e) {
      if (showLoading && mounted) {
        setState(() {
          _isLoading = false;
        });
      }
      // Solo mostrar error si es una recarga manual (con spinner)
      if (showLoading && mounted) {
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
        print('🔧 Iniciando reparación para item ID: ${item.id}, estado actual: ${item.estado}');
        final response = await _apiService.startItemRepair(item.id, result);
        print('✅ Respuesta de startItemRepair: $response');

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

        // Recargar ticket con un pequeño delay para asegurar que el servidor actualizó
        await Future.delayed(const Duration(milliseconds: 500));
        await _reloadTicket();

        print('📋 Ticket recargado. Estados de items:');
        for (var i in _ticket.itemsEquipo) {
          print('  - Item ${i.id}: ${i.estado}');
        }
      } catch (e) {
        print('❌ Error al escanear QR: $e');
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
    // Validar que existan notas técnicas
    final notas = _notesControllers[item.id]?.text.trim();
    if (notas == null || notas.isEmpty) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Debes escribir una nota técnica antes de marcar como resuelto'),
            backgroundColor: Colors.orange,
            duration: Duration(seconds: 3),
          ),
        );
      }
      return;
    }

    setState(() {
      _isLoading = true;
    });

    try {
      print('✅ Marcando item ${item.id} como resuelto, estado actual: ${item.estado}');
      final response = await _apiService.markItemResolved(
        item.id,
        notasTecnico: notas,
      );

      print('✅ Respuesta de markItemResolved: $response');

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

      // Recargar ticket con un pequeño delay
      await Future.delayed(const Duration(milliseconds: 500));
      await _reloadTicket();

      print('📋 Ticket recargado después de marcar resuelto. Estados de items:');
      for (var i in _ticket.itemsEquipo) {
        print('  - Item ${i.id}: ${i.estado}');
      }
    } catch (e) {
      print('❌ Error al marcar como resuelto: $e');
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
        backgroundColor: palette.card,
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
              backgroundColor: palette.chart4,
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

  // Liberar ticket para que otro técnico pueda tomarlo
  Future<void> _unassignTicket() async {
    final palette = context.palette;

    // Verificar que el técnico actual sea el asignado al ticket
    try {
      final currentUser = await _apiService.getCurrentUser();
      final currentUserId = currentUser['id'];

      // Si el ticket no está asignado o está asignado a otro técnico
      if (_ticket.asignado == null || _ticket.asignado!.id != currentUserId) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text('No puedes liberar un ticket que no está asignado a ti'),
              backgroundColor: Colors.orange,
            ),
          );
        }
        return;
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Error al verificar asignación: $e'),
            backgroundColor: Colors.red,
          ),
        );
      }
      return;
    }

    final confirm = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: palette.card,
        title: Row(
          children: [
            Icon(Icons.lock_open, color: Colors.orange),
            SizedBox(width: 8),
            Text(
              '¿Liberar ticket?',
              style: TextStyle(color: palette.foreground),
            ),
          ],
        ),
        content: Text(
          'Al liberar este ticket, otro técnico podrá tomarlo y trabajar en él. ¿Estás seguro?',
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
              backgroundColor: Colors.orange,
              foregroundColor: Colors.white,
            ),
            child: Text('Liberar Ticket'),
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
          // Recargar el ticket para reflejar el cambio (sin mostrar loading extra)
          await _reloadTicket(showLoading: false);

          setState(() {
            _isLoading = false;
          });

          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Ticket liberado exitosamente'),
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
              content: Text('Error al liberar ticket: $e'),
              backgroundColor: Colors.red,
            ),
          );
        }
      }
    }
  }

  // Tomar ticket (asignar al técnico actual)
  Future<void> _tomarTicket() async {
    final palette = context.palette;

    // Mostrar confirmación
    final confirm = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: palette.card,
        title: Row(
          children: [
            Icon(Icons.add_task, color: palette.chart2),
            SizedBox(width: 8),
            Text(
              '¿Tomar este ticket?',
              style: TextStyle(color: palette.foreground),
            ),
          ],
        ),
        content: Text(
          'Se te asignará este ticket y serás responsable de resolverlo.',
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
              backgroundColor: palette.chart2,
              foregroundColor: Colors.white,
            ),
            child: Text('Tomar Ticket'),
          ),
        ],
      ),
    );

    if (confirm != true) return;

    setState(() {
      _isLoading = true;
    });

    try {
      await _apiService.asignarTicket(_ticket.id.toString());

      if (mounted) {
        // Obtener el ticket actualizado
        final tickets = await _apiService.getAssignedTickets();
        final updatedTicket = tickets.firstWhere(
          (t) => t['id'].toString() == _ticket.id.toString(),
          orElse: () => null,
        );

        if (updatedTicket != null) {
          final ticket = Ticket.fromJson(updatedTicket);

          // Apagar el loading antes de navegar
          setState(() {
            _isLoading = false;
          });

          // Cerrar la pantalla actual (volver a la lista)
          Navigator.of(context).pop();

          // Navegar a la nueva pantalla con el ticket asignado
          Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => TicketDetailScreen(ticket: ticket),
            ),
          );

          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text('Ticket asignado exitosamente'),
              backgroundColor: palette.chart2,
            ),
          );
        } else {
          // Si no se encontró el ticket actualizado
          setState(() {
            _isLoading = false;
          });
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text('Error: No se pudo obtener el ticket actualizado'),
              backgroundColor: Colors.red,
            ),
          );
        }
      }
    } catch (e) {
      setState(() {
        _isLoading = false;
      });
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Error al tomar ticket: $e'),
            backgroundColor: Colors.red,
          ),
        );
      }
    }
  }

  // Cerrar ticket (solo cuando todos los items están REPARADO)
  Future<void> _closeTicket() async {
    final palette = context.palette;

    // Verificar que el técnico actual sea el asignado al ticket
    if (!_isOwner) {
      if (mounted) {
        showDialog(
          context: context,
          builder: (context) => AlertDialog(
            backgroundColor: palette.card,
            title: Row(
              children: [
                Icon(Icons.lock, color: Colors.orange),
                SizedBox(width: 8),
                Text(
                  'Ticket asignado',
                  style: TextStyle(color: palette.foreground),
                ),
              ],
            ),
            content: Text(
              _ticket.asignado != null
                  ? 'Este ticket está asignado a ${_ticket.asignado!.nombre}. Solo ese técnico puede cerrar el ticket.\n\nSi necesitas trabajar en este ticket, solicita que lo liberen primero.'
                  : 'No puedes cerrar este ticket porque no está asignado a ti.',
              style: TextStyle(color: palette.mutedForeground),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(context).pop(),
                child: Text(
                  'Entendido',
                  style: TextStyle(color: palette.primary),
                ),
              ),
            ],
          ),
        );
      }
      return;
    }

    final confirm = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: palette.card,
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
              foregroundColor: palette.primaryForeground,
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
        // Refrescar ticket antes de cerrar para asegurar datos actualizados
        print('🔄 Refrescando ticket antes de cerrar...');
        await _reloadTicket(showLoading: false);

        print('🎯 Intentando cerrar ticket con ID: ${_ticket.id}');
        print('🎯 Tipo de ID: ${_ticket.id.runtimeType}');
        print('🎯 Es propietario: $_isOwner');
        print('🎯 Usuario actual: $_currentUserId');
        print('🎯 Asignado a: ${_ticket.asignado?.id}');
        print('🎯 Estado del ticket: ${_ticket.estado}');
        print('🎯 Estados de items: ${_ticket.itemsEquipo.map((i) => "${i.id}:${i.estado}").join(", ")}');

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

    // Verificar si hay equipos en reparación activa o ya reparados
    final hasItemsInRepair = _ticket.itemsEquipo.any((item) => item.estado == 'EN_REVISION');
    final hasItemsRepaired = _ticket.itemsEquipo.any((item) => item.estado == 'REPARADO');
    final hasAnyWorkDone = hasItemsInRepair || hasItemsRepaired;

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
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // Header con título y estado
                  Card(
                    color: palette.card,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16),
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
                            style: GoogleFonts.inter(
                              color: palette.foreground,
                              fontSize: 20,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          SizedBox(height: 16),
                          Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 12,
                                  vertical: 6,
                                ),
                                decoration: BoxDecoration(
                                  color: _getStatusColor(palette, _ticket.estado)
                                      .withOpacity(0.1),
                                  borderRadius: BorderRadius.circular(8),
                                  border: Border.all(
                                    color: _getStatusColor(palette, _ticket.estado)
                                        .withOpacity(0.2),
                                  ),
                                ),
                                child: Text(
                                  _ticket.getEstadoDisplay(),
                                  style: TextStyle(
                                    color: _getStatusColor(palette, _ticket.estado),
                                    fontSize: 13,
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
                                  color: _getPriorityColor(palette, _ticket.prioridad)
                                      .withOpacity(0.1),
                                  borderRadius: BorderRadius.circular(8),
                                  border: Border.all(
                                    color: _getPriorityColor(palette, _ticket.prioridad)
                                        .withOpacity(0.2),
                                    width: 1,
                                  ),
                                ),
                                child: Text(
                                  _ticket.getPrioridadDisplay(),
                                  style: TextStyle(
                                    color: _getPriorityColor(palette, _ticket.prioridad),
                                    fontSize: 13,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          SizedBox(height: 16),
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

                  SizedBox(height: 20),

                  // Banner informativo si NO es propietario
                  if (!_isOwner && _ticket.asignado != null)
                    Container(
                      padding: const EdgeInsets.all(16),
                      margin: const EdgeInsets.only(bottom: 20),
                      decoration: BoxDecoration(
                        color: Colors.blue.withOpacity(0.1),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: Colors.blue.withOpacity(0.3),
                          width: 1.5,
                        ),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.info_outline,
                            color: Colors.blue,
                            size: 24,
                          ),
                          SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Vista de Solo Lectura',
                                  style: TextStyle(
                                    color: Colors.blue[900],
                                    fontSize: 14,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                SizedBox(height: 4),
                                Text(
                                  'Este ticket está asignado a ${_ticket.asignado!.nombre}. Solo puedes ver el estado, no realizar acciones.',
                                  style: TextStyle(
                                    color: Colors.blue[800],
                                    fontSize: 12,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),

                  // Descripción general
                  if (_ticket.descripcion != null &&
                      _ticket.descripcion!.isNotEmpty)
                    Card(
                      color: palette.card,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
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
                                fontSize: 16,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                            SizedBox(height: 12),
                            Text(
                              _ticket.descripcion!,
                              style: TextStyle(
                                color: palette.mutedForeground,
                                fontSize: 15,
                                height: 1.5,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),

                  SizedBox(height: 20),

                  // Historial de Reaperturas
                  if (_ticket.reaperturas.isNotEmpty)
                    Card(
                      color: palette.card,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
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
                              children: [
                                Icon(
                                  Icons.history,
                                  color: Colors.orange[700],
                                  size: 20,
                                ),
                                SizedBox(width: 8),
                                Text(
                                  'Historial de Reaperturas',
                                  style: TextStyle(
                                    color: palette.foreground,
                                    fontSize: 16,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                SizedBox(width: 8),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 4,
                                  ),
                                  decoration: BoxDecoration(
                                    color: Colors.orange[100],
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                  child: Text(
                                    '${_ticket.reaperturas.length}',
                                    style: TextStyle(
                                      color: Colors.orange[900],
                                      fontSize: 12,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            SizedBox(height: 16),
                            // Lista de reaperturas
                            ListView.separated(
                              shrinkWrap: true,
                              physics: NeverScrollableScrollPhysics(),
                              itemCount: _ticket.reaperturas.length,
                              separatorBuilder: (context, index) => SizedBox(height: 12),
                              itemBuilder: (context, index) {
                                final reapertura = _ticket.reaperturas[index];
                                return Container(
                                  padding: const EdgeInsets.all(14),
                                  decoration: BoxDecoration(
                                    color: Colors.orange[50],
                                    borderRadius: BorderRadius.circular(12),
                                    border: Border.all(
                                      color: Colors.orange[200]!,
                                      width: 1.5,
                                    ),
                                  ),
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      // Header con número y fecha
                                      Row(
                                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                        children: [
                                          Row(
                                            children: [
                                              Container(
                                                padding: const EdgeInsets.symmetric(
                                                  horizontal: 10,
                                                  vertical: 4,
                                                ),
                                                decoration: BoxDecoration(
                                                  color: Colors.orange[700],
                                                  borderRadius: BorderRadius.circular(6),
                                                ),
                                                child: Text(
                                                  'Reapertura #${index + 1}',
                                                  style: TextStyle(
                                                    color: Colors.white,
                                                    fontSize: 11,
                                                    fontWeight: FontWeight.bold,
                                                  ),
                                                ),
                                              ),
                                            ],
                                          ),
                                          Row(
                                            children: [
                                              Icon(
                                                Icons.access_time,
                                                size: 14,
                                                color: Colors.orange[800],
                                              ),
                                              SizedBox(width: 4),
                                              Text(
                                                '${reapertura.fechaReapertura.day}/${reapertura.fechaReapertura.month}/${reapertura.fechaReapertura.year} ${reapertura.fechaReapertura.hour}:${reapertura.fechaReapertura.minute.toString().padLeft(2, '0')}',
                                                style: TextStyle(
                                                  color: Colors.orange[800],
                                                  fontSize: 11,
                                                  fontWeight: FontWeight.w600,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ],
                                      ),
                                      SizedBox(height: 10),
                                      // Reabierto por
                                      Row(
                                        children: [
                                          Icon(
                                            Icons.person,
                                            size: 16,
                                            color: Colors.orange[700],
                                          ),
                                          SizedBox(width: 6),
                                          Text(
                                            'Reabierto por: ${reapertura.reabiertoPorNombre ?? 'Desconocido'}',
                                            style: TextStyle(
                                              color: palette.foreground,
                                              fontSize: 13,
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                        ],
                                      ),
                                      SizedBox(height: 8),
                                      // Motivo
                                      Container(
                                        width: double.infinity,
                                        padding: const EdgeInsets.all(10),
                                        decoration: BoxDecoration(
                                          color: Colors.white,
                                          borderRadius: BorderRadius.circular(8),
                                          border: Border.all(
                                            color: Colors.orange[200]!,
                                          ),
                                        ),
                                        child: Column(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              'MOTIVO:',
                                              style: TextStyle(
                                                color: Colors.orange[700],
                                                fontSize: 10,
                                                fontWeight: FontWeight.bold,
                                                letterSpacing: 0.5,
                                              ),
                                            ),
                                            SizedBox(height: 4),
                                            Text(
                                              reapertura.motivo,
                                              style: TextStyle(
                                                color: palette.foreground,
                                                fontSize: 13,
                                                height: 1.4,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                      SizedBox(height: 8),
                                      // Equipos afectados
                                      Row(
                                        children: [
                                          Icon(
                                            Icons.devices,
                                            size: 16,
                                            color: Colors.orange[700],
                                          ),
                                          SizedBox(width: 6),
                                          Text(
                                            '${reapertura.equiposReabiertos.length} equipo${reapertura.equiposReabiertos.length != 1 ? 's' : ''} reabierto${reapertura.equiposReabiertos.length != 1 ? 's' : ''}',
                                            style: TextStyle(
                                              color: palette.mutedForeground,
                                              fontSize: 12,
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ],
                                  ),
                                );
                              },
                            ),
                          ],
                        ),
                      ),
                    ),

                  if (_ticket.reaperturas.isNotEmpty)
                    SizedBox(height: 20),

                  // Banner informativo sobre seguimiento individual
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: palette.chart3.withOpacity(0.1),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: palette.chart3.withOpacity(0.2),
                        width: 1,
                      ),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          Icons.qr_code_scanner,
                          color: palette.chart3,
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
                      color: palette.chart2.withOpacity(0.1),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: palette.chart2.withOpacity(0.2),
                        width: 1,
                      ),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          Icons.check_circle_outline,
                          color: palette.chart2,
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

                  SizedBox(height: 20),

                  // EQUIPOS con seguimiento individual
                  if (_ticket.itemsEquipo.isNotEmpty)
                    Card(
                      color: palette.card,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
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
                                  'Equipos',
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
                                      color: palette.primaryForeground,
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

                  SizedBox(height: 20),

                  // Chat con profesor (solo para propietario)
                  if (_isOwner)
                    Card(
                      color: palette.card,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                        side: BorderSide(
                          color: palette.border,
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
                      borderRadius: BorderRadius.circular(16),
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: Row(
                          children: [
                            Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: palette.secondary,
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Icon(
                                Icons.chat_bubble_outline,
                                color: palette.foreground,
                                size: 24,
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
                                      fontSize: 16,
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
                              size: 16,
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

                  // Botón "Tomar Ticket" (solo si el ticket está PENDIENTE y no tiene asignado)
                  if (_ticket.estado == 'PENDIENTE' && _ticket.asignado == null)
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton.icon(
                        onPressed: _tomarTicket,
                        icon: Icon(Icons.add_task),
                        label: Text('Tomar Ticket'),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: palette.chart2,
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

                  // Botón cerrar ticket (solo si soy propietario y todos están REPARADO)
                  if (_isOwner && allItemsResolved && _ticket.estado != 'CERRADO')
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

                  // Botón liberar ticket (solo si soy propietario, no está cerrado, NO todos reparados, y NO hay trabajo realizado)
                  if (_isOwner && _ticket.estado != 'CERRADO' && _ticket.estado != 'CANCELADO' && !allItemsResolved && !hasAnyWorkDone) ...[
                    SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      child: OutlinedButton.icon(
                        onPressed: _unassignTicket,
                        icon: Icon(Icons.lock_open),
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
    final statusColor = _getItemStatusColor(palette, item.estado);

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

                // Acciones según el estado del item (solo para propietario)
                if (_isOwner && item.estado == 'PENDIENTE') ...[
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
                ] else if (_isOwner && item.estado == 'EN_REVISION') ...[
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
                ] else if (item.estado == 'REPARADO' || item.estado == 'CERRADO') ...[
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
                            item.estado == 'CERRADO' ? 'Equipo Cerrado' : 'Equipo Reparado',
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
                            'Notas del Técnico:',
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
                ] else ...[
                  // Estado desconocido - mostrar info de debug
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: Colors.orange.withOpacity(0.1),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(
                        color: Colors.orange.withOpacity(0.3),
                        width: 1,
                      ),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          Icons.help_outline,
                          color: Colors.orange,
                          size: 20,
                        ),
                        SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'Estado: ${item.estado}',
                            style: TextStyle(
                              color: Colors.orange,
                              fontSize: 14,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
