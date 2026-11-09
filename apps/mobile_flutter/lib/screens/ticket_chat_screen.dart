import 'package:flutter/material.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../services/api_service.dart';
import '../services/notification_service.dart';
import '../services/realtime_service.dart';
import '../models/ticket_model.dart';
import '../theme/app_theme.dart';
import '../widgets/solicitud_convertida_aviso.dart';
import 'mantencion_detail_screen.dart';
import 'dart:async';

class TicketChatScreen extends StatefulWidget {
  final Ticket ticket;

  const TicketChatScreen({Key? key, required this.ticket}) : super(key: key);

  @override
  State<TicketChatScreen> createState() => _TicketChatScreenState();
}

class _TicketChatScreenState extends State<TicketChatScreen>
    with WidgetsBindingObserver {
  final ApiService _apiService = ApiService();
  final TextEditingController _messageController = TextEditingController();
  final ScrollController _scrollController = ScrollController();
  final FocusNode _messageFocusNode = FocusNode();

  List<TicketComment> _comentarios = [];
  // Instantánea viva compartida por permisos, estado, título y comentarios.
  late Ticket _ticketActual;
  bool _isLoading = true;
  bool _isSending = false;
  int _reloadSequence = 0;
  String? _error;

  @override
  void initState() {
    super.initState();
    _ticketActual = widget.ticket;
    _comentarios = _ticketActual.comentarios;
    _isLoading = false;

    // Agregar observer para detectar cambios en el teclado
    WidgetsBinding.instance.addObserver(this);

    WidgetsBinding.instance.addPostFrameCallback((_) {
      _scrollToBottom(animate: false); // Sin animación al abrir
    });

    // Notificar que este ticket está activo (no mostrar notificaciones de este ticket)
    NotificationService().setActiveTicket(widget.ticket.id);

    RealtimeService.instance.registerInvalidator(
      'ticket-chat-${widget.ticket.id}',
      (queryKeys, dirtyAll) async {
        if (dirtyAll ||
            RealtimeService.invalidatesTicket(queryKeys, widget.ticket.id)) {
          await _reloadTicket();
        }
      },
    );
    RealtimeService.instance.registerScope(
      'ticket-chat-${widget.ticket.id}',
      'ticket',
      resourceId: widget.ticket.id.toString(),
    );
  }

  @override
  void didChangeMetrics() {
    // Cuando cambian las métricas (incluyendo el teclado), hacer scroll si es necesario
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted &&
          _messageFocusNode.hasFocus &&
          _scrollController.hasClients) {
        _scrollToBottom(animate: false); // Sin animación para mejor rendimiento
      }
    });
  }

  @override
  void dispose() {
    // Limpiar el ticket activo al salir del chat
    NotificationService().clearActiveTicket();
    RealtimeService.instance.unregisterInvalidator(
      'ticket-chat-${widget.ticket.id}',
    );
    RealtimeService.instance.unregisterScope('ticket-chat-${widget.ticket.id}');

    // Remover observer del teclado
    WidgetsBinding.instance.removeObserver(this);

    _messageController.dispose();
    _scrollController.dispose();
    _messageFocusNode.dispose();
    super.dispose();
  }

  void _scrollToBottom({bool animate = true}) {
    if (_scrollController.hasClients) {
      if (animate) {
        _scrollController.animateTo(
          _scrollController.position.maxScrollExtent,
          duration: const Duration(milliseconds: 300),
          curve: Curves.easeOut,
        );
      } else {
        // Saltar instantáneamente al final (sin animación)
        _scrollController.jumpTo(_scrollController.position.maxScrollExtent);
      }
    }
  }

  Future<void> _sendMessage() async {
    final mensaje = _messageController.text.trim();
    if (mensaje.isEmpty ||
        _isSending ||
        !_ticketActual.abierta ||
        _ticketActual.solicitudConvertida) {
      return;
    }

    print('📤 [Flutter Chat] Enviando mensaje...');

    // Limpiar input inmediatamente
    _messageController.clear();

    // Crear mensaje optimista
    final optimisticMessage = TicketComment.optimistic(
      mensaje: mensaje,
      autorNombre: 'Tú', // O el nombre del usuario actual
      autorTipo: 'SOPORTE_TECNICO',
    );

    // Agregar mensaje optimista a la lista inmediatamente
    setState(() {
      _comentarios.add(optimisticMessage);
      _error = null;
    });

    // Scroll al final inmediatamente después del rebuild
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        _scrollToBottom(animate: false);
      }
    });

    // Enviar mensaje al servidor en background
    try {
      final startTime = DateTime.now();
      final response = await _apiService.addComment(widget.ticket.id, mensaje);
      final sendDuration = DateTime.now().difference(startTime).inMilliseconds;
      print('✅ [Flutter Chat] Mensaje enviado en ${sendDuration}ms');

      // Reemplazar mensaje optimista con el del servidor
      setState(() {
        final index = _comentarios.indexWhere(
          (c) => c.id == optimisticMessage.id,
        );
        if (index != -1) {
          _comentarios[index] = TicketComment.fromJson(
            response,
          ).copyWith(status: MessageStatus.sent);
        }
      });
    } catch (e) {
      print('❌ [Flutter Chat] Error al enviar mensaje: $e');
      // Marcar mensaje como fallido
      setState(() {
        final index = _comentarios.indexWhere(
          (c) => c.id == optimisticMessage.id,
        );
        if (index != -1) {
          // Remover mensaje fallido y mostrar error
          _comentarios.removeAt(index);
        }
        _error =
            'Error al enviar mensaje: ${e.toString().replaceAll('Exception: ', '')}';
      });
    }
  }

  Future<void> _reloadTicket() async {
    final reloadSequence = ++_reloadSequence;
    try {
      print('🔄 [Flutter Chat] Recargando ticket ${widget.ticket.id}...');
      final startTime = DateTime.now();

      if (_ticketActual.mantencionProgramada) {
        final json = await _apiService.getTicketById(widget.ticket.id);
        if (!mounted || reloadSequence != _reloadSequence) return;
        final ticket = Ticket.fromJson(json);
        setState(() {
          _ticketActual = ticket;
          _comentarios = ticket.comentarios;
        });
        return;
      }
      final tickets = await _apiService.getAssignedTickets();
      if (!mounted || reloadSequence != _reloadSequence) return;

      final fetchDuration = DateTime.now().difference(startTime).inMilliseconds;
      print('⏱️ [Flutter Chat] Fetch completado en ${fetchDuration}ms');
      print('📋 [Flutter Chat] Total tickets recibidos: ${tickets.length}');

      // Buscar el ticket - comparar como int en ambos lados
      Map<String, dynamic>? updatedTicket;
      try {
        updatedTicket = tickets.firstWhere((t) {
          final ticketId = t['id'];
          final match = ticketId.toString() == widget.ticket.id.toString();
          if (match) {
            print('✓ [Flutter Chat] Ticket encontrado: id=${ticketId}');
          }
          return match;
        });
      } catch (e) {
        print(
          '❌ [Flutter Chat] Ticket ${widget.ticket.id} no encontrado en la respuesta del API',
        );
        print(
          '📋 [Flutter Chat] IDs disponibles: ${tickets.map((t) => t['id']).toList()}',
        );
        updatedTicket = null;
      }

      if (updatedTicket != null && mounted) {
        final ticket = Ticket.fromJson(updatedTicket);
        print(
          '✅ [Flutter Chat] Ticket actualizado, comentarios: ${ticket.comentarios.length}',
        );
        setState(() {
          _ticketActual = ticket;
          _comentarios = ticket.comentarios;
        });

        // Hacer scroll al final después de recargar
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) {
            _scrollToBottom(animate: false);
          }
        });
      }
    } catch (e) {
      print('❌ [Flutter Chat] Error al recargar ticket: $e');
    }
  }

  Future<void> _verMantencionConvertida(int id) async {
    try {
      final json = await _apiService.getTicketById(id.toString());
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => MantencionDetailScreen(ticket: Ticket.fromJson(json)),
        ),
      );
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  String _formatTime(DateTime dateTime) {
    final now = DateTime.now();
    final difference = now.difference(dateTime);

    if (difference.inMinutes < 1) {
      return 'Ahora';
    } else if (difference.inMinutes < 60) {
      return 'Hace ${difference.inMinutes} min';
    } else if (difference.inHours < 24) {
      return 'Hace ${difference.inHours} h';
    } else if (difference.inDays < 7) {
      return 'Hace ${difference.inDays} d';
    } else {
      return '${dateTime.day}/${dateTime.month}/${dateTime.year}';
    }
  }

  Widget _buildStatusIcon(MessageStatus status) {
    switch (status) {
      case MessageStatus.sending:
        // Reloj para "enviando"
        return const Icon(Icons.access_time, size: 14, color: Colors.grey);
      case MessageStatus.sent:
        // Doble check gris para "enviado"
        return const Icon(Icons.done_all, size: 16, color: Colors.grey);
      case MessageStatus.read:
        // Doble check azul para "leído"
        return Icon(Icons.done_all, size: 16, color: Colors.blue[600]);
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    // Un ticket cerrado o cancelado ya no admite conversacion: la API lo
    // rechaza con 409 TICKET_CLOSED, igual que en web y escritorio.
    final ticketActual = _ticketActual;
    final estaCerrado = !ticketActual.abierta;
    // La conversacion es solo entre el soporte asignado y quien reporto: el
    // resto (otro soporte, admin) la ve en modo lectura. El servidor lo
    // impone con 403; aqui solo se evita ofrecer un cuadro que no puede enviar.
    final miId = context.watch<AuthProvider>().user?.id.toString();
    final esMio = !ticketActual.solicitudConvertida &&
        (ticketActual.mantencionProgramada
            ? ticketActual.participa(miId) ||
                context.watch<AuthProvider>().user?.rol == 'ADMIN'
            : ticketActual.asignado != null && ticketActual.asignado!.id == miId);

    return Scaffold(
      backgroundColor: palette.background,
      resizeToAvoidBottomInset: true, // Ajustar cuando aparece el teclado
      appBar: AppBar(
        backgroundColor: Colors.blue[600],
        surfaceTintColor: Colors.transparent,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back, color: Colors.white),
          onPressed: () => Navigator.of(context).pop(),
        ),
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Chat con Soporte',
              style: TextStyle(
                color: Colors.white,
                fontSize: 18,
                fontWeight: FontWeight.bold,
              ),
            ),
            Text(
              ticketActual.titulo,
              style: const TextStyle(color: Colors.white70, fontSize: 13),
              overflow: TextOverflow.ellipsis,
            ),
          ],
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh, color: Colors.white),
            onPressed: _reloadTicket,
            tooltip: 'Actualizar',
          ),
        ],
      ),
      body: Column(
        children: [
          // Mensajes
          Expanded(
            child: _isLoading
                ? Center(
                    child: SpinKitFadingCircle(
                      color: palette.primary,
                      size: 50.0,
                    ),
                  )
                : _comentarios.isEmpty
                ? Center(
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(
                          Icons.chat_bubble_outline,
                          size: 80,
                          color: palette.mutedForeground.withOpacity(0.3),
                        ),
                        const SizedBox(height: 16),
                        Text(
                          'Sin mensajes aún',
                          style: TextStyle(
                            color: palette.mutedForeground,
                            fontSize: 18,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          'Inicia la conversación con el profesor',
                          style: TextStyle(
                            color: palette.mutedForeground,
                            fontSize: 14,
                          ),
                        ),
                      ],
                    ),
                  )
                : ListView.builder(
                    controller: _scrollController,
                    padding: const EdgeInsets.all(16),
                    itemCount: _comentarios.length,
                    itemBuilder: (context, index) {
                      // Los comentarios vienen ordenados del más antiguo al más reciente
                      final comentario = _comentarios[index];
                      return _buildMessageBubble(comentario, palette);
                    },
                  ),
          ),

          if (ticketActual.solicitudConvertida)
            SolicitudConvertidaAviso(
              mantenciones: ticketActual.mantencionesDerivadas,
              onVerMantencion: _verMantencionConvertida,
            ),

          // Error message
          if (_error != null)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              color: Colors.red[50],
              child: Row(
                children: [
                  const Icon(Icons.error, color: Colors.red, size: 20),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      _error!,
                      style: const TextStyle(color: Colors.red, fontSize: 12),
                    ),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close, size: 18),
                    onPressed: () => setState(() => _error = null),
                    color: Colors.red,
                    padding: EdgeInsets.zero,
                    constraints: const BoxConstraints(),
                  ),
                ],
              ),
            ),

          // Input de mensaje (solo si el ticket está asignado a mí y NO está cerrado)
          Container(
            decoration: BoxDecoration(
              color: palette.secondary,
              border: Border(top: BorderSide(color: palette.border)),
            ),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            child: esMio && !estaCerrado
                ? Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _messageController,
                          focusNode: _messageFocusNode,
                          enabled: !_isSending,
                          maxLines: null,
                          textCapitalization: TextCapitalization.sentences,
                          style: TextStyle(color: palette.foreground),
                          decoration: InputDecoration(
                            hintText: 'Escribe un mensaje...',
                            hintStyle: TextStyle(
                              color: palette.mutedForeground,
                            ),
                            filled: true,
                            fillColor: palette.background,
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(24),
                              borderSide: BorderSide(color: palette.border),
                            ),
                            enabledBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(24),
                              borderSide: BorderSide(color: palette.border),
                            ),
                            focusedBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(24),
                              borderSide: BorderSide(
                                color: Colors.blue,
                                width: 2,
                              ),
                            ),
                            contentPadding: const EdgeInsets.symmetric(
                              horizontal: 20,
                              vertical: 12,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Container(
                        decoration: BoxDecoration(
                          gradient: LinearGradient(
                            colors: [Colors.blue[600]!, Colors.blue[500]!],
                          ),
                          shape: BoxShape.circle,
                        ),
                        child: IconButton(
                          onPressed: _isSending ? null : _sendMessage,
                          icon: _isSending
                              ? const SizedBox(
                                  width: 20,
                                  height: 20,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    valueColor: AlwaysStoppedAnimation<Color>(
                                      Colors.white,
                                    ),
                                  ),
                                )
                              : const Icon(Icons.send, color: Colors.white),
                          iconSize: 24,
                        ),
                      ),
                    ],
                  )
                : Center(
                    child: Padding(
                      padding: const EdgeInsets.all(16.0),
                      child: Text(
                        estaCerrado
                            ? 'Este ticket está ${ticketActual.estado == 'CANCELADO' ? 'cancelado' : 'cerrado'}. No se pueden enviar más mensajes.'
                            : ticketActual.mantencionProgramada
                                ? 'Solo administración y los soportes que la tomaron pueden comentar.'
                            : ticketActual.asignado == null
                                ? 'Debes tomar este ticket para poder enviar mensajes'
                                : 'Solo el soporte asignado puede escribir; tú ves la conversación en modo lectura.',
                        style: TextStyle(
                          color: palette.mutedForeground,
                          fontSize: 14,
                          fontStyle: FontStyle.italic,
                        ),
                        textAlign: TextAlign.center,
                      ),
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildMessageBubble(
    TicketComment comentario,
    AppColorPalette palette,
  ) {
    final isSoporte = comentario.esSoporte;

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Row(
        mainAxisAlignment: isSoporte
            ? MainAxisAlignment.end
            : MainAxisAlignment.start,
        children: [
          Flexible(
            child: Column(
              crossAxisAlignment: isSoporte
                  ? CrossAxisAlignment.end
                  : CrossAxisAlignment.start,
              children: [
                // Nombre del autor
                Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 4,
                  ),
                  child: Text(
                    comentario.autorNombre ?? 'Usuario',
                    style: TextStyle(
                      color: isSoporte
                          ? Colors.blue[700]
                          : palette.mutedForeground,
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),

                // Burbuja del mensaje
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 12,
                  ),
                  decoration: BoxDecoration(
                    gradient: isSoporte
                        ? LinearGradient(
                            colors: [Colors.blue[600]!, Colors.blue[500]!],
                          )
                        : null,
                    color: isSoporte ? null : palette.secondary,
                    borderRadius: BorderRadius.only(
                      topLeft: const Radius.circular(20),
                      topRight: const Radius.circular(20),
                      bottomLeft: isSoporte
                          ? const Radius.circular(20)
                          : const Radius.circular(4),
                      bottomRight: isSoporte
                          ? const Radius.circular(4)
                          : const Radius.circular(20),
                    ),
                    border: isSoporte
                        ? null
                        : Border.all(color: palette.border),
                  ),
                  child: Text(
                    comentario.mensaje,
                    style: TextStyle(
                      color: isSoporte ? Colors.white : palette.foreground,
                      fontSize: 15,
                      height: 1.4,
                    ),
                  ),
                ),

                // Timestamp con ticks de estado
                Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 4,
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        _formatTime(comentario.createdAt),
                        style: TextStyle(
                          color: isSoporte
                              ? Colors.blue[600]
                              : palette.mutedForeground,
                          fontSize: 11,
                        ),
                      ),
                      // Mostrar ticks solo si soy el autor (soporte)
                      if (isSoporte) ...[
                        const SizedBox(width: 4),
                        _buildStatusIcon(comentario.status),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
