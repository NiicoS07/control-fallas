import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../theme/app_theme.dart';
import 'error_mapper.dart';

/// Helper para mostrar mensajes consistentes en toda la app
class MessageHelper {
  /// Muestra un SnackBar de éxito (verde con ✓)
  static void showSuccess(
    BuildContext context,
    String message, {
    Duration duration = const Duration(seconds: 3),
  }) {
    final palette = context.palette;

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(6),
              decoration: BoxDecoration(
                color: Colors.white.withOpacity(0.2),
                shape: BoxShape.circle,
              ),
              child: const Icon(
                Icons.check,
                color: Colors.white,
                size: 18,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                message,
                style: GoogleFonts.inter(
                  color: Colors.white,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ),
          ],
        ),
        backgroundColor: palette.chart2,
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
        ),
        margin: const EdgeInsets.all(16),
        duration: duration,
        elevation: 4,
      ),
    );
  }

  /// Muestra un SnackBar de información (azul con ℹ)
  static void showInfo(
    BuildContext context,
    String message, {
    Duration duration = const Duration(seconds: 3),
  }) {
    final palette = context.palette;

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(6),
              decoration: BoxDecoration(
                color: Colors.white.withOpacity(0.2),
                shape: BoxShape.circle,
              ),
              child: const Icon(
                Icons.info_outline,
                color: Colors.white,
                size: 18,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                message,
                style: GoogleFonts.inter(
                  color: Colors.white,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ),
          ],
        ),
        backgroundColor: palette.chart1,
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
        ),
        margin: const EdgeInsets.all(16),
        duration: duration,
        elevation: 4,
      ),
    );
  }

  /// Muestra un SnackBar de advertencia (naranja con ⚠)
  static void showWarning(
    BuildContext context,
    String message, {
    Duration duration = const Duration(seconds: 4),
  }) {
    final palette = context.palette;

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(6),
              decoration: BoxDecoration(
                color: Colors.white.withOpacity(0.2),
                shape: BoxShape.circle,
              ),
              child: const Icon(
                Icons.warning_amber_rounded,
                color: Colors.white,
                size: 18,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                message,
                style: GoogleFonts.inter(
                  color: Colors.white,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ),
          ],
        ),
        backgroundColor: palette.chart4,
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
        ),
        margin: const EdgeInsets.all(16),
        duration: duration,
        elevation: 4,
      ),
    );
  }

  /// Muestra un Dialog de error crítico (rojo con ✗)
  static Future<void> showError(
    BuildContext context,
    String title,
    String message, {
    VoidCallback? onRetry,
    bool showTechnicalDetails = false,
    String? technicalDetails,
  }) async {
    final palette = context.palette;

    return showDialog(
      context: context,
      barrierDismissible: false,
      barrierColor: Colors.black.withOpacity(0.6),
      builder: (context) => Dialog(
        backgroundColor: palette.card,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(
            color: palette.border,
            width: 1,
          ),
        ),
        elevation: 8,
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              // Icono de error
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: palette.destructive.withOpacity(0.1),
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  Icons.error_outline,
                  color: palette.destructive,
                  size: 48,
                ),
              ),
              const SizedBox(height: 20),

              // Título
              Text(
                title,
                style: GoogleFonts.inter(
                  fontSize: 20,
                  fontWeight: FontWeight.bold,
                  color: palette.foreground,
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 12),

              // Mensaje
              Text(
                message,
                style: GoogleFonts.inter(
                  fontSize: 14,
                  color: palette.mutedForeground,
                  height: 1.5,
                ),
                textAlign: TextAlign.center,
              ),

              // Detalles técnicos (solo si se solicita)
              if (showTechnicalDetails && technicalDetails != null) ...[
                const SizedBox(height: 16),
                ExpansionTile(
                  title: Text(
                    'Detalles técnicos',
                    style: GoogleFonts.inter(
                      fontSize: 12,
                      color: palette.mutedForeground,
                    ),
                  ),
                  children: [
                    Padding(
                      padding: const EdgeInsets.all(8),
                      child: Text(
                        technicalDetails,
                        style: GoogleFonts.robotoMono(
                          fontSize: 10,
                          color: palette.mutedForeground,
                        ),
                      ),
                    ),
                  ],
                ),
              ],

              const SizedBox(height: 24),

              // Botones
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  if (onRetry != null) ...[
                    Flexible(
                      child: TextButton(
                        onPressed: () {
                          Navigator.of(context).pop();
                        },
                        child: Text(
                          'Cancelar',
                          style: TextStyle(color: palette.mutedForeground),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    // FilledButton (Material 3) can throw "BoxConstraints
                    // forces an infinite width" when it's a bare Row child
                    // with no Expanded/Flexible sibling to bound it — wrap it
                    // even though this branch has a sibling, for consistency
                    // with the single-button branch below where it's load-bearing.
                    Flexible(
                      child: FilledButton.icon(
                        onPressed: () {
                          Navigator.of(context).pop();
                          onRetry();
                        },
                        icon: const Icon(Icons.refresh, size: 18),
                        label: const Text('Reintentar'),
                        style: FilledButton.styleFrom(
                          backgroundColor: palette.primary,
                          foregroundColor: palette.primaryForeground,
                        ),
                      ),
                    ),
                  ] else
                    Flexible(
                      child: FilledButton(
                        onPressed: () {
                          Navigator.of(context).pop();
                        },
                        style: FilledButton.styleFrom(
                          backgroundColor: palette.primary,
                          foregroundColor: palette.primaryForeground,
                        ),
                        child: const Text('Aceptar'),
                      ),
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  /// Muestra un Dialog de error usando ErrorMapper automáticamente
  static Future<void> showErrorFromException(
    BuildContext context,
    dynamic error, {
    VoidCallback? onRetry,
    bool showTechnicalDetails = false,
  }) async {
    final title = ErrorMapper.getErrorTitle(error);
    final message = ErrorMapper.getUserFriendlyMessage(error);
    final technicalDetails = showTechnicalDetails
        ? ErrorMapper.getTechnicalDetails(error)
        : null;

    return showError(
      context,
      title,
      message,
      onRetry: onRetry,
      showTechnicalDetails: showTechnicalDetails,
      technicalDetails: technicalDetails,
    );
  }

  /// Muestra un Dialog de confirmación
  static Future<bool> showConfirmation(
    BuildContext context,
    String title,
    String message, {
    String confirmText = 'Confirmar',
    String cancelText = 'Cancelar',
    bool isDangerous = false,
  }) async {
    final palette = context.palette;

    final result = await showDialog<bool>(
      context: context,
      barrierColor: Colors.black.withOpacity(0.6),
      builder: (context) => Dialog(
        backgroundColor: palette.card,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(
            color: palette.border,
            width: 1,
          ),
        ),
        elevation: 8,
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              // Icono
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: (isDangerous ? palette.destructive : palette.primary)
                      .withOpacity(0.1),
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  isDangerous ? Icons.warning_amber_rounded : Icons.help_outline,
                  color: isDangerous ? palette.destructive : palette.primary,
                  size: 48,
                ),
              ),
              const SizedBox(height: 20),

              // Título
              Text(
                title,
                style: GoogleFonts.inter(
                  fontSize: 20,
                  fontWeight: FontWeight.bold,
                  color: palette.foreground,
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 12),

              // Mensaje
              Text(
                message,
                style: GoogleFonts.inter(
                  fontSize: 14,
                  color: palette.mutedForeground,
                  height: 1.5,
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 24),

              // Botones
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  Flexible(
                    child: TextButton(
                      onPressed: () {
                        Navigator.of(context).pop(false);
                      },
                      child: Text(
                        cancelText,
                        style: TextStyle(color: palette.mutedForeground),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Flexible(
                    child: FilledButton(
                      onPressed: () {
                        Navigator.of(context).pop(true);
                      },
                      style: FilledButton.styleFrom(
                        backgroundColor: isDangerous
                            ? palette.destructive
                            : palette.primary,
                        foregroundColor: isDangerous
                            ? palette.destructiveForeground
                            : palette.primaryForeground,
                      ),
                      child: Text(confirmText),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );

    return result ?? false;
  }
}
