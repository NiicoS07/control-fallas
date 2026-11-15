import 'package:flutter/material.dart';
import '../providers/tickets_provider.dart';
import 'async_action_button.dart';
import 'package:provider/provider.dart';
import '../models/ticket_model.dart';
import '../providers/auth_provider.dart';
import '../services/api_service.dart';
import '../theme/app_theme.dart';
import '../tickets/solicitud_ejecucion.dart' as reglas;

/// Botón "Reabrir solicitud" para una SOLICITUD ya CERRADA: solo lo ve el
/// admin o el soporte asignado (`SOLICITUD_REOPEN`), nunca la credencial que
/// la pidió -- ver `muestraBotonReabrir`.
///
/// Reabrir repone a PENDIENTE el resultado de **todos** los equipos de la
/// solicitud: una solicitud cerrada no tiene equipos pendientes ni con falla
/// (eso bloquea el cierre), así que "reabrir" y "reabrir todos los equipos"
/// son la misma operación acá.
///
/// Espejo de `apps/web/src/components/tickets/SolicitudReabrir.tsx`.
class SolicitudReabrir extends StatefulWidget {
  final Ticket ticket;
  final ApiService? apiService;
  final VoidCallback onCambiado;

  const SolicitudReabrir({
    super.key,
    required this.ticket,
    required this.onCambiado,
    this.apiService,
  });

  @override
  State<SolicitudReabrir> createState() => _SolicitudReabrirState();
}

class _SolicitudReabrirState extends State<SolicitudReabrir> {
  late final ApiService _apiService = widget.apiService ?? ApiService();
  bool _abierto = false;
  final TextEditingController _motivoController = TextEditingController();
  bool _guardando = false;
  String? _error;

  @override
  void dispose() {
    _motivoController.dispose();
    super.dispose();
  }

  Future<void> _confirmar() async {
    final provider = context.read<TicketsProvider>();
    final session = provider.cacheSession;
    if (_guardando) return;
    setState(() {
      _guardando = true;
      _error = null;
    });
    try {
      final equiposSeleccionados = widget.ticket.itemsEquipo
          .map((item) => item.id)
          .toList();
      final motivo = _motivoController.text.trim();
      final response = await _apiService.reabrirTicket(
        widget.ticket.id,
        equiposSeleccionados: equiposSeleccionados,
        motivo: motivo.isEmpty ? null : motivo,
      );
      if (!mounted || !provider.isSessionCurrent(session)) {
        return;
      }
      await provider.applyMutationResponse(
        widget.ticket,
        response,
        session: session,
        apiService: _apiService,
      );
      if (!mounted || !provider.isSessionCurrent(session)) {
        return;
      }
      setState(() {
        _abierto = false;
        _motivoController.clear();
      });
      widget.onCambiado();
    } catch (e) {
      if (!mounted || !provider.isSessionCurrent(session)) {
        return;
      }
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _guardando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final usuario = context.watch<AuthProvider>().user;
    final ticket = widget.ticket;

    final muestra = reglas.muestraBotonReabrir(
      tipo: ticket.tipo,
      estado: ticket.estado,
      userId: usuario?.id,
      userRol: usuario?.rol,
      asignadoAId: ticket.asignado?.id,
    );
    if (!muestra || ticket.solicitudConvertida) return const SizedBox.shrink();

    return Card(
      color: palette.card,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: palette.border, width: 1),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: _abierto ? _buildFormulario(palette) : _buildBoton(palette),
      ),
    );
  }

  Widget _buildBoton(AppColorPalette palette) {
    return Align(
      alignment: Alignment.centerLeft,
      child: OutlinedButton.icon(
        onPressed: () => setState(() => _abierto = true),
        icon: const Icon(Icons.replay),
        label: const Text('Reabrir solicitud'),
        style: OutlinedButton.styleFrom(
          foregroundColor: palette.foreground,
          side: BorderSide(color: palette.border),
          padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 16),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(10),
          ),
        ),
      ),
    );
  }

  Widget _buildFormulario(AppColorPalette palette) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Reabrir solicitud',
          style: TextStyle(
            color: palette.foreground,
            fontSize: 16,
            fontWeight: FontWeight.bold,
          ),
        ),
        const SizedBox(height: 8),
        Text(
          'Esto repone a Pendiente el resultado de todos los equipos de esta solicitud, para volver a ejecutarla.',
          style: TextStyle(color: palette.mutedForeground, fontSize: 13),
        ),
        const SizedBox(height: 12),
        Text(
          'Motivo (opcional)',
          style: TextStyle(
            color: palette.foreground,
            fontSize: 13,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 6),
        TextField(
          controller: _motivoController,
          maxLines: 2,
          enabled: !_guardando,
          style: TextStyle(color: palette.foreground),
          decoration: InputDecoration(
            filled: true,
            fillColor: palette.secondary,
            hintText: 'El problema persiste',
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(8),
              borderSide: BorderSide(color: palette.border),
            ),
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 10,
              vertical: 8,
            ),
          ),
        ),
        if (_error != null) ...[
          const SizedBox(height: 8),
          Text(
            _error!,
            style: TextStyle(color: palette.destructive, fontSize: 13),
          ),
        ],
        const SizedBox(height: 12),
        // Wrap y no Row: en una pantalla angosta los botones pasan a la
        // línea siguiente en vez de salirse del borde.
        Wrap(
          spacing: 8,
          runSpacing: 8,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            AsyncActionButton(
              onPressed: _guardando ? null : _confirmar,
              style: ElevatedButton.styleFrom(
                backgroundColor: palette.primary,
                foregroundColor: palette.primaryForeground,
                // Sin esto el botón pide ancho infinito dentro del Row y no
                // se pinta: ver `botonEnFila`.
                minimumSize: context.botonEnFila,
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 10,
                ),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(10),
                ),
              ),
              label: const Text('Confirmar reapertura'),
            ),
            TextButton(
              onPressed: _guardando
                  ? null
                  : () => setState(() {
                      _abierto = false;
                      _error = null;
                    }),
              style: TextButton.styleFrom(minimumSize: context.botonEnFila),
              child: Text(
                'Cancelar',
                style: TextStyle(color: palette.mutedForeground),
              ),
            ),
          ],
        ),
      ],
    );
  }
}
