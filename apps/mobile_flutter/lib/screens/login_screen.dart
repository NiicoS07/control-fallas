import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../providers/auth_provider.dart';
import '../providers/branding_provider.dart';
import '../providers/theme_provider.dart';
import '../theme/app_theme.dart';
import '../utils/message_helper.dart';
import '../services/server_config.dart';
import '../widgets/brand_logo.dart';
import '../widgets/server_config_sheet.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({Key? key}) : super(key: key);

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  bool _obscurePassword = true;
  bool _shownRevocationNotice = false;

  @override
  void initState() {
    super.initState();
    // Revocación por suspensión de tenant llega vía sessionRevokedHandler,
    // no vía un intento de login fallido: se muestra al aterrizar aquí,
    // no como si fuera "credenciales incorrectas".
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || _shownRevocationNotice) return;
      final authProvider = Provider.of<AuthProvider>(context, listen: false);
      authProvider.loadClosureNotice();
      if (authProvider.error != null) {
        _shownRevocationNotice = true;
        MessageHelper.showInfo(context, authProvider.error!);
      }
    });
  }

  @override
  void dispose() {
    _emailController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _handleLogin() async {
    if (!_formKey.currentState!.validate()) return;

    final authProvider = Provider.of<AuthProvider>(context, listen: false);

    final success = await authProvider.login(
      _emailController.text.trim(),
      _passwordController.text,
    );

    if (!success && mounted) {
      MessageHelper.showErrorFromException(
        context,
        authProvider.error ?? 'Error al iniciar sesión',
      );
    }
  }

  InputDecoration _buildInputDecoration({
    required AppColorPalette palette,
    required String label,
    required IconData icon,
    Widget? suffixIcon,
  }) {
    final baseBorder = OutlineInputBorder(
      borderRadius: BorderRadius.circular(16),
      borderSide: BorderSide(color: palette.border),
    );

    return InputDecoration(
      labelText: label,
      labelStyle: TextStyle(color: palette.mutedForeground),
      prefixIcon: Padding(
        padding: const EdgeInsets.only(left: 12, right: 8),
        child: Icon(icon, color: palette.mutedForeground, size: 20),
      ),
      prefixIconConstraints: const BoxConstraints(minWidth: 40, minHeight: 48),
      suffixIcon: suffixIcon,
      filled: true,
      fillColor: palette.secondary,
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 16),
      border: baseBorder,
      enabledBorder: baseBorder,
      focusedBorder: baseBorder.copyWith(
        borderSide: BorderSide(color: palette.primary, width: 2),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final textTheme = Theme.of(context).textTheme;
    // El login es global (cualquier institución entra aquí), así que siempre
    // muestra la marca genérica; la de la institución se aplica tras entrar.
    const branding = BrandingProvider.fallback;

    return Scaffold(
      backgroundColor: palette.background,
      body: SafeArea(
        child: Stack(
          children: [
            Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(24),
                child: Form(
                  key: _formKey,
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      BrandLogo(
                        logoUrl: branding.logoUrl,
                        size: 80,
                        fallbackColor: branding.primaryColor,
                      ),
                      const SizedBox(height: 24),
                      Text(
                        branding.displayName,
                        style: textTheme.headlineSmall?.copyWith(
                          fontWeight: FontWeight.bold,
                          color: palette.foreground,
                        ),
                        textAlign: TextAlign.center,
                      ),
                      const SizedBox(height: 8),
                      Text(
                        'Gestión de incidencias en laboratorios',
                        style: textTheme.bodyLarge?.copyWith(
                          color: palette.mutedForeground,
                        ),
                        textAlign: TextAlign.center,
                      ),
                      if (ServerConfig.isCustom) ...[
                        const SizedBox(height: 12),
                        Text(
                          'Servidor: ${ServerConfig.current}',
                          style: textTheme.bodySmall?.copyWith(
                            color: palette.mutedForeground,
                          ),
                          textAlign: TextAlign.center,
                        ),
                      ],
                      const SizedBox(height: 24),
                      Consumer<AuthProvider>(builder: (context, auth, _) {
                        final notice = auth.closureNotice;
                        if (notice == null) return const SizedBox.shrink();
                        return Padding(
                          padding: const EdgeInsets.only(bottom: 24),
                          child: DecoratedBox(
                            decoration: BoxDecoration(
                              color: palette.secondary,
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Padding(
                              padding: const EdgeInsets.only(left: 16, top: 8, bottom: 8),
                              child: Row(children: [
                                Expanded(child: Text(notice.label(), style: textTheme.bodySmall?.copyWith(color: palette.foreground))),
                                IconButton(tooltip: 'Descartar aviso', onPressed: auth.dismissClosureNotice, icon: const Icon(Icons.close, size: 18)),
                              ]),
                            ),
                          ),
                        );
                      }),
                      const SizedBox(height: 24),
                      TextFormField(
                        controller: _emailController,
                        keyboardType: TextInputType.emailAddress,
                        style: TextStyle(color: palette.foreground),
                        decoration: _buildInputDecoration(
                          palette: palette,
                          label: 'Correo electrónico',
                          icon: Icons.email_outlined,
                        ),
                        validator: (value) {
                          if (value == null || value.isEmpty) {
                            return 'Por favor ingresa tu correo';
                          }
                          if (!value.contains('@')) {
                            return 'Por favor ingresa un correo valido';
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: 16),
                      TextFormField(
                        controller: _passwordController,
                        obscureText: _obscurePassword,
                        style: TextStyle(color: palette.foreground),
                        decoration: _buildInputDecoration(
                          palette: palette,
                          label: 'Contraseña',
                          icon: Icons.lock_outline,
                          suffixIcon: IconButton(
                            icon: Icon(
                              _obscurePassword
                                  ? Icons.visibility_outlined
                                  : Icons.visibility_off_outlined,
                              color: palette.mutedForeground,
                            ),
                            onPressed: () {
                              setState(() {
                                _obscurePassword = !_obscurePassword;
                              });
                            },
                          ),
                        ),
                        validator: (value) {
                          if (value == null || value.isEmpty) {
                            return 'Por favor ingresa tu contraseña';
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: 32),
                      Consumer<AuthProvider>(
                        builder: (context, authProvider, child) {
                          return ElevatedButton(
                            onPressed: authProvider.isLoading
                                ? () {}
                                : _handleLogin,
                            style: ElevatedButton.styleFrom(
                              padding: const EdgeInsets.symmetric(vertical: 16),
                              backgroundColor: authProvider.isLoading
                                  ? palette.primary
                                  : null,
                            ),
                            child: authProvider.isLoading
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
                                : const Text(
                                    'Iniciar Sesión',
                                    style: TextStyle(
                                      fontSize: 16,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                          );
                        },
                      ),
                    ],
                  ),
                ),
              ),
            ),
            // Engranaje para elegir el servidor (esquina superior izquierda)
            Positioned(
              top: 16,
              left: 16,
              child: Material(
                color: Colors.transparent,
                child: InkWell(
                  onTap: () async {
                    final changed = await showServerConfigSheet(context);
                    if (changed == true && mounted) setState(() {});
                  },
                  borderRadius: BorderRadius.circular(12),
                  child: Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: palette.secondary,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: palette.border),
                    ),
                    child: Icon(
                      Icons.settings_outlined,
                      size: 20,
                      color: ServerConfig.isCustom
                          ? Theme.of(context).colorScheme.primary
                          : palette.mutedForeground,
                    ),
                  ),
                ),
              ),
            ),
            // Toggle de tema en la esquina superior derecha
            Positioned(
              top: 16,
              right: 16,
              child: Consumer<ThemeProvider>(
                builder: (context, themeProvider, _) {
                  return Material(
                    color: Colors.transparent,
                    child: InkWell(
                      onTap: () {
                        themeProvider.toggleTheme();
                      },
                      borderRadius: BorderRadius.circular(12),
                      child: Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: palette.secondary,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: palette.border),
                        ),
                        child: Icon(
                          themeProvider.isDarkMode
                              ? Icons.light_mode
                              : Icons.dark_mode,
                          color: palette.foreground,
                          size: 20,
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}
