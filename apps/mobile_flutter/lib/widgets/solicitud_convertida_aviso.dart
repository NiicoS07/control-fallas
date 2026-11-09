import 'package:flutter/material.dart';
import '../models/ticket_model.dart';
import '../theme/app_theme.dart';

/// La conversión es definitiva, incluso si se cancela la programación.
class SolicitudConvertidaAviso extends StatelessWidget {
  final List<MantencionDerivadaInfo> mantenciones;
  final ValueChanged<int> onVerMantencion;
  const SolicitudConvertidaAviso({
    super.key,
    required this.mantenciones,
    required this.onVerMantencion,
  });
  @override
  Widget build(BuildContext context) {
    if (mantenciones.isEmpty) return const SizedBox.shrink();
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Esta solicitud se convirtió en mantención. El trabajo continúa allí y la solicitud no se vuelve a ejecutar.',
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: mantenciones
                  .map(
                    (m) => TextButton(
                      onPressed: () => onVerMantencion(m.id),
                      style: TextButton.styleFrom(
                        minimumSize: context.botonEnFila,
                      ),
                      child: Text(
                        'Ver mantención #${m.id}${m.estado == 'CANCELADO' ? ' (cancelada)' : ''}',
                      ),
                    ),
                  )
                  .toList(),
            ),
          ],
        ),
      ),
    );
  }
}
