import 'package:flutter/foundation.dart' show kDebugMode;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:mobile_scanner/mobile_scanner.dart' show MobileScannerErrorCode;
import '../theme/app_theme.dart';
import '../tickets/escaneo_equipo.dart';

/// Por qué no se puede usar la cámara, en español y sin códigos crudos.
String motivoSinCamara(MobileScannerErrorCode? error) {
  switch (error) {
    case MobileScannerErrorCode.permissionDenied:
      return 'La app no tiene permiso para usar la cámara.';
    case MobileScannerErrorCode.unsupported:
      return 'Este dispositivo no puede escanear códigos QR.';
    default:
      return 'No se pudo usar la cámara en este dispositivo.';
  }
}

/// El formulario para escribir a mano el código del equipo.
///
/// Vive aparte del escáner porque se usa en dos sitios -- la pantalla
/// completa cuando no hay cámara, y la hoja que sube sobre la cámara -- y
/// porque así se puede probar sin levantar la cámara, que en un test (y en
/// un emulador) no existe.
///
/// El campo vacío lo resuelve el propio formulario: `onConfirmar` solo se
/// llama con un código utilizable y ya normalizado.
class FormularioCodigoManual extends StatefulWidget {
  /// Nombre del equipo que se está confirmando, si se sabe.
  final String? equipoEsperado;

  /// Código de ese equipo. Solo alimenta el atajo de depuración.
  final String? codigoEsperado;

  /// Bloquea el formulario mientras la pantalla trabaja.
  final bool ocupado;

  final bool autofocus;

  /// Botón "Cerrar" al lado de confirmar (la hoja sobre la cámara).
  final VoidCallback? onCerrar;

  final void Function(String codigo) onConfirmar;

  const FormularioCodigoManual({
    super.key,
    required this.onConfirmar,
    this.equipoEsperado,
    this.codigoEsperado,
    this.ocupado = false,
    this.autofocus = true,
    this.onCerrar,
  });

  @override
  State<FormularioCodigoManual> createState() => _FormularioCodigoManualState();
}

class _FormularioCodigoManualState extends State<FormularioCodigoManual> {
  final TextEditingController _controller = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _confirmar(String valor) {
    if (!codigoEquipoUtilizable(valor)) {
      setState(() => _error = 'Escribe el código que está en la etiqueta del equipo.');
      return;
    }
    setState(() => _error = null);
    widget.onConfirmar(normalizarCodigoEquipo(valor));
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    // Solo en depuración: rellenar el código del propio equipo, para probar
    // en un emulador sin etiquetas impresas. En release no existe.
    final codigoDemo = widget.codigoEsperado;
    final muestraAtajo = kDebugMode && codigoDemo != null && codigoDemo.isNotEmpty;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          widget.equipoEsperado != null
              ? 'Código del equipo (${widget.equipoEsperado})'
              : 'Código del equipo',
          style: TextStyle(
            color: palette.foreground,
            fontSize: 13,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 8),
        TextField(
          controller: _controller,
          autofocus: widget.autofocus,
          enabled: !widget.ocupado,
          textCapitalization: TextCapitalization.characters,
          textInputAction: TextInputAction.done,
          onSubmitted: _confirmar,
          inputFormatters: [LengthLimitingTextInputFormatter(64)],
          style: TextStyle(color: palette.foreground, fontFamily: 'monospace'),
          decoration: InputDecoration(
            hintText: 'EQP-XXXX-XXXX',
            hintStyle: TextStyle(color: palette.mutedForeground, fontSize: 13),
            filled: true,
            fillColor: palette.secondary,
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(10),
              borderSide: BorderSide(color: palette.border),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(10),
              borderSide: BorderSide(color: palette.border),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(10),
              borderSide: BorderSide(color: palette.primary, width: 2),
            ),
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 12,
              vertical: 12,
            ),
          ),
        ),
        if (_error != null) ...[
          const SizedBox(height: 6),
          Text(
            _error!,
            style: TextStyle(color: palette.destructive, fontSize: 12),
          ),
        ],
        const SizedBox(height: 10),
        Row(
          children: [
            Expanded(
              child: ElevatedButton.icon(
                onPressed:
                    widget.ocupado ? null : () => _confirmar(_controller.text),
                icon: const Icon(Icons.check, size: 18),
                label: const Text('Usar este código'),
                style: ElevatedButton.styleFrom(
                  backgroundColor: palette.primary,
                  foregroundColor: palette.primaryForeground,
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(10),
                  ),
                ),
              ),
            ),
            if (widget.onCerrar != null) ...[
              const SizedBox(width: 8),
              // Flexible, no el botón pelado: un botón Material 3 como hijo
              // directo de un Row revienta con "BoxConstraints forces an
              // infinite width" (mismo caso que los diálogos de
              // message_helper.dart y el "Cancelar" del escáner).
              Flexible(
                child: TextButton(
                  onPressed: widget.onCerrar,
                  child: Text(
                    'Cerrar',
                    style: TextStyle(color: palette.mutedForeground),
                  ),
                ),
              ),
            ],
          ],
        ),
        if (muestraAtajo) ...[
          const SizedBox(height: 4),
          TextButton.icon(
            onPressed: widget.ocupado
                ? null
                : () {
                    _controller.text = codigoDemo;
                    _confirmar(codigoDemo);
                  },
            icon: Icon(
              Icons.bug_report_outlined,
              size: 16,
              color: palette.chart4,
            ),
            label: Text(
              'Usar el código del equipo',
              style: TextStyle(color: palette.chart4, fontSize: 12),
            ),
            style: TextButton.styleFrom(
              padding: const EdgeInsets.symmetric(horizontal: 4),
              minimumSize: const Size(0, 32),
            ),
          ),
          Text(
            'Solo en builds de depuración, para probar sin la etiqueta impresa.',
            style: TextStyle(color: palette.mutedForeground, fontSize: 10),
          ),
        ],
      ],
    );
  }
}

/// Lo que se ve cuando la cámara no está disponible: el aviso de por qué y
/// el formulario. Sin esto la pantalla del escáner quedaba en negro y no
/// había forma de marcar un equipo desde un emulador.
class PantallaCodigoManual extends StatelessWidget {
  final MobileScannerErrorCode? errorCamara;
  final String? equipoEsperado;
  final String? codigoEsperado;
  final bool ocupado;
  final void Function(String codigo) onConfirmar;

  const PantallaCodigoManual({
    super.key,
    required this.onConfirmar,
    this.errorCamara,
    this.equipoEsperado,
    this.codigoEsperado,
    this.ocupado = false,
  });

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: palette.secondary,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: palette.border),
              ),
              child: Row(
                children: [
                  Icon(
                    Icons.no_photography_outlined,
                    color: palette.mutedForeground,
                    size: 20,
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      '${motivoSinCamara(errorCamara)} '
                      'Escribe el código que está en la etiqueta del equipo.',
                      style: TextStyle(
                        color: palette.mutedForeground,
                        fontSize: 13,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),
            FormularioCodigoManual(
              equipoEsperado: equipoEsperado,
              codigoEsperado: codigoEsperado,
              ocupado: ocupado,
              onConfirmar: onConfirmar,
            ),
          ],
        ),
      ),
    );
  }
}
