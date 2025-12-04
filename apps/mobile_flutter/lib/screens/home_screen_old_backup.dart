import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../services/api_service.dart';
import '../services/notification_service.dart';
import '../models/ticket_model.dart';
import '../theme/app_theme.dart';
import 'login_screen.dart';
import 'settings_screen.dart';
import 'ticket_detail_screen.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({Key? key}) : super(key: key);

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  final ApiService _apiService = ApiService();
  List<Ticket> _tickets = [];
  bool _isLoading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadTickets();

    // Procesar mensaje pendiente si la app se abrió desde una notificación
    WidgetsBinding.instance.addPostFrameCallback((_) {
      NotificationService().processPendingMessage();
    });
  }

  Future<void> _loadTickets() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });

    try {
      final response = await _apiService.getAssignedTickets();
      setState(() {
        _tickets = response.map((json) => Ticket.fromJson(json)).toList();
        _isLoading = false;
      });
    } catch (e) {
      setState(() {
        _error = e.toString();
        _isLoading = false;
      });
    }
  }

  Future<void> _handleLogout() async {
    final authProvider = Provider.of<AuthProvider>(context, listen: false);
    await authProvider.logout();

    if (mounted) {
      Navigator.of(context).pushReplacement(
        MaterialPageRoute(builder: (_) => const LoginScreen()),
      );
    }
  }

  Future<void> _tomarTicket(String ticketId) async {
    try {
      // Mostrar loading
      showDialog(
        context: context,
        barrierDismissible: false,
        builder: (context) => const Center(
          child: CircularProgressIndicator(),
        ),
      );

      await _apiService.asignarTicket(ticketId);

      if (mounted) {
        Navigator.of(context).pop(); // Cerrar loading

        // Mostrar mensaje de éxito
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Ticket asignado exitosamente'),
            backgroundColor: Colors.green,
            duration: Duration(seconds: 2),
          ),
        );

        // Recargar tickets
        _loadTickets();
      }
    } catch (e) {
      if (mounted) {
        Navigator.of(context).pop(); // Cerrar loading

        // Mostrar error
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Error: ${e.toString().replaceAll('Exception: ', '')}'),
            backgroundColor: Colors.red,
            duration: const Duration(seconds: 3),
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
        return palette.border;
      case 'EN_PROGRESO':
        return palette.chart3;
      case 'RESUELTO':
        return palette.chart2;
      case 'CERRADO':
        return palette.mutedForeground;
      default:
        return palette.mutedForeground;
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final textTheme = Theme.of(context).textTheme;
    return Scaffold(
      backgroundColor: palette.background,
      appBar: AppBar(
        backgroundColor: palette.background,
        surfaceTintColor: Colors.transparent,
        leading: IconButton(
          icon: Icon(Icons.settings, color: palette.foreground),
          onPressed: () {
            Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => const SettingsScreen()),
            );
          },
          tooltip: 'Configuración',
        ),
        title: Text(
          'Mis Tickets',
          style: textTheme.titleLarge?.copyWith(
            fontWeight: FontWeight.bold,
            color: palette.foreground,
          ),
        ),
        actions: [
          IconButton(
            icon: Icon(Icons.refresh, color: palette.mutedForeground),
            onPressed: _loadTickets,
            tooltip: 'Recargar',
          ),
          IconButton(
            icon: Icon(Icons.logout, color: palette.mutedForeground),
            onPressed: _handleLogout,
            tooltip: 'Cerrar sesión',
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
          : _error != null
              ? Center(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(
                        Icons.error_outline,
                        color: palette.destructive,
                        size: 60,
                      ),
                      const SizedBox(height: 16),
                      Text(
                        'Error al cargar tickets',
                        style: textTheme.titleMedium?.copyWith(
                          color: palette.destructive,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 24),
                        child: Text(
                          _error!,
                          style: textTheme.bodyMedium?.copyWith(
                            color: palette.mutedForeground,
                          ),
                          textAlign: TextAlign.center,
                        ),
                      ),
                      const SizedBox(height: 24),
                      FilledButton.icon(
                        onPressed: _loadTickets,
                        icon: const Icon(Icons.refresh),
                        label: const Text('Reintentar'),
                        style: FilledButton.styleFrom(
                          backgroundColor: palette.primary,
                          foregroundColor: palette.primaryForeground,
                        ),
                      ),
                    ],
                  ),
                )
              : _tickets.isEmpty
                  ? Center(
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(
                            Icons.inbox_outlined,
                            size: 80,
                            color: palette.mutedForeground,
                          ),
                          const SizedBox(height: 16),
                          Text(
                            'No tienes tickets asignados',
                            style: textTheme.titleMedium?.copyWith(
                              color: palette.foreground,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Text(
                            'Los tickets apareceran aqui cuando se reporten fallas',
                            style: textTheme.bodyMedium?.copyWith(
                              color: palette.mutedForeground,
                            ),
                            textAlign: TextAlign.center,
                          ),
                        ],
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: _loadTickets,
                      color: palette.primary,
                      child: ListView.builder(
                        padding: const EdgeInsets.all(16),
                        itemCount: _tickets.length,
                        itemBuilder: (context, index) {
                          final ticket = _tickets[index];
                          return Card(
                            color: palette.secondary,
                            margin: const EdgeInsets.only(bottom: 12),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12),
                              side: BorderSide(
                                color: palette.border,
                                width: 1,
                              ),
                            ),
                            child: InkWell(
                              borderRadius: BorderRadius.circular(12),
                              onTap: () {
                                Navigator.of(context).push(
                                  MaterialPageRoute(
                                    builder: (_) => TicketDetailScreen(
                                      ticket: ticket,
                                    ),
                                  ),
                                ).then((_) {
                                  // Recargar tickets al volver
                                  _loadTickets();
                                });
                              },
                              child: Padding(
                                padding: const EdgeInsets.all(16),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      mainAxisAlignment:
                                          MainAxisAlignment.spaceBetween,
                                      children: [
                                        Expanded(
                                          child: Text(
                                            ticket.titulo,
                                            style: textTheme.titleMedium
                                                ?.copyWith(
                                              fontSize: 16,
                                              fontWeight: FontWeight.bold,
                                              color: palette.foreground,
                                            ),
                                          ),
                                        ),
                                        Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 8,
                                            vertical: 4,
                                          ),
                                          decoration: BoxDecoration(
                                            color: _getPriorityColor(
                                              palette,
                                              ticket.prioridad,
                                            ).withOpacity(0.2),
                                            borderRadius:
                                                BorderRadius.circular(6),
                                            border: Border.all(
                                              color: _getPriorityColor(
                                                palette,
                                                ticket.prioridad,
                                              ),
                                              width: 1,
                                            ),
                                          ),
                                          child: Text(
                                            ticket.getPrioridadDisplay(),
                                            style: TextStyle(
                                              color: _getPriorityColor(
                                                palette,
                                                ticket.prioridad,
                                              ),
                                              fontSize: 12,
                                              fontWeight: FontWeight.bold,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 8),
                                    if (ticket.descripcion != null &&
                                        ticket.descripcion!.isNotEmpty)
                                      Text(
                                        ticket.descripcion!,
                                        style: textTheme.bodyMedium?.copyWith(
                                          color: palette.mutedForeground,
                                          fontSize: 14,
                                        ),
                                        maxLines: 2,
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                    const SizedBox(height: 12),
                                    Row(
                                      children: [
                                        Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 8,
                                            vertical: 4,
                                          ),
                                          decoration: BoxDecoration(
                                            color: _getStatusColor(
                                              palette,
                                              ticket.estado,
                                            ).withOpacity(0.2),
                                            borderRadius:
                                                BorderRadius.circular(6),
                                          ),
                                          child: Text(
                                            ticket.getEstadoDisplay(),
                                            style: TextStyle(
                                              color: _getStatusColor(
                                                palette,
                                                ticket.estado,
                                              ),
                                              fontSize: 12,
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                        ),
                                        const SizedBox(width: 12),
                                        Icon(
                                          Icons.access_time,
                                          size: 14,
                                          color: palette.mutedForeground,
                                        ),
                                        const SizedBox(width: 4),
                                        Text(
                                          '${ticket.fechaCreacion.day}/${ticket.fechaCreacion.month}/${ticket.fechaCreacion.year}',
                                          style: textTheme.bodySmall?.copyWith(
                                            color: palette.mutedForeground,
                                          ),
                                        ),
                                      ],
                                    ),
                                    // Mostrar información de asignación
                                    if (ticket.asignado != null) ...[
                                      const SizedBox(height: 8),
                                      Row(
                                        children: [
                                          Icon(
                                            Icons.person,
                                            size: 14,
                                            color: palette.mutedForeground,
                                          ),
                                          const SizedBox(width: 4),
                                          Text(
                                            'Asignado a: ${ticket.asignado!.nombre}',
                                            style: textTheme.bodySmall?.copyWith(
                                              color: palette.mutedForeground,
                                              fontStyle: FontStyle.italic,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ],
                                    // Botón "Tomar Ticket" si está pendiente
                                    if (ticket.estado == 'PENDIENTE' && ticket.asignado == null) ...[
                                      const SizedBox(height: 12),
                                      SizedBox(
                                        width: double.infinity,
                                        child: ElevatedButton.icon(
                                          onPressed: () => _tomarTicket(ticket.id),
                                          icon: const Icon(Icons.assignment_ind, size: 18),
                                          label: const Text('Tomar Ticket'),
                                          style: ElevatedButton.styleFrom(
                                            backgroundColor: Colors.green[600],
                                            foregroundColor: Colors.white,
                                            padding: const EdgeInsets.symmetric(vertical: 8),
                                            shape: RoundedRectangleBorder(
                                              borderRadius: BorderRadius.circular(8),
                                            ),
                                          ),
                                        ),
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                            ),
                          );
                        },
                      ),
                    ),
      // FloatingActionButton removido - ahora se escanea QR desde los tickets individuales
    );
  }
}
