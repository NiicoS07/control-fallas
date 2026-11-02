import 'dart:async';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

import '../services/server_config.dart';
import '../theme/app_theme.dart';

/// Hoja inferior para elegir a qué servidor se conecta la app. Devuelve
/// `true` si se guardó un cambio.
Future<bool?> showServerConfigSheet(BuildContext context) {
  return showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => const _ServerConfigSheet(),
  );
}

class _ServerConfigSheet extends StatefulWidget {
  const _ServerConfigSheet();

  @override
  State<_ServerConfigSheet> createState() => _ServerConfigSheetState();
}

class _ServerConfigSheetState extends State<_ServerConfigSheet> {
  late final TextEditingController _controller;
  String? _error;
  String? _status;
  bool _checking = false;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: ServerConfig.current);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _check() async {
    final result = ServerConfig.validate(_controller.text);
    if (!result.ok) {
      setState(() {
        _error = result.error;
        _status = null;
      });
      return;
    }
    setState(() {
      _error = null;
      _status = null;
      _checking = true;
    });
    final started = DateTime.now();
    String message;
    try {
      // Sin cabeceras de sesión: solo comprueba que el servidor responde.
      final response = await http
          .get(Uri.parse('${result.url}/api/health'))
          .timeout(const Duration(seconds: 5));
      final ms = DateTime.now().difference(started).inMilliseconds;
      message = response.statusCode == 200
          ? 'Servidor disponible ($ms ms)'
          : 'El servidor respondió ${response.statusCode}';
    } on TimeoutException {
      message = 'El servidor no respondió a tiempo';
    } catch (_) {
      message = 'No se pudo conectar con el servidor';
    }
    if (!mounted) return;
    setState(() {
      _checking = false;
      _status = message;
    });
  }

  Future<void> _save({bool reset = false}) async {
    if (reset) {
      await ServerConfig.save(null);
    } else {
      final result = ServerConfig.validate(_controller.text);
      if (!result.ok) {
        setState(() => _error = result.error);
        return;
      }
      await ServerConfig.save(result.url);
    }
    if (mounted) Navigator.of(context).pop(true);
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final textTheme = Theme.of(context).textTheme;
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;

    return Container(
      margin: const EdgeInsets.all(12),
      padding: EdgeInsets.fromLTRB(20, 20, 20, 20 + bottomInset),
      decoration: BoxDecoration(
        color: palette.background,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: palette.border),
      ),
      child: SafeArea(
        top: false,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Servidor',
                style: textTheme.titleLarge?.copyWith(
                  fontWeight: FontWeight.bold,
                  color: palette.foreground,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                'Para pruebas, apunta la app a tu PC en la red local '
                '(por ejemplo http://192.168.1.50:3000). Cambiar de servidor '
                'no afecta tus datos en el otro.',
                style: textTheme.bodySmall?.copyWith(
                  color: palette.mutedForeground,
                ),
              ),
              const SizedBox(height: 16),
              Wrap(
                spacing: 8,
                children: [
                  for (final entry in ServerConfig.presets.entries)
                    ActionChip(
                      label: Text(entry.key),
                      onPressed: () => setState(() {
                        _controller.text = entry.value;
                        _error = null;
                        _status = null;
                      }),
                    ),
                ],
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _controller,
                keyboardType: TextInputType.url,
                autocorrect: false,
                style: TextStyle(color: palette.foreground),
                decoration: InputDecoration(
                  labelText: 'Dirección del servidor',
                  errorText: _error,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(16),
                  ),
                ),
              ),
              if (_status != null) ...[
                const SizedBox(height: 8),
                Text(
                  _status!,
                  style: textTheme.bodySmall?.copyWith(
                    color: palette.mutedForeground,
                  ),
                ),
              ],
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: _checking ? null : _check,
                      child: Text(_checking ? 'Probando…' : 'Probar'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: FilledButton(
                      onPressed: _checking ? null : () => _save(),
                      child: const Text('Guardar'),
                    ),
                  ),
                ],
              ),
              if (ServerConfig.isCustom)
                TextButton(
                  onPressed: () => _save(reset: true),
                  child: const Text('Restablecer al servidor por defecto'),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
