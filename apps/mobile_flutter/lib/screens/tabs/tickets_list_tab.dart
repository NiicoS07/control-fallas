import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';
import 'package:google_fonts/google_fonts.dart';
import '../../providers/tickets_provider.dart';
import '../../models/ticket_model.dart';
import '../../theme/app_theme.dart';
import '../../services/api_service.dart';
import '../ticket_detail_screen.dart';

class TicketsListTab extends StatelessWidget {
  final bool showHistory;

  const TicketsListTab({
    Key? key,
    required this.showHistory,
  }) : super(key: key);

  Future<void> _tomarTicket(BuildContext context, String ticketId) async {
    final ticketsProvider = Provider.of<TicketsProvider>(context, listen: false);
    final palette = context.palette;
    final apiService = ApiService();

    // Mostrar confirmación primero
    final confirmar = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(
          '¿Tomar este ticket?',
          style: GoogleFonts.inter(fontWeight: FontWeight.bold),
        ),
        content: Text(
          'Se te asignará este ticket y serás responsable de resolverlo.',
          style: GoogleFonts.inter(),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text('Cancelar', style: TextStyle(color: palette.mutedForeground)),
          ),
          FilledButton(
            onPressed: () => Navigator.of(context).pop(true),
            style: FilledButton.styleFrom(
              backgroundColor: palette.chart2,
            ),
            child: const Text('Tomar'),
          ),
        ],
      ),
    );

    if (confirmar != true) return;

    try {
      showDialog(
        context: context,
        barrierDismissible: false,
        builder: (context) => Center(
          child: SpinKitRing(
            color: palette.primary,
            size: 50.0,
            lineWidth: 3,
          ),
        ),
      );

      await ticketsProvider.asignarTicket(ticketId);

      if (context.mounted) {
        Navigator.of(context).pop(); // Cerrar loading

        // Obtener el ticket actualizado desde la API
        final tickets = await apiService.getAssignedTickets();
        final ticketData = tickets.firstWhere(
          (t) => t['id'].toString() == ticketId,
          orElse: () => null,
        );

        if (ticketData != null) {
          final ticket = Ticket.fromJson(ticketData);

          // Navegar automáticamente a TicketDetailScreen
          Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => TicketDetailScreen(ticket: ticket),
            ),
          );

          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(
                'Ticket asignado exitosamente',
                style: GoogleFonts.inter(),
              ),
              backgroundColor: palette.chart2,
              behavior: SnackBarBehavior.floating,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
            ),
          );
        }
      }
    } catch (e) {
      if (context.mounted) {
        Navigator.of(context).pop(); // Cerrar loading
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              'Error: ${e.toString().replaceAll('Exception: ', '')}',
              style: GoogleFonts.inter(),
            ),
            backgroundColor: palette.destructive,
            behavior: SnackBarBehavior.floating,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
          ),
        );
      }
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

  Color _getStatusColor(AppColorPalette palette, String estado) {
    switch (estado) {
      case 'PENDIENTE':
        return palette.mutedForeground;
      case 'EN_PROGRESO':
        return palette.chart3;
      case 'RESUELTO':
        return palette.chart2;
      case 'CERRADO':
        return palette.foreground;
      default:
        return palette.mutedForeground;
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final textTheme = Theme.of(context).textTheme;

    return Consumer<TicketsProvider>(
      builder: (context, ticketsProvider, child) {
        final tickets = showHistory 
            ? ticketsProvider.myTickets 
            : ticketsProvider.availableTickets;
        final isLoading = ticketsProvider.isLoading;
        final error = ticketsProvider.error;

        if (isLoading && !ticketsProvider.hasCache) {
          return Center(
            child: SpinKitDoubleBounce(
              color: palette.primary,
              size: 50.0,
            ),
          );
        }

        if (error != null && !ticketsProvider.hasCache) {
          return Center(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Container(
                  padding: const EdgeInsets.all(20),
                  decoration: BoxDecoration(
                    color: palette.destructive.withOpacity(0.1),
                    shape: BoxShape.circle,
                  ),
                  child: Icon(
                    Icons.error_outline,
                    color: palette.destructive,
                    size: 40,
                  ),
                ),
                const SizedBox(height: 16),
                Text(
                  'Error al cargar tickets',
                  style: textTheme.titleMedium?.copyWith(
                    color: palette.foreground,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                const SizedBox(height: 8),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 40),
                  child: Text(
                    error,
                    style: textTheme.bodyMedium?.copyWith(
                      color: palette.mutedForeground,
                    ),
                    textAlign: TextAlign.center,
                  ),
                ),
                const SizedBox(height: 24),
                FilledButton.icon(
                  onPressed: () => ticketsProvider.refreshTickets(),
                  icon: const Icon(Icons.refresh),
                  label: const Text('Reintentar'),
                ),
              ],
            ),
          );
        }

        if (tickets.isEmpty) {
          return Center(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Container(
                  padding: const EdgeInsets.all(24),
                  decoration: BoxDecoration(
                    color: palette.secondary,
                    shape: BoxShape.circle,
                  ),
                  child: Icon(
                    showHistory ? Icons.history : Icons.inbox_outlined,
                    size: 48,
                    color: palette.mutedForeground,
                  ),
                ),
                const SizedBox(height: 24),
                Text(
                  showHistory 
                      ? 'No tienes historial de tickets'
                      : 'No hay tickets disponibles',
                  style: textTheme.titleMedium?.copyWith(
                    color: palette.foreground,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  showHistory
                      ? 'Tus tickets asignados y resueltos aparecerán aquí'
                      : '¡Todo está funcionando correctamente!',
                  style: textTheme.bodyMedium?.copyWith(
                    color: palette.mutedForeground,
                  ),
                  textAlign: TextAlign.center,
                ),
              ],
            ),
          );
        }

        return RefreshIndicator(
          onRefresh: () => ticketsProvider.refreshTickets(),
          color: palette.primary,
          backgroundColor: palette.background,
          child: Stack(
            children: [
              ListView.separated(
                padding: const EdgeInsets.all(16),
                itemCount: tickets.length,
                separatorBuilder: (context, index) => const SizedBox(height: 12),
                itemBuilder: (context, index) {
                  final ticket = tickets[index];
                  return _buildTicketCard(context, ticket, palette, textTheme);
                },
              ),
              if (isLoading && ticketsProvider.hasCache)
                Positioned(
                  top: 0,
                  left: 0,
                  right: 0,
                  child: LinearProgressIndicator(
                    backgroundColor: Colors.transparent,
                    valueColor: AlwaysStoppedAnimation(palette.primary),
                    minHeight: 2,
                  ),
                ),
            ],
          ),
        );
      },
    );
  }

  Widget _buildTicketCard(
    BuildContext context, 
    Ticket ticket, 
    AppColorPalette palette, 
    TextTheme textTheme
  ) {
    return Card(
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: () {
          Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => TicketDetailScreen(ticket: ticket),
            ),
          );
        },
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          ticket.titulo,
                          style: textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.bold,
                            color: palette.foreground,
                            height: 1.2,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Row(
                          children: [
                            Icon(
                              Icons.access_time,
                              size: 14,
                              color: palette.mutedForeground,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              '${ticket.fechaCreacion.day}/${ticket.fechaCreacion.month} • ${ticket.fechaCreacion.hour}:${ticket.fechaCreacion.minute.toString().padLeft(2, '0')}',
                              style: textTheme.bodySmall?.copyWith(
                                color: palette.mutedForeground,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 12),
                  _buildPriorityBadge(ticket.prioridad, ticket.getPrioridadDisplay(), palette),
                ],
              ),
              
              if (ticket.descripcion != null && ticket.descripcion!.isNotEmpty) ...[
                const SizedBox(height: 12),
                Text(
                  ticket.descripcion!,
                  style: textTheme.bodyMedium?.copyWith(
                    color: palette.mutedForeground,
                    height: 1.5,
                  ),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                ),
              ],
              
              const SizedBox(height: 16),
              Divider(color: palette.border.withOpacity(0.5)),
              const SizedBox(height: 12),
              
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  _buildStatusBadge(ticket.estado, ticket.getEstadoDisplay(), palette),
                  
                  if (ticket.estado == 'PENDIENTE' && ticket.asignado == null)
                    SizedBox(
                      height: 32,
                      child: FilledButton.icon(
                        onPressed: () => _tomarTicket(context, ticket.id),
                        icon: const Icon(Icons.add, size: 16),
                        label: const Text('Tomar'),
                        style: FilledButton.styleFrom(
                          backgroundColor: palette.chart2,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(horizontal: 16),
                        ),
                      ),
                    )
                  else if (ticket.asignado != null)
                    Row(
                      children: [
                        Container(
                          width: 24,
                          height: 24,
                          decoration: BoxDecoration(
                            color: palette.secondary,
                            shape: BoxShape.circle,
                            border: Border.all(color: palette.border),
                          ),
                          child: Center(
                            child: Text(
                              ticket.asignado!.nombre.substring(0, 1).toUpperCase(),
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.bold,
                                color: palette.foreground,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Text(
                          ticket.asignado!.nombre,
                          style: textTheme.bodySmall?.copyWith(
                            color: palette.mutedForeground,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ],
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildPriorityBadge(String priority, String label, AppColorPalette palette) {
    Color color = _getPriorityColor(palette, priority);
    
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: color.withOpacity(0.1),
        borderRadius: BorderRadius.circular(6),
        border: Border.all(color: color.withOpacity(0.2)),
      ),
      child: Text(
        label,
        style: TextStyle(
          color: color,
          fontSize: 11,
          fontWeight: FontWeight.w600,
          letterSpacing: 0.3,
        ),
      ),
    );
  }

  Widget _buildStatusBadge(String status, String label, AppColorPalette palette) {
    Color color = _getStatusColor(palette, status);
    
    return Row(
      children: [
        Container(
          width: 8,
          height: 8,
          decoration: BoxDecoration(
            color: color,
            shape: BoxShape.circle,
          ),
        ),
        const SizedBox(width: 6),
        Text(
          label,
          style: TextStyle(
            color: palette.mutedForeground,
            fontSize: 12,
            fontWeight: FontWeight.w500,
          ),
        ),
      ],
    );
  }
}
