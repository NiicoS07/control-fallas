import 'package:flutter/material.dart';
import '../providers/tickets_provider.dart';
import 'async_action_button.dart';
import 'package:provider/provider.dart';
import '../models/ticket_model.dart';
import '../tickets/estados.dart';
import '../providers/auth_provider.dart';
import '../services/api_service.dart';
import '../theme/app_theme.dart';
import '../tickets/solicitud_ejecucion.dart' as reglas;

/// Botón de cierre de una SOLICITUD, con las reglas del servidor
/// (`assertSolicitudCerrable` / `close/route.ts`): bloqueado mientras queden
/// equipos pendientes o con falla; con omitidos pide un comentario; y si es
/// de laboratorio y no trae categoría todavía, la pide para anotar el
/// registro de mantención al cerrar (una solicitud de aula no la pide: esa
/// es la excepción conocida y documentada en el ticket del servidor).
///
/// Espejo de `apps/web/src/components/tickets/SolicitudCerrar.tsx`.
class SolicitudCerrar extends StatefulWidget {
  final Ticket ticket;
  final ApiService? apiService;
  final VoidCallback onCambiado;

  const SolicitudCerrar({
    super.key,
    required this.ticket,
    required this.onCambiado,
    this.apiService,
  });

  @override
  State<SolicitudCerrar> createState() => _SolicitudCerrarState();
}

class _SolicitudCerrarState extends State<SolicitudCerrar> {
  late final ApiService _apiService = widget.apiService ?? ApiService();
  bool _abierto = false;
  final TextEditingController _comentarioController = TextEditingController();
  int? _categoriaId;
  List<CategoriaMantencion> _categorias = [];
  bool _cargandoCategorias = false;
  bool _guardando = false;
  String? _error;

  @override
  void dispose() {
    _comentarioController.dispose();
    super.dispose();
  }

  Future<void> _cargarCategorias() async {
    if (_cargandoCategorias || _categorias.isNotEmpty) return;
    setState(() => _cargandoCategorias = true);
    try {
      final categorias = await _apiService.getCategoriasMantencion();
      if (!mounted) return;
      setState(() => _categorias = categorias);
    } catch (_) {
      // El selector queda vacío; el usuario puede reintentar abriendo de nuevo.
    } finally {
      if (mounted) setState(() => _cargandoCategorias = false);
    }
  }

  Future<void> _confirmar(
    List<reglas.ItemResultado> bloqueados,
    bool necesitaComentario,
    bool necesitaCategoria,
  ) async {
    final provider = context.read<TicketsProvider>();
    final session = provider.cacheSession;
    if (_guardando || bloqueados.isNotEmpty) return;
    final comentario = _comentarioController.text.trim();
    if (necesitaComentario && comentario.isEmpty) {
      setState(
        () => _error =
            'Para cerrar con equipos omitidos hay que dejar un comentario de cierre',
      );
      return;
    }
    if (necesitaCategoria && _categoriaId == null) {
      setState(
        () => _error =
            'Indica la categoría de mantención con la que se anota el cierre',
      );
      return;
    }
    setState(() {
      _guardando = true;
      _error = null;
    });
    try {
      final response = await _apiService.closeTicket(
        widget.ticket.id,
        comentario: comentario.isEmpty ? null : comentario,
        categoriaId: _categoriaId,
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
        _comentarioController.clear();
        _categoriaId = null;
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

    final puedeCerrar = reglas.puedeCerrarSolicitud(
      userId: usuario?.id,
      userRol: usuario?.rol,
      asignadoAId: ticket.asignado?.id,
    );
    if (ticket.solicitudConvertida ||
        !puedeCerrar ||
        esTicketCerrado(ticket.estado)) {
      return const SizedBox.shrink();
    }

    final items = ticket.itemsEquipo
        .map(
          (item) => reglas.ItemResultado(
            id: item.id,
            equipoId: item.equipoId,
            resultado: item.resultado,
          ),
        )
        .toList();
    final evaluacion = reglas.evaluarCierreSolicitud(items);
    final bloqueados = evaluacion.bloqueados;
    final omitidos = evaluacion.omitidos;
    final necesitaComentario = reglas.requiereComentarioAlCerrar(items);
    final necesitaCategoria = reglas.necesitaCategoriaAlCerrar(
      laboratorioId: ticket.laboratorioId,
      categoriaMantencionId: ticket.categoriaMantencionId,
    );

    return Card(
      color: palette.card,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: palette.border, width: 1),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: _abierto
            ? _buildFormulario(
                palette,
                bloqueados,
                necesitaComentario,
                necesitaCategoria,
              )
            : _buildBoton(palette, bloqueados, omitidos),
      ),
    );
  }

