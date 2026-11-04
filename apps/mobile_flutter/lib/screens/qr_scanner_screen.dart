import 'package:flutter/foundation.dart' show kDebugMode;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../theme/app_theme.dart';
import '../tickets/escaneo_equipo.dart';
import 'equipment_detail_by_qr_screen.dart';

class QRScannerScreen extends StatefulWidget {
  final bool returnCodeOnly; // Si es true, solo devuelve el código sin navegar

  /// Qué equipo se está confirmando, cuando se abre desde el detalle de un
  /// ticket: sale en el encabezado para que el técnico sepa qué etiqueta
  /// tiene que escanear.
  final String? equipoEsperado;

  /// La posición de ese equipo en el plano ("Fila 2, puesto 3"), si se sabe.
  final String? posicionEsperada;

  /// El código de ese equipo. Solo se usa en builds de depuración, para el
  /// botón que lo rellena sin etiqueta impresa (en un emulador no hay cámara
  /// ni QR que escanear). En release el botón no existe.
  final String? codigoEsperado;

  const QRScannerScreen({
    Key? key,
    this.returnCodeOnly = false,
    this.equipoEsperado,
    this.posicionEsperada,
    this.codigoEsperado,
  }) : super(key: key);

  @override
  State<QRScannerScreen> createState() => _QRScannerScreenState();
}

class _QRScannerScreenState extends State<QRScannerScreen> {
  MobileScannerController cameraController = MobileScannerController();
  final TextEditingController _codigoController = TextEditingController();
  bool _isProcessing = false;

  /// La cámara no arrancó (emulador sin cámara, permiso denegado, el plugin
  /// no disponible). Antes la pantalla quedaba en negro y no había forma de
  /// marcar un equipo; ahora el ingreso manual pasa al frente.
  MobileScannerErrorCode? _errorCamara;

  /// Lo que falta para poder usar el código escrito a mano.
  String? _errorCodigo;

  bool get _soloManual => _errorCamara != null;

  String get _motivoSinCamara {
    switch (_errorCamara) {
      case MobileScannerErrorCode.permissionDenied:
        return 'La app no tiene permiso para usar la cámara.';
      case MobileScannerErrorCode.unsupported:
        return 'Este dispositivo no puede escanear códigos QR.';
      default:
        return 'No se pudo usar la cámara en este dispositivo.';
    }
  }

  @override
  void dispose() {
    cameraController.dispose();
    _codigoController.dispose();
    super.dispose();
  }

  void _handleQRDetected(BarcodeCapture capture) async {
    if (_isProcessing) return;

    final List<Barcode> barcodes = capture.barcodes;
    if (barcodes.isEmpty) return;

    final String? code = barcodes.first.rawValue;
    if (code == null || !codigoEquipoUtilizable(code)) return;

    await _usarCodigo(code);
  }

