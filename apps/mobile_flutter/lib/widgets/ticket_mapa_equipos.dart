import 'package:flutter/material.dart';
import '../screens/lab_map_screen.dart';
import '../theme/app_theme.dart';
import '../tickets/plano_equipos.dart';
import 'mini_plano.dart';

/// Un equipo del ticket, como lo muestra el bloque del plano.
class EquipoEnPlano {
  final int equipoId;

  /// Cómo se llama en la lista ("PC Dell", "Proyector").
  final String nombre;

  /// Código del QR, si el ticket lo trae.
  final String? codigo;

  /// Cómo está: el texto del estado (falla) o del resultado (solicitud).
  final String estado;

  /// El color de ese estado: es el único color de la tarjeta.
  final Color color;
  final String? estadoTecnico;
  final String? estadoOperativo;

  const EquipoEnPlano({
    required this.equipoId,
    required this.nombre,
    required this.estado,
    required this.color,
    this.codigo,
    this.estadoTecnico,
    this.estadoOperativo,
  });
}

/// Bloque "Dónde están": el plano del laboratorio o aula del ticket con sus
/// equipos resaltados por estado.
///
/// Tocar un equipo en el plano lo selecciona en la lista de arriba (y al
/// revés: la lista le avisa a este bloque con `seleccionado`), así que el
/// técnico puede ir del puesto a la ficha y de la ficha al puesto. El plano
/// completo, con todos los equipos del espacio y su leyenda, sigue estando a
/// un toque en `LabMapScreen`.
class TicketMapaEquipos extends StatelessWidget {
  /// El plano ya cargado, o `null` mientras se pide.
  final PlanoEspacio? plano;

  /// `true` mientras se está pidiendo por primera vez.
  final bool cargando;

  final List<EquipoEnPlano> equipos;

  final int? seleccionado;
  final void Function(int equipoId) onSeleccionar;

  /// Para abrir el plano completo.
  final int? laboratorioId;
  final int? aulaId;

  /// Una línea extra arriba del plano: la usa el detalle para avisar que lo
  /// resaltado son los equipos que faltan, después de leer un código ajeno.
  final String? nota;
  final bool esFalla;

  const TicketMapaEquipos({
    super.key,
    required this.plano,
    required this.equipos,
    required this.onSeleccionar,
    this.cargando = false,
    this.seleccionado,
    this.laboratorioId,
    this.aulaId,
    this.nota,
    this.esFalla = false,
  });

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final espacioId = laboratorioId ?? aulaId;
    // Nada que mostrar: sin espacio, o el espacio no tiene plano guardado. El
    // bloque desaparece en vez de ocupar la pantalla con un aviso inútil.
    final ubicados = espacioId == null
        ? <EquipoEnPlano>[]
        : equipos
            .where((equipo) => plano?.posicionDe(equipo.equipoId) != null)
            .toList();
    final sinUbicar = equipos.length - ubicados.length;

    return Card(
      color: palette.card,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(24),
        side: BorderSide(color: palette.border, width: 1),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  Icons.place_outlined,
                  size: 18,
                  color: palette.mutedForeground,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Plano del laboratorio',
                    style: TextStyle(
                      color: palette.foreground,
                      fontSize: 16,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
                if (espacioId != null) TextButton(
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => LabMapScreen(
                        laboratorioId: espacioId,
                        esAula: laboratorioId == null,
                        highlightEquipoIds: equipos
                            .map((equipo) => equipo.equipoId)
                            .toList(),
                        marcaFalla: esFalla,
                        highlightEquipoId:
                            seleccionado ??
                            (equipos.isNotEmpty
                                ? equipos.first.equipoId
                                : null),
                      ),
                    ),
                  ),
                  style: TextButton.styleFrom(
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                    minimumSize: const Size(0, 32),
                  ),
                  child: Text(
                    'Ver en el laboratorio',
                    style: TextStyle(color: palette.primary, fontSize: 12),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 4),
            if (cargando && plano == null)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Text(
                  'Cargando el plano...',
                  style: TextStyle(
                    color: palette.mutedForeground,
                    fontSize: 12,
                  ),
                ),
              )
            else if (ubicados.isEmpty)
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    espacioId == null
                        ? 'Este ticket no tiene un laboratorio o aula asociado.'
                        : plano == null || !plano!.tienePlano
                            ? 'Este laboratorio o aula no tiene plano disponible.'
                            : equipos.length == 1
                                ? 'El equipo no está ubicado en el plano.'
                                : 'Los equipos no están ubicados en el plano.',
                    style: TextStyle(color: palette.mutedForeground, fontSize: 12),
                  ),
                ],
              )
            else ...[
              Text(
                nota ?? 'Toca un puesto para verlo en la lista.',
                style: TextStyle(color: palette.mutedForeground, fontSize: 12),
              ),
              const SizedBox(height: 12),
              MiniPlano(
                layout: plano!.layout,
                estadosVivos: {
                  for (final equipo in equipos)
                    if (equipo.estadoTecnico != null)
                      equipo.equipoId: (
                        tecnico: equipo.estadoTecnico!,
                        operativo: equipo.estadoOperativo ?? 'ACTIVO',
                      ),
                },
                equiposResaltados: ubicados
                    .map((equipo) => equipo.equipoId)
                    .toList(),
                seleccion: seleccionado == null ? const [] : [seleccionado!],
                modo: MiniPlanoModo.ver,
                tipoMarca: esFalla ? 'FALLA' : 'SOLICITUD',
                marcaEstatica: true,
                tamano: MiniPlanoTamano.medio,
                onEquipoTap: onSeleccionar,
              ),
              if (sinUbicar > 0) ...[
                const SizedBox(height: 8),
                Text(
                  sinUbicar == 1
                      ? '1 equipo del ticket no está ubicado en el plano.'
                      : '$sinUbicar equipos del ticket no están ubicados en el plano.',
                  style: TextStyle(
                    color: palette.mutedForeground,
                    fontSize: 11,
                  ),
                ),
              ],
            ],
          ],
        ),
      ),
    );
  }


}