  Widget _buildBoton(
    AppColorPalette palette,
    List<reglas.ItemResultado> bloqueados,
    List<reglas.ItemResultado> omitidos,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ElevatedButton.icon(
          onPressed: bloqueados.isEmpty
              ? () {
                  setState(() => _abierto = true);
                  _cargarCategorias();
                }
              : null,
          icon: const Icon(Icons.check_circle),
          label: const Text('Cerrar solicitud'),
          style: ElevatedButton.styleFrom(
            backgroundColor: palette.primary,
            foregroundColor: palette.primaryForeground,
            disabledBackgroundColor: palette.primary.withValues(alpha: 0.4),
            padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 16),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(10),
            ),
          ),
        ),
        if (bloqueados.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              'Quedan ${bloqueados.length} equipo${bloqueados.length != 1 ? 's' : ''} pendiente${bloqueados.length != 1 ? 's' : ''} o con falla: marca el resultado de todos antes de cerrar.',
              style: TextStyle(color: palette.mutedForeground, fontSize: 12),
            ),
          )
        else if (omitidos.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              '${omitidos.length} equipo${omitidos.length != 1 ? 's' : ''} omitido${omitidos.length != 1 ? 's' : ''}: el cierre va a quedar marcado "con excepciones".',
              style: TextStyle(color: palette.mutedForeground, fontSize: 12),
            ),
          ),
      ],
    );
  }

  Widget _buildFormulario(
    AppColorPalette palette,
    List<reglas.ItemResultado> bloqueados,
    bool necesitaComentario,
    bool necesitaCategoria,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Cerrar solicitud',
          style: TextStyle(
            color: palette.foreground,
            fontSize: 16,
            fontWeight: FontWeight.bold,
          ),
        ),
        const SizedBox(height: 12),
        if (necesitaCategoria) ...[
          Text(
            'Categoría de mantención',
            style: TextStyle(
              color: palette.foreground,
              fontSize: 13,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 6),
          DropdownButtonFormField<int>(
            initialValue: _categoriaId,
            isExpanded: true,
            decoration: InputDecoration(
              filled: true,
              fillColor: palette.secondary,
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(8),
                borderSide: BorderSide(color: palette.border),
              ),
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 10,
                vertical: 8,
              ),
              hintText: _cargandoCategorias
                  ? 'Cargando…'
                  : 'Selecciona una categoría',
            ),
            items: _categorias
                .map(
                  (c) => DropdownMenuItem(value: c.id, child: Text(c.nombre)),
                )
                .toList(),
            onChanged: _guardando
                ? null
                : (value) => setState(() => _categoriaId = value),
          ),
          const SizedBox(height: 12),
        ],
        Text(
          'Comentario de cierre ${necesitaComentario ? "(obligatorio)" : "(opcional)"}',
          style: TextStyle(
            color: palette.foreground,
            fontSize: 13,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 6),
        TextField(
          controller: _comentarioController,
          maxLines: 3,
          enabled: !_guardando,
          style: TextStyle(color: palette.foreground),
          decoration: InputDecoration(
            filled: true,
            fillColor: palette.secondary,
            hintText: necesitaComentario
                ? 'Explica por qué quedaron equipos omitidos'
                : null,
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
              onPressed: _guardando
                  ? null
                  : () => _confirmar(
                      bloqueados,
                      necesitaComentario,
                      necesitaCategoria,
                    ),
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
              label: const Text('Confirmar cierre'),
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
