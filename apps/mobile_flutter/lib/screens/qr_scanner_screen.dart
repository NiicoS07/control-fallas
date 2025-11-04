import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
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

    print('🔍 QR detectado: "$code"');
    print('🔍 QR limpio: "$qrCode"');

    if (qrCode.isEmpty) {
      // No es un código válido
      if (mounted) {
        showDialog(
          context: context,
          builder: (context) => AlertDialog(
            backgroundColor: const Color(0xFF1e293b),
            title: const Text(
              'Código vacío',
              style: TextStyle(color: Color(0xFFf8fafc)),
            ),
            content: const Text(
              'El código QR está vacío',
              style: TextStyle(color: Color(0xFF94a3b8)),
            ),
            actions: [
              TextButton(
                onPressed: () {
                  Navigator.of(context).pop();
                  setState(() {
                    _isProcessing = false;
                  });
                },
                child: const Text(
                  'Reintentar',
                  style: TextStyle(color: Color(0xFFf97316)),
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
        builder: (context) => AlertDialog(
          backgroundColor: const Color(0xFF1e293b),
          title: Row(
            children: [
              const Icon(
                Icons.check_circle,
                color: Color(0xFFf97316),
              ),
              const SizedBox(width: 8),
              const Text(
                'QR Escaneado',
                style: TextStyle(color: Color(0xFFf8fafc)),
              ),
            ],
          ),
          content: Text(
            'Código: $qrCode\n\n¿Deseas ver los detalles del equipo?',
            style: const TextStyle(color: Color(0xFF94a3b8)),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(context).pop(false),
              child: const Text(
                'Cancelar',
                style: TextStyle(color: Color(0xFF94a3b8)),
              ),
            ),
            ElevatedButton(
              onPressed: () => Navigator.of(context).pop(true),
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFFf97316),
                foregroundColor: const Color(0xFF0f172a),
              ),
              child: const Text('Ver Detalle'),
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
    return Scaffold(
      backgroundColor: const Color(0xFF0f172a),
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
                        const Color(0xFF0f172a).withOpacity(0.9),
                        const Color(0xFF0f172a).withOpacity(0.0),
                      ],
                    ),
                  ),
                  child: Column(
                    children: [
                      const Text(
                        'Escanear Código QR',
                        style: TextStyle(
                          color: Color(0xFFf8fafc),
                          fontSize: 24,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: 8),
                      const Text(
                        'Apunta la cámara al código QR del equipo',
                        style: TextStyle(
                          color: Color(0xFF94a3b8),
                          fontSize: 14,
                        ),
                        textAlign: TextAlign.center,
                      ),
                      const SizedBox(height: 8),
                      Text(
                        _isProcessing ? 'PROCESANDO...' : 'BUSCANDO...',
                        style: TextStyle(
                          color: _isProcessing
                              ? const Color(0xFFf97316)
                              : const Color(0xFF94a3b8),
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
                          decoration: const BoxDecoration(
                            border: Border(
                              top: BorderSide(
                                color: Color(0xFFf97316),
                                width: 4,
                              ),
                              left: BorderSide(
                                color: Color(0xFFf97316),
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
                          decoration: const BoxDecoration(
                            border: Border(
                              top: BorderSide(
                                color: Color(0xFFf97316),
                                width: 4,
                              ),
                              right: BorderSide(
                                color: Color(0xFFf97316),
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
                          decoration: const BoxDecoration(
                            border: Border(
                              bottom: BorderSide(
                                color: Color(0xFFf97316),
                                width: 4,
                              ),
                              left: BorderSide(
                                color: Color(0xFFf97316),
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
                          decoration: const BoxDecoration(
                            border: Border(
                              bottom: BorderSide(
                                color: Color(0xFFf97316),
                                width: 4,
                              ),
                              right: BorderSide(
                                color: Color(0xFFf97316),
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
                        const Color(0xFF0f172a).withOpacity(0.0),
                        const Color(0xFF0f172a).withOpacity(0.9),
                      ],
                    ),
                  ),
                  child: Column(
                    children: [
                      if (_isProcessing)
                        const Padding(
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
                                    Color(0xFFf97316),
                                  ),
                                ),
                              ),
                              SizedBox(width: 12),
                              Text(
                                'Procesando...',
                                style: TextStyle(
                                  color: Color(0xFFf8fafc),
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
                            icon: const Icon(
                              Icons.flash_on,
                              color: Color(0xFFf97316),
                              size: 28,
                            ),
                          ),
                          // Cancel button
                          ElevatedButton.icon(
                            onPressed: () => Navigator.of(context).pop(),
                            icon: const Icon(Icons.close),
                            label: const Text('Cancelar'),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFF1f2937),
                              foregroundColor: const Color(0xFFf8fafc),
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
                            icon: const Icon(
                              Icons.flip_camera_android,
                              color: Color(0xFFf97316),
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
