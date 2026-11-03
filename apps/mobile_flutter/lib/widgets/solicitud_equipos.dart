import 'package:flutter/material.dart';
import '../models/ticket_model.dart';
import '../services/api_service.dart';
import '../theme/app_theme.dart';
import '../tickets/solicitud_ejecucion.dart' as reglas;

/// Lista de equipos de una SOLICITUD, con su resultado y (solo para el
/// soporte asignado) las acciones para ejecutarla. Sustituye, para este tipo
/// de ticket, a la tarjeta "Equipos" con el flujo de reparación: acá no hay
/// escaneo de QR ni notas técnicas, cada equipo lleva su propio resultado.
///
/// Espejo de `apps/web/src/components/tickets/SolicitudEquipos.tsx`: el
/// color se reserva para el resultado (barra lateral y punto), el resto de
/// la tarjeta queda en gris neutro.
class SolicitudEquipos extends StatelessWidget {
  final String ticketId;
  final List<TicketEquipmentItem> items;
  final bool alcanceEspacioCompleto;
  final String ubicacion;
  final bool puedeEjecutar;
  final VoidCallback onCambiado;

  const SolicitudEquipos({
    super.key,
    required this.ticketId,
    required this.items,
    required this.alcanceEspacioCompleto,
    required this.ubicacion,
    required this.puedeEjecutar,
    required this.onCambiado,
  });

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Card(
      color: palette.card,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: palette.border, width: 1),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'Equipos de la solicitud',
                  style: TextStyle(
                    color: palette.foreground,
                    fontSize: 16,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                if (alcanceEspacioCompleto)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    decoration: BoxDecoration(
                      color: palette.secondary,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: palette.border),
                    ),
                    child: Text(
                      '$ubicacion completo',
                      style: TextStyle(color: palette.mutedForeground, fontSize: 11),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 12),
            ...items.map(
              (item) => Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: _SolicitudEquipoItem(
                  ticketId: ticketId,
                  item: item,
                  puedeEjecutar: puedeEjecutar,
                  onCambiado: onCambiado,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

Color _resultadoColor(AppColorPalette palette, String? resultado) {
  switch (resultado) {
    case 'APLICADO':
      return Colors.green.shade600;
    case 'CON_FALLA':
      return Colors.red.shade600;
    case 'OMITIDO':
      return Colors.amber.shade700;
    default:
      return palette.mutedForeground;
  }
}

String _nombreEquipo(TicketEquipmentItem item) {
  final partes = [item.equipo?.tipo, item.equipo?.marca, item.equipo?.modelo]
      .where((e) => e != null && e.isNotEmpty)
      .toList();
  return partes.isNotEmpty ? partes.join(' ') : 'Equipo #${item.equipoId}';
}

class _SolicitudEquipoItem extends StatefulWidget {
  final String ticketId;
  final TicketEquipmentItem item;
  final bool puedeEjecutar;
  final VoidCallback onCambiado;

  const _SolicitudEquipoItem({
    required this.ticketId,
    required this.item,
    required this.puedeEjecutar,
    required this.onCambiado,
  });

  @override
  State<_SolicitudEquipoItem> createState() => _SolicitudEquipoItemState();
}

class _SolicitudEquipoItemState extends State<_SolicitudEquipoItem> {
  final ApiService _apiService = ApiService();
  reglas.AccionItemSolicitud? _accionAbierta;
  late TextEditingController _textoController;
  bool _guardando = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _textoController = TextEditingController(text: widget.item.detalle ?? '');
  }

  @override
  void dispose() {
    _textoController.dispose();
    super.dispose();
  }

  void _abrir(reglas.AccionItemSolicitud accion) {
    setState(() {
      _accionAbierta = accion;
      _textoController.text = widget.item.detalle ?? '';
      _error = null;
    });
  }

  void _cancelar() {
    setState(() {
      _accionAbierta = null;
      _error = null;
    });
  }

  Future<void> _confirmar() async {
    final accion = _accionAbierta;
    if (accion == null) return;
    final texto = _textoController.text.trim();

    if (accion is reglas.AccionAbrirFalla) {
      if (texto.isEmpty) {
        setState(() => _error = 'Describe la falla que encontraste en el equipo');
        return;
      }
      setState(() {
        _guardando = true;
        _error = null;
      });
      try {
        await _apiService.abrirFallaEnlazada(widget.item.id, descripcion: texto);
        if (!mounted) return;
        setState(() => _accionAbierta = null);
        widget.onCambiado();
      } catch (e) {
        if (!mounted) return;
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      } finally {
        if (mounted) setState(() => _guardando = false);
      }
      return;
    }

    final resultadoNuevo = (accion as reglas.AccionResultado).resultado;
    if (reglas.exigeDetalle(resultadoNuevo) && texto.isEmpty) {
      setState(() {
        _error =
            'Un equipo ${reglas.resultadoLabel(resultadoNuevo).toLowerCase()} necesita un detalle que explique por qué';
      });
      return;
    }
    setState(() {
      _guardando = true;
      _error = null;
    });
    try {
      await _apiService.marcarResultadoItem(widget.item.id, resultado: resultadoNuevo, detalle: texto);
      if (!mounted) return;
      setState(() => _accionAbierta = null);
      widget.onCambiado();
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _guardando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final item = widget.item;
    final resultado = item.resultado;
    final fallaAbierta = reglas.fallaAbiertaDe(
      item.fallasDerivadas
          .map((f) => reglas.FallaDerivadaResumen(id: f.id, estado: f.estado))
          .toList(),
    );
    final acciones = widget.puedeEjecutar
        ? reglas.accionesDisponibles(resultado, fallaAbierta != null)
        : const <reglas.AccionItemSolicitud>[];
    final color = _resultadoColor(palette, resultado);

    return Container(
      decoration: BoxDecoration(
        color: palette.card,
        borderRadius: BorderRadius.circular(12),
        border: Border(
          left: BorderSide(color: color, width: 4),
          top: BorderSide(color: palette.border),
          right: BorderSide(color: palette.border),
          bottom: BorderSide(color: palette.border),
        ),
      ),
      padding: const EdgeInsets.all(12),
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
                      _nombreEquipo(item),
                      style: TextStyle(
                        color: palette.foreground,
                        fontSize: 14,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    if (item.equipo?.codigoQR != null)
                      Text(
                        item.equipo!.codigoQR!,
                        style: TextStyle(
                          color: palette.mutedForeground,
                          fontSize: 11,
                          fontFamily: 'monospace',
                        ),
                      ),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(6)),
                child: Text(
                  reglas.resultadoLabel(resultado),
                  style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.bold),
                ),
              ),
            ],
          ),

          if (item.detalle != null && item.detalle!.isNotEmpty && _accionAbierta == null) ...[
            const SizedBox(height: 8),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: palette.secondary,
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(
                item.detalle!,
                style: TextStyle(color: palette.mutedForeground, fontSize: 12),
              ),
            ),
          ],

