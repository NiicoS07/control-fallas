import 'package:flutter/material.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';
import '../services/api_service.dart';
import '../models/equipment_model.dart';
import '../models/ticket_model.dart';
import 'lab_map_screen.dart';
import 'ticket_detail_screen.dart';

class EquipmentDetailScreenByQR extends StatefulWidget {
  final String qrCode;

  const EquipmentDetailScreenByQR({
    Key? key,
    required this.qrCode,
  }) : super(key: key);

  @override
  State<EquipmentDetailScreenByQR> createState() =>
      _EquipmentDetailScreenByQRState();
}

class _EquipmentDetailScreenByQRState
    extends State<EquipmentDetailScreenByQR> {
  final ApiService _apiService = ApiService();
  Equipment? _equipment;
  bool _isLoading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadEquipment();
  }

  Future<void> _loadEquipment() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });

    try {
      final response = await _apiService.getEquipmentByQR(widget.qrCode);
      setState(() {
        _equipment = Equipment.fromJson(response);
        _isLoading = false;
      });
    } catch (e) {
      setState(() {
        _error = e.toString();
        _isLoading = false;
      });
    }
  }

  Color _getStatusColor(String estado) {
    switch (estado) {
      case 'DISPONIBLE':
      case 'ACTIVO':
        return Colors.green;
      case 'EN_USO':
        return Colors.blue;
      case 'MANTENIMIENTO':
        return Colors.orange;
      case 'REPARACION':
      case 'FALLA_REPORTADA':
        return Colors.red;
      case 'FUERA_SERVICIO':
        return Colors.grey[800]!;
      default:
        return Colors.grey;
    }
  }

  IconData _getStatusIcon(String estado) {
    switch (estado) {
      case 'DISPONIBLE':
      case 'ACTIVO':
        return Icons.check_circle;
      case 'EN_USO':
        return Icons.computer;
      case 'MANTENIMIENTO':
        return Icons.build;
      case 'REPARACION':
      case 'FALLA_REPORTADA':
        return Icons.warning;
      case 'FUERA_SERVICIO':
        return Icons.block;
      default:
        return Icons.help;
    }
  }

  String _getEstadoDisplay(String estado) {
    switch (estado) {
      case 'ACTIVO':
        return 'Activo';
      case 'DISPONIBLE':
        return 'Disponible';
      case 'EN_USO':
        return 'En Uso';
      case 'MANTENIMIENTO':
        return 'Mantenimiento';
      case 'REPARACION':
        return 'En Reparación';
      case 'FALLA_REPORTADA':
        return 'Falla Reportada';
      case 'FUERA_SERVICIO':
        return 'Fuera de Servicio';
      default:
        return estado;
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF0f172a),
      appBar: AppBar(
        title: Text(
          widget.qrCode,
          style: const TextStyle(
            fontWeight: FontWeight.bold,
            color: Color(0xFFf8fafc),
            fontSize: 16,
          ),
        ),
        backgroundColor: const Color(0xFF1e293b),
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back, color: Color(0xFFf8fafc)),
          onPressed: () => Navigator.of(context).pop(),
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh, color: Color(0xFF94a3b8)),
            onPressed: _loadEquipment,
            tooltip: 'Recargar',
          ),
        ],
      ),
      body: _isLoading
          ? const Center(
              child: SpinKitFadingCircle(
                color: Color(0xFFf97316),
                size: 50.0,
              ),
            )
          : _error != null
              ? Center(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const Icon(
                        Icons.error_outline,
                        color: Colors.red,
                        size: 60,
                      ),
                      const SizedBox(height: 16),
                      Text(
                        'Error al cargar equipo',
                        style: TextStyle(
                          color: Colors.red[300],
                          fontSize: 18,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 24),
                        child: Text(
                          _error!,
                          style: const TextStyle(
                            color: Color(0xFF94a3b8),
                            fontSize: 14,
                          ),
                          textAlign: TextAlign.center,
                        ),
                      ),
                      const SizedBox(height: 24),
                      ElevatedButton.icon(
                        onPressed: _loadEquipment,
                        icon: const Icon(Icons.refresh),
                        label: const Text('Reintentar'),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFFf97316),
                          foregroundColor: const Color(0xFF0f172a),
                        ),
                      ),
                    ],
                  ),
                )
              : _equipment == null
                  ? const Center(
                      child: Text(
                        'Equipo no encontrado',
                        style: TextStyle(
                          color: Color(0xFF94a3b8),
                          fontSize: 18,
                        ),
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: _loadEquipment,
                      color: const Color(0xFFf97316),
                      child: SingleChildScrollView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            // Estado del equipo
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
                                child: Row(
                                  children: [
                                    Container(
                                      padding: const EdgeInsets.all(12),
                                      decoration: BoxDecoration(
                                        color: _getStatusColor(_equipment!.estado)
                                            .withOpacity(0.2),
                                        borderRadius: BorderRadius.circular(12),
                                      ),
                                      child: Icon(
                                        _getStatusIcon(_equipment!.estado),
                                        color: _getStatusColor(_equipment!.estado),
                                        size: 32,
                                      ),
                                    ),
                                    const SizedBox(width: 16),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          const Text(
                                            'Estado',
                                            style: TextStyle(
                                              color: Color(0xFF94a3b8),
                                              fontSize: 14,
                                            ),
                                          ),
                                          const SizedBox(height: 4),
                                          Text(
                                            _getEstadoDisplay(_equipment!.estado),
                                            style: TextStyle(
                                              color: _getStatusColor(
                                                  _equipment!.estado),
                                              fontSize: 20,
                                              fontWeight: FontWeight.bold,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),

                            const SizedBox(height: 16),

                            // Información del equipo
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
                                      'Información del Equipo',
                                      style: TextStyle(
                                        color: Color(0xFFf8fafc),
                                        fontSize: 18,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                    const SizedBox(height: 16),
                                    _buildInfoRow(
                                        'Tipo', _equipment!.tipo, Icons.category),
                                    if (_equipment!.marca != null)
                                      _buildInfoRow('Marca', _equipment!.marca!,
                                          Icons.business),
                                    if (_equipment!.modelo != null)
                                      _buildInfoRow('Modelo',
                                          _equipment!.modelo!, Icons.inventory),
                                    if (_equipment!.numeroSerie != null)
                                      _buildInfoRow(
                                          'N° de Serie',
                                          _equipment!.numeroSerie!,
                                          Icons.numbers),
                                  ],
                                ),
                              ),
                            ),

                            const SizedBox(height: 16),

                            // Ubicación
                            if (_equipment!.ubicacion != null)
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
                                        'Ubicación',
                                        style: TextStyle(
                                          color: Color(0xFFf8fafc),
                                          fontSize: 18,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                      const SizedBox(height: 16),
                                      Row(
                                        children: [
                                          const Icon(
                                            Icons.location_on,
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
                                                  _equipment!.ubicacion!
                                                      .getDisplayName(),
                                                  style: const TextStyle(
                                                    color: Color(0xFFf8fafc),
                                                    fontSize: 16,
                                                    fontWeight: FontWeight.w600,
                                                  ),
                                                ),
                                                if (_equipment!.ubicacion!.piso !=
                                                    null)
                                                  Text(
                                                    'Piso ${_equipment!.ubicacion!.piso!.numero}',
                                                    style: const TextStyle(
                                                      color: Color(0xFF94a3b8),
                                                      fontSize: 14,
                                                    ),
                                                  ),
                                              ],
                                            ),
                                          ),
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                              ),

                            const SizedBox(height: 16),

                            // Botón Ver en Mapa
                            if (_equipment!.ubicacion != null &&
                                (_equipment!.ubicacion!.laboratorio != null ||
                                    _equipment!.ubicacion!.aula != null))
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
                                  onTap: () {
                                    final labId = _equipment!.ubicacion!.laboratorio?.id ??
                                        _equipment!.ubicacion!.aula?.id;
                                    if (labId != null) {
                                      Navigator.of(context).push(
                                        MaterialPageRoute(
                                          builder: (_) => LabMapScreen(
                                            laboratorioId: labId,
                                            highlightEquipoId: _equipment!.id,
                                          ),
                                        ),
                                      );
                                    }
                                  },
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
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                'Ver en Mapa',
                                                style: TextStyle(
                                                  color: Color(0xFFf8fafc),
                                                  fontSize: 18,
                                                  fontWeight: FontWeight.bold,
                                                ),
                                              ),
                                              SizedBox(height: 4),
                                              Text(
                                                'Ver ubicación en el layout del laboratorio',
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

                            // Historial de tickets
                            if (_equipment!.historialTickets.isNotEmpty)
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
                                        children: [
                                          const Text(
                                            'Historial de Tickets',
                                            style: TextStyle(
                                              color: Color(0xFFf8fafc),
                                              fontSize: 18,
                                              fontWeight: FontWeight.bold,
                                            ),
                                          ),
                                          const SizedBox(width: 8),
                                          Container(
                                            padding: const EdgeInsets.symmetric(
                                              horizontal: 8,
                                              vertical: 2,
                                            ),
                                            decoration: BoxDecoration(
                                              color: const Color(0xFFf97316),
                                              borderRadius:
                                                  BorderRadius.circular(12),
                                            ),
                                            child: Text(
                                              '${_equipment!.historialTickets.length}',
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
                                      ...(_equipment!.historialTickets
                                          .take(5)
                                          .map((ticket) {
                                        return InkWell(
                                          onTap: () {
                                            // Convertir TicketHistory a Ticket
                                            final ticketModel = Ticket(
                                              id: ticket.id,
                                              titulo: ticket.titulo,
                                              descripcion: ticket.descripcion,
                                              estado: ticket.estado,
                                              prioridad: ticket.prioridad ?? 'MEDIA',
                                              fechaCreacion: ticket.fechaCreacion,
                                              asignado: null,
                                              reportadoPorNombre: ticket.reportadoPorNombre,
                                            );

                                            // Navegar al detalle del ticket
                                            Navigator.of(context).push(
                                              MaterialPageRoute(
                                                builder: (_) => TicketDetailScreen(
                                                  ticket: ticketModel,
                                                ),
                                              ),
                                            ).then((_) {
                                              // Recargar equipo al volver
                                              _loadEquipment();
                                            });
                                          },
                                          child: Padding(
                                            padding: const EdgeInsets.only(
                                                bottom: 12),
                                            child: Row(
                                              crossAxisAlignment:
                                                  CrossAxisAlignment.start,
                                              children: [
                                                const Icon(
                                                  Icons.confirmation_number,
                                                  color: Color(0xFF64748b),
                                                  size: 20,
                                                ),
                                                const SizedBox(width: 12),
                                                Expanded(
                                                  child: Column(
                                                    crossAxisAlignment:
                                                        CrossAxisAlignment.start,
                                                    children: [
                                                      Text(
                                                        ticket.titulo,
                                                        style: const TextStyle(
                                                          color:
                                                              Color(0xFFf8fafc),
                                                          fontSize: 14,
                                                          fontWeight:
                                                              FontWeight.w600,
                                                        ),
                                                      ),
                                                      const SizedBox(height: 4),
                                                      Row(
                                                        children: [
                                                          Container(
                                                            padding: const EdgeInsets
                                                                .symmetric(
                                                              horizontal: 6,
                                                              vertical: 2,
                                                            ),
                                                            decoration: BoxDecoration(
                                                              color: _getTicketStatusColor(
                                                                      ticket.estado)
                                                                  .withOpacity(0.2),
                                                              borderRadius:
                                                                  BorderRadius
                                                                      .circular(4),
                                                            ),
                                                            child: Text(
                                                              ticket.getEstadoDisplay(),
                                                              style: TextStyle(
                                                                color:
                                                                    _getTicketStatusColor(
                                                                        ticket.estado),
                                                                fontSize: 10,
                                                                fontWeight:
                                                                    FontWeight.w600,
                                                              ),
                                                            ),
                                                          ),
                                                          const SizedBox(width: 8),
                                                          Text(
                                                            '${ticket.fechaCreacion.day}/${ticket.fechaCreacion.month}/${ticket.fechaCreacion.year}',
                                                            style: const TextStyle(
                                                              color:
                                                                  Color(0xFF64748b),
                                                              fontSize: 12,
                                                            ),
                                                          ),
                                                        ],
                                                      ),
                                                    ],
                                                  ),
                                                ),
                                                const Icon(
                                                  Icons.arrow_forward_ios,
                                                  color: Color(0xFF64748b),
                                                  size: 14,
                                                ),
                                              ],
                                            ),
                                          ),
                                        );
                                      }).toList()),
                                    ],
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),
                    ),
    );
  }

  Widget _buildInfoRow(String label, String value, IconData icon) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Row(
        children: [
          Icon(
            icon,
            color: const Color(0xFF64748b),
            size: 20,
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: const TextStyle(
                    color: Color(0xFF64748b),
                    fontSize: 12,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  value,
                  style: const TextStyle(
                    color: Color(0xFFf8fafc),
                    fontSize: 16,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Color _getTicketStatusColor(String estado) {
    switch (estado) {
      case 'PENDIENTE':
        return Colors.grey;
      case 'EN_PROGRESO':
        return Colors.blue;
      case 'RESUELTO':
        return Colors.green;
      case 'CERRADO':
        return Colors.grey[800]!;
      default:
        return Colors.grey;
    }
  }
}
