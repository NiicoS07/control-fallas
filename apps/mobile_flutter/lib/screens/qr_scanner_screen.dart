import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../theme/app_theme.dart';
import 'equipment_detail_by_qr_screen.dart';

class QRScannerScreen extends StatefulWidget {
  final bool returnCodeOnly; // Si es true, solo devuelve el código sin navegar

  const QRScannerScreen({
    Key? key,
    this.returnCodeOnly = false,
  }) : super(key: key);

  @override
  State<QRScannerScreen> createState() => _QRScannerScreenState();
}

class _QRScannerScreenState extends State<QRScannerScreen> {
  MobileScannerController cameraController = MobileScannerController();
  bool _isProcessing = false;

  @override
  void dispose() {
    cameraController.dispose();
    super.dispose();
  }

  void _handleQRDetected(BarcodeCapture capture) async {
    final palette = context.palette;
    if (_isProcessing) return;

    final List<Barcode> barcodes = capture.barcodes;
    if (barcodes.isEmpty) return;

    final String? code = barcodes.first.rawValue;
    if (code == null || code.isEmpty) return;

    setState(() {
      _isProcessing = true;
    });

    // Limpiar el código (quitar espacios y saltos de línea)
    String qrCode = code.trim();

    if (qrCode.isEmpty) {
      // No es un código válido
      if (mounted) {
        showDialog(
          context: context,
          barrierColor: Colors.black.withOpacity(0.6),
          builder: (context) => AlertDialog(
            backgroundColor: palette.card,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(20),
              side: BorderSide(
                color: palette.border,
                width: 1,
              ),
            ),
            title: Text(
              'Código vacío',
              style: TextStyle(color: palette.foreground),
            ),
            content: Text(
              'El código QR está vacío',
              style: TextStyle(color: palette.mutedForeground),
            ),
            actions: [
              TextButton(
                onPressed: () {
                  Navigator.of(context).pop();
                  setState(() {
                    _isProcessing = false;
                  });
                },
                child: Text(
                  'Reintentar',
                  style: TextStyle(color: palette.primary),
                ),
              ),
            ],
          ),
        );
      }
      return;
    }

    // Si solo queremos devolver el código, lo hacemos directamente
    if (widget.returnCodeOnly) {
      if (mounted) {
        Navigator.of(context).pop(qrCode);
      }
      return;
    }

    // Código válido - mostrar diálogo de confirmación
    if (mounted) {
      final shouldNavigate = await showDialog<bool>(
        context: context,
        barrierColor: Colors.black.withOpacity(0.6),
        builder: (context) => AlertDialog(
          backgroundColor: palette.card,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(20),
            side: BorderSide(
              color: palette.border,
              width: 1,
            ),
          ),
          title: Row(
            children: [
              Icon(
                Icons.check_circle,
                color: palette.primary,
              ),
              SizedBox(width: 8),
              Text(
                'QR Escaneado',
                style: TextStyle(color: palette.foreground),
              ),
            ],
          ),
          content: Text(
            'Código: $qrCode\n\n¿Deseas ver los detalles del equipo?',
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
                foregroundColor: palette.background,
              ),
              child: Text('Ver Detalle'),
            ),
          ],
        ),
      );

      if (shouldNavigate == true && mounted) {
        Navigator.of(context).pushReplacement(
          MaterialPageRoute(
            builder: (_) => EquipmentDetailScreenByQR(qrCode: qrCode),
          ),
        );
      } else {
        setState(() {
          _isProcessing = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Scaffold(
      backgroundColor: palette.background,
      body: Stack(
        children: [
          // Cámara
          MobileScanner(
            controller: cameraController,
            onDetect: _handleQRDetected,
          ),

          // Overlay con guía visual
          SafeArea(
            child: Column(
              children: [
                // Top overlay
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(24),
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [
                        palette.background.withOpacity(0.9),
                        palette.background.withOpacity(0.0),
                      ],
                    ),
                  ),
                  child: Column(
                    children: [
                      Text(
                        'Escanear Código QR',
                        style: TextStyle(
                          color: palette.foreground,
                          fontSize: 24,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      SizedBox(height: 8),
                      Text(
                        'Apunta la cámara al código QR del equipo',
                        style: TextStyle(
                          color: palette.mutedForeground,
                          fontSize: 14,
                        ),
                        textAlign: TextAlign.center,
                      ),
                      SizedBox(height: 8),
                      Text(
                        _isProcessing ? 'PROCESANDO...' : 'BUSCANDO...',
                        style: TextStyle(
                          color: _isProcessing
                              ? palette.primary
                              : palette.mutedForeground,
                          fontSize: 12,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ],
                  ),
                ),

                // Spacer
                const Expanded(child: SizedBox()),

                // Scan area with corners
                SizedBox(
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
                              top: BorderSide(
                                color: palette.primary,
                                width: 4,
                              ),
                              left: BorderSide(
                                color: palette.primary,
                                width: 4,
                              ),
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
                              top: BorderSide(
                                color: palette.primary,
                                width: 4,
                              ),
                              right: BorderSide(
                                color: palette.primary,
                                width: 4,
                              ),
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
                              bottom: BorderSide(
                                color: palette.primary,
                                width: 4,
                              ),
                              left: BorderSide(
                                color: palette.primary,
                                width: 4,
                              ),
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
                              bottom: BorderSide(
                                color: palette.primary,
                                width: 4,
                              ),
                              right: BorderSide(
                                color: palette.primary,
                                width: 4,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),

                // Spacer
                const Expanded(child: SizedBox()),

                // Bottom overlay
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(24),
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [
                        palette.background.withOpacity(0.0),
                        palette.background.withOpacity(0.9),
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
                                    palette.primary,
                                  ),
                                ),
                              ),
                              SizedBox(width: 12),
                              Text(
                                'Procesando...',
                                style: TextStyle(
                                  color: palette.foreground,
                                  fontSize: 14,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ],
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
                              color: palette.primary,
                              size: 28,
                            ),
                          ),
                          // Cancel button
                          ElevatedButton.icon(
                            onPressed: () => Navigator.of(context).pop(),
                            icon: Icon(Icons.close),
                            label: Text('Cancelar'),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: palette.secondary,
                              foregroundColor: palette.foreground,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 24,
                                vertical: 12,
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
                              color: palette.primary,
                              size: 28,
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
    );
  }
}
