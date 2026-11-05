import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../providers/auth_provider.dart';
import '../theme/app_theme.dart';

/// Se muestra cuando hay un token guardado pero el servidor no confirmó ni
/// rechazó la sesión (sin red, timeout, o un 5xx/502/503 de un proxy caído).
/// A diferencia de una sesión realmente inválida (401/403), acá no se borra
/// el token ni se manda al login: solo se ofrece reintentar la verificación.
class OfflineScreen extends StatefulWidget {
  const OfflineScreen({super.key});

  @override
  State<OfflineScreen> createState() => _OfflineScreenState();
}

class _OfflineScreenState extends State<OfflineScreen> {
  bool _retrying = false;

  Future<void> _retry() async {
    if (_retrying) return;
    setState(() => _retrying = true);
    try {
      await Provider.of<AuthProvider>(context, listen: false).checkAuth();
    } finally {
      if (mounted) setState(() => _retrying = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final textTheme = Theme.of(context).textTheme;

    return Scaffold(
      backgroundColor: palette.background,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Center(
                  child: Container(
                    padding: const EdgeInsets.all(24),
                    decoration: BoxDecoration(
                      color: palette.secondary,
                      shape: BoxShape.circle,
                    ),
                    child: Icon(
                      Icons.cloud_off_outlined,
                      size: 40,
                      color: palette.mutedForeground,
                    ),
                  ),
                ),
                const SizedBox(height: 24),
                Text(
                  'Sin conexión',
                  style: textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.bold,
                    color: palette.foreground,
                  ),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 8),
                Text(
                  'No pudimos confirmar tu sesión con el servidor. '
                  'Tu sesión sigue guardada en este equipo: reintenta '
                  'cuando vuelva la conexión.',
                  style: textTheme.bodyMedium?.copyWith(
                    color: palette.mutedForeground,
                  ),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 32),
                ElevatedButton(
                  onPressed: _retrying ? () {} : _retry,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: _retrying ? palette.primary : null,
                  ),
                  child: _retrying
                      ? SizedBox(
                          height: 20,
                          width: 20,
                          child: CircularProgressIndicator(
                            strokeWidth: 2.5,
                            valueColor: AlwaysStoppedAnimation<Color>(
                              palette.primaryForeground,
                            ),
                          ),
                        )
                      : const Text('Reintentar'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