  /// Único camino de salida de la pantalla, venga el código de la cámara o
  /// escrito a mano: así `returnCodeOnly` (reparar un equipo del ticket) y el
  /// flujo normal se comportan igual con los dos.
  Future<void> _usarCodigo(String crudo) async {
    final palette = context.palette;
    final codigo = normalizarCodigoEquipo(crudo);
    if (codigo.isEmpty) {
      setState(() {
        _isProcessing = false;
        _errorCodigo = 'Escribe el código que está en la etiqueta del equipo.';
      });
      return;
    }

    setState(() {
      _isProcessing = true;
      _errorCodigo = null;
    });

    if (widget.returnCodeOnly) {
      if (mounted) Navigator.of(context).pop(codigo);
      return;
    }

    // Código válido - mostrar diálogo de confirmación
    if (!mounted) return;
    final shouldNavigate = await showDialog<bool>(
      context: context,
      barrierColor: Colors.black.withOpacity(0.6),
      builder: (context) => AlertDialog(
        backgroundColor: palette.card,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(color: palette.border, width: 1),
        ),
        title: Row(
          children: [
            Icon(Icons.check_circle, color: palette.primary),
            SizedBox(width: 8),
            Expanded(
              child: Text(
                'Código leído',
                style: TextStyle(color: palette.foreground),
              ),
            ),
          ],
        ),
        content: Text(
          'Código: $codigo\n\n¿Deseas ver los detalles del equipo?',
          style: TextStyle(color: palette.mutedForeground),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(
              'Cancelar',
              style: TextStyle(color: palette.mutedForeground),
            ),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(context).pop(true),
            style: ElevatedButton.styleFrom(
              backgroundColor: palette.primary,
              foregroundColor: palette.primaryForeground,
            ),
            child: Text('Ver Detalle'),
          ),
        ],
      ),
    );

    if (!mounted) return;
    if (shouldNavigate == true) {
      Navigator.of(context).pushReplacement(
        MaterialPageRoute(
          builder: (_) => EquipmentDetailScreenByQR(qrCode: codigo),
        ),
      );
    } else {
      setState(() => _isProcessing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Scaffold(
      backgroundColor: palette.background,
      appBar: _soloManual
          ? AppBar(
              backgroundColor: palette.background,
              surfaceTintColor: Colors.transparent,
              title: Text(
                'Escribir el código',
                style: TextStyle(
                  color: palette.foreground,
                  fontWeight: FontWeight.bold,
                  fontSize: 18,
                ),
              ),
              leading: IconButton(
                icon: Icon(Icons.arrow_back, color: palette.foreground),
                onPressed: () => Navigator.of(context).pop(),
              ),
            )
          : null,
      body: _soloManual ? _buildSoloManual(palette) : _buildConCamara(palette),
    );
  }

  /// Sin cámara: la pantalla es el formulario, con el aviso de por qué.
  Widget _buildSoloManual(AppColorPalette palette) {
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
                      '$_motivoSinCamara '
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
            _buildFormularioManual(palette),
          ],
        ),
      ),
    );
  }

  Widget _buildConCamara(AppColorPalette palette) {
    return Stack(
      children: [
        // Cámara
        MobileScanner(
          controller: cameraController,
          onDetect: _handleQRDetected,
          errorBuilder: (context, error) {
            // La cámara no arrancó: se pasa al ingreso manual. El setState no
            // puede ocurrir durante este build.
            WidgetsBinding.instance.addPostFrameCallback((_) {
              if (mounted && _errorCamara == null) {
                setState(() => _errorCamara = error.errorCode);
              }
            });
            return ColoredBox(color: palette.background);
          },
        ),

        // Overlay con guía visual
        Stack(
          children: [
            // Marco de escaneo centrado
            Center(
              child: SizedBox(
                width: 250,
                height: 250,
                child: Stack(
                  children: [
                    // Top-left corner
                    Positioned(
                      top: 0,
                      left: 0,
                      child: Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(
                          border: Border(
                            top: BorderSide(color: Colors.white, width: 4),
                            left: BorderSide(color: Colors.white, width: 4),
                          ),
                        ),
                      ),
                    ),
                    // Top-right corner
                    Positioned(
                      top: 0,
                      right: 0,
                      child: Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(
                          border: Border(
                            top: BorderSide(color: Colors.white, width: 4),
                            right: BorderSide(color: Colors.white, width: 4),
                          ),
                        ),
                      ),
                    ),
                    // Bottom-left corner
                    Positioned(
                      bottom: 0,
                      left: 0,
                      child: Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(
                          border: Border(
                            bottom: BorderSide(color: Colors.white, width: 4),
                            left: BorderSide(color: Colors.white, width: 4),
                          ),
                        ),
                      ),
                    ),
                    // Bottom-right corner
                    Positioned(
                      bottom: 0,
                      right: 0,
                      child: Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(
                          border: Border(
                            bottom: BorderSide(color: Colors.white, width: 4),
                            right: BorderSide(color: Colors.white, width: 4),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),

            // Overlays
            SafeArea(
              child: Column(
                children: [
                  // Top text - sin gradiente
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 20,
                      vertical: 12,
                    ),
                    child: Column(
                      children: [
                        Text(
                          'Escanear Código QR',
                          style: TextStyle(
                            color: Colors.white,
                            fontSize: 20,
                            fontWeight: FontWeight.bold,
                            shadows: [
                              Shadow(
                                color: Colors.black.withOpacity(0.8),
                                blurRadius: 8,
                              ),
                            ],
                          ),
                        ),
                        SizedBox(height: 4),
                        Text(
                          _textoAyuda(),
                          style: TextStyle(
                            color: Colors.white.withOpacity(0.9),
                            fontSize: 12,
                            shadows: [
                              Shadow(
                                color: Colors.black.withOpacity(0.8),
                                blurRadius: 8,
                              ),
                            ],
                          ),
                          textAlign: TextAlign.center,
                        ),
                      ],
                    ),
                  ),

                  const Spacer(),

                  // Bottom overlay - más compacto
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 24,
                      vertical: 20,
                    ),
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: [
                          Colors.black.withOpacity(0.0),
                          Colors.black.withOpacity(0.7),
                        ],
                      ),
                    ),
                    child: Column(
                      children: [
                        if (_isProcessing)
                          Padding(
                            padding: EdgeInsets.only(bottom: 16),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                SizedBox(
                                  width: 20,
                                  height: 20,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    valueColor: AlwaysStoppedAnimation<Color>(
                                      Colors.white,
                                    ),
                                  ),
                                ),
                                SizedBox(width: 12),
                                Text(
                                  'Procesando...',
                                  style: TextStyle(
                                    color: Colors.white,
                                    fontSize: 14,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        // El formulario va en una hoja, no incrustado sobre
                        // la cámara: ahí el teclado lo tapaba y, en una
                        // pantalla chica, la columna de la cámara lo cortaba.
                        Padding(
                          padding: const EdgeInsets.only(bottom: 12),
                          child: TextButton.icon(
                            onPressed: _abrirHojaManual,
                            icon: Icon(
                              Icons.keyboard_alt_outlined,
                              color: Colors.white,
                              size: 18,
                            ),
                            label: Text(
                              'Escribir el código',
                              style: TextStyle(color: Colors.white),
                            ),
                          ),
                        ),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                          children: [
                            // Flash toggle
                            IconButton(
                              onPressed: () {
                                cameraController.toggleTorch();
                              },
                              icon: Icon(
                                Icons.flash_on,
                                color: Colors.white,
                                size: 32,
                              ),
                            ),
                            // Cancel button
                            // A Material 3 button as a bare Row child (no
                            // Expanded/Flexible) can throw "BoxConstraints
                            // forces an infinite width" — same root cause
                            // fixed in message_helper.dart's dialogs.
                            Flexible(
                              child: ElevatedButton.icon(
                                onPressed: () => Navigator.of(context).pop(),
                                icon: Icon(Icons.close),
                                label: Text('Cancelar'),
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: Colors.white,
                                  foregroundColor: Colors.black,
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 24,
                                    vertical: 12,
                                  ),
                                ),
                              ),
                            ),
                            // Camera flip
                            IconButton(
                              onPressed: () {
                                cameraController.switchCamera();
                              },
                              icon: Icon(
                                Icons.flip_camera_android,
                                color: Colors.white,
                                size: 32,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ],
    );
  }

  /// El ingreso manual con la cámara funcionando: una hoja que sube con el
  /// teclado. Devuelve el código y la pantalla sigue su camino normal.
  Future<void> _abrirHojaManual() async {
    final palette = context.palette;
    setState(() => _errorCodigo = null);
    final codigo = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (hoja) => Padding(
        padding: EdgeInsets.only(
          bottom: MediaQuery.of(hoja).viewInsets.bottom,
        ),
        child: Container(
          decoration: BoxDecoration(
            color: palette.card,
            borderRadius: const BorderRadius.vertical(top: Radius.circular(20)),
            border: Border.all(color: palette.border),
          ),
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 24),
          child: StatefulBuilder(
            builder: (_, setHoja) => SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Center(
                    child: Container(
                      width: 40,
                      height: 4,
                      margin: const EdgeInsets.only(bottom: 16),
                      decoration: BoxDecoration(
                        color: palette.mutedForeground.withValues(alpha: 0.3),
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                  ),
                  _buildFormularioManual(
                    palette,
                    enHoja: true,
                    alConfirmar: (valor) {
                      if (!codigoEquipoUtilizable(valor)) {
                        setHoja(() => _errorCodigo =
                            'Escribe el código que está en la etiqueta del equipo.');
                        return;
                      }
                      Navigator.of(hoja).pop(normalizarCodigoEquipo(valor));
                    },
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
    if (codigo != null && mounted) await _usarCodigo(codigo);
  }

  String _textoAyuda() {
    final equipo = widget.equipoEsperado;
    if (equipo == null) return 'Apunta la cámara al código QR del equipo';
    final posicion = widget.posicionEsperada;
    return posicion != null && posicion.isNotEmpty
        ? 'Escanea el QR de $equipo ($posicion)'
        : 'Escanea el QR de $equipo';
  }

  /// El formulario del código escrito a mano. Se usa en dos sitios: la
  /// pantalla completa (sin cámara) y la hoja que sube sobre la cámara, que
  /// confirma con su propio callback para poder cerrarse.
  Widget _buildFormularioManual(
    AppColorPalette palette, {
    bool enHoja = false,
    void Function(String valor)? alConfirmar,
  }) {
    void confirmar(String valor) {
      if (alConfirmar != null) {
        alConfirmar(valor);
        return;
      }
      _usarCodigo(valor);
    }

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
          controller: _codigoController,
          autofocus: true,
          enabled: !_isProcessing,
          textCapitalization: TextCapitalization.characters,
          textInputAction: TextInputAction.done,
          onSubmitted: confirmar,
          inputFormatters: [LengthLimitingTextInputFormatter(64)],
          style: TextStyle(
            color: palette.foreground,
            fontFamily: 'monospace',
          ),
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
        if (_errorCodigo != null) ...[
          const SizedBox(height: 6),
          Text(
            _errorCodigo!,
            style: TextStyle(color: palette.destructive, fontSize: 12),
          ),
        ],
        const SizedBox(height: 10),
        Row(
          children: [
            Expanded(
              child: ElevatedButton.icon(
                onPressed: _isProcessing
                    ? null
                    : () => confirmar(_codigoController.text),
                icon: Icon(Icons.check, size: 18),
                label: Text('Usar este código'),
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
            if (enHoja) ...[
              const SizedBox(width: 8),
              // Flexible, no el botón pelado: un botón Material 3 como hijo
              // directo de un Row revienta con "BoxConstraints forces an
              // infinite width" (mismo caso que los diálogos de
              // message_helper.dart y el "Cancelar" del escáner).
              Flexible(
                child: TextButton(
                  onPressed: () => Navigator.of(context).pop(),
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
            onPressed: _isProcessing
                ? null
                : () {
                    _codigoController.text = codigoDemo;
                    confirmar(codigoDemo);
                  },
            icon: Icon(Icons.bug_report_outlined, size: 16, color: palette.chart4),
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