          if (fallaAbierta != null) ...[
            const SizedBox(height: 8),
            if (widget.puedeEjecutar)
              Text(
                'Este equipo tiene una falla abierta; ciérrala o resuélvela para continuar.',
                style: TextStyle(color: palette.mutedForeground, fontSize: 12),
              ),
            const SizedBox(height: 4),
            Text(
              'Ver falla enlazada #${fallaAbierta.id}',
              style: TextStyle(
                color: palette.primary,
                fontSize: 12,
                fontWeight: FontWeight.w600,
                decoration: TextDecoration.underline,
              ),
            ),
          ],

          if (widget.puedeEjecutar && acciones.isNotEmpty && _accionAbierta == null) ...[
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: acciones.map((accion) {
                return OutlinedButton(
                  onPressed: () => _abrir(accion),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: palette.foreground,
                    side: BorderSide(color: palette.border),
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    minimumSize: const Size(0, 32),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                  ),
                  child: Text(accion.etiqueta, style: const TextStyle(fontSize: 12)),
                );
              }).toList(),
            ),
          ],

          if (_accionAbierta != null) ...[
            const SizedBox(height: 10),
            Text(
              _accionAbierta is reglas.AccionAbrirFalla
                  ? 'Describe la falla que encontraste'
                  : reglas.exigeDetalle((_accionAbierta as reglas.AccionResultado).resultado)
                      ? 'Detalle (obligatorio): ${(_accionAbierta as reglas.AccionResultado).resultado == 'CON_FALLA' ? 'el síntoma' : 'por qué se omite'}'
                      : 'Detalle (opcional): versión o método que usaste',
              style: TextStyle(color: palette.mutedForeground, fontSize: 12, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 6),
            TextField(
              controller: _textoController,
              maxLines: 2,
              maxLength: 1000,
              enabled: !_guardando,
              style: TextStyle(color: palette.foreground, fontSize: 13),
              decoration: InputDecoration(
                filled: true,
                fillColor: palette.secondary,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(8),
                  borderSide: BorderSide(color: palette.border),
                ),
                contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              ),
            ),
            if (_error != null) ...[
              const SizedBox(height: 6),
              Text(_error!, style: TextStyle(color: palette.destructive, fontSize: 12)),
            ],
            const SizedBox(height: 8),
            Row(
              children: [
                ElevatedButton(
                  onPressed: _guardando ? null : _confirmar,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: palette.primary,
                    foregroundColor: palette.primaryForeground,
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                  ),
                  child: _guardando
                      ? SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            valueColor: AlwaysStoppedAnimation(palette.primaryForeground),
                          ),
                        )
                      : Text(_accionAbierta is reglas.AccionAbrirFalla ? 'Abrir falla' : 'Guardar'),
                ),
                const SizedBox(width: 8),
                TextButton(
                  onPressed: _guardando ? null : _cancelar,
                  child: Text('Cancelar', style: TextStyle(color: palette.mutedForeground)),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
