import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:google_fonts/google_fonts.dart';

import '../providers/theme_provider.dart';
import '../providers/accessibility_provider.dart';
import '../theme/app_theme.dart';
import '../services/server_config.dart';
import '../widgets/server_config_sheet.dart';

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).extension<AppColorPalette>()!;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Configuración'),
        elevation: 0,
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Header
              Text(
                'Personalización',
                style: GoogleFonts.inter(
                  fontSize: 28,
                  fontWeight: FontWeight.bold,
                  color: palette.foreground,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'Ajusta la aplicación a tus necesidades',
                style: GoogleFonts.inter(
                  fontSize: 16,
                  color: palette.mutedForeground,
                ),
              ),
              const SizedBox(height: 32),

              // Tema
              _buildSectionTitle(context, 'Apariencia', Icons.palette_outlined),
              const SizedBox(height: 12),
              _buildThemeCard(context),
              const SizedBox(height: 32),

              // Accesibilidad
              _buildSectionTitle(context, 'Accesibilidad', Icons.accessibility_new),
              const SizedBox(height: 12),
              _buildTextSizeCard(context),
              const SizedBox(height: 12),
              _buildButtonSizeCard(context),
              const SizedBox(height: 32),

              Text('Servidor', style: GoogleFonts.inter(fontSize: 18, fontWeight: FontWeight.bold, color: palette.foreground)),
              const SizedBox(height: 12),
              Card(
                color: palette.card,
                elevation: 0,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: BorderSide(color: palette.border)),
                child: ListTile(
                  leading: Icon(Icons.dns_outlined, color: palette.primary),
                  title: const Text('Ajustes y servidor'),
                  subtitle: Text(ServerConfig.current, maxLines: 1, overflow: TextOverflow.ellipsis),
                  trailing: Icon(Icons.chevron_right, color: palette.mutedForeground),
                  onTap: () async {
                    final changed = await showServerConfigSheet(context);
                    if (changed == true && context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Servidor actualizado. Reinicia sesión para conectar.')));
                    }
                  },
                ),
              ),
              const SizedBox(height: 24),
              // Botón para restablecer
              _buildResetButton(context),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildSectionTitle(BuildContext context, String title, IconData icon) {
    final palette = context.palette;
    return Row(
      children: [
        Icon(icon, size: 20, color: palette.primary),
        const SizedBox(width: 8),
        Text(
          title,
          style: GoogleFonts.inter(
            fontSize: 18,
            fontWeight: FontWeight.bold,
            color: palette.foreground,
          ),
        ),
      ],
    );
  }

  Widget _buildThemeCard(BuildContext context) {
    final palette = context.palette;

    return Consumer<ThemeProvider>(
      builder: (context, themeProvider, _) {
        final isDarkMode = themeProvider.isDarkMode;

        return Container(
          decoration: BoxDecoration(
            color: palette.card,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: palette.border),
          ),
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: palette.primary.withOpacity(0.1),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Icon(
                        isDarkMode ? Icons.dark_mode : Icons.light_mode,
                        color: palette.primary,
                        size: 24,
                      ),
                    ),
                    const SizedBox(width: 16),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Modo de tema',
                            style: GoogleFonts.inter(
                              fontSize: 16,
                              fontWeight: FontWeight.w600,
                              color: palette.foreground,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            isDarkMode ? 'Modo oscuro activo' : 'Modo claro activo',
                            style: GoogleFonts.inter(
                              fontSize: 13,
                              color: palette.mutedForeground,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 16),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    onPressed: () => themeProvider.toggleTheme(),
                    icon: Icon(
                      isDarkMode ? Icons.light_mode : Icons.dark_mode,
                      size: 18,
                    ),
                    label: Text(
                      isDarkMode ? 'Cambiar a claro' : 'Cambiar a oscuro',
                    ),
                    style: FilledButton.styleFrom(
                      backgroundColor: palette.primary,
                      foregroundColor: palette.primaryForeground,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildTextSizeCard(BuildContext context) {
    final palette = context.palette;

    return Consumer<AccessibilityProvider>(
      builder: (context, accessibilityProvider, _) {
        return Container(
          decoration: BoxDecoration(
            color: palette.card,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: palette.border),
          ),
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: palette.chart1.withOpacity(0.1),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Icon(
                        Icons.text_fields,
                        color: palette.chart1,
                        size: 24,
                      ),
                    ),
                    const SizedBox(width: 16),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Tamaño de texto',
                            style: GoogleFonts.inter(
                              fontSize: 16,
                              fontWeight: FontWeight.w600,
                              color: palette.foreground,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Actual: ${accessibilityProvider.textSize.label}',
                            style: GoogleFonts.inter(
                              fontSize: 13,
                              color: palette.mutedForeground,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 20),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: TextSize.values.map((size) {
                    final isSelected = accessibilityProvider.textSize == size;
                    return ChoiceChip(
                      label: Text(
                        size.label,
                        textAlign: TextAlign.center,
                      ),
                      selected: isSelected,
                      onSelected: (selected) {
                        if (selected) {
                          accessibilityProvider.setTextSize(size);
                        }
                      },
                      showCheckmark: false,
                      selectedColor: palette.primary,
                      backgroundColor: palette.secondary,
                      labelStyle: GoogleFonts.inter(
                        color: isSelected
                            ? palette.primaryForeground
                            : palette.foreground,
                        fontWeight: isSelected ? FontWeight.w600 : FontWeight.w500,
                        fontSize: 13,
                        height: 1.2,
                      ),
                      labelPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                      padding: const EdgeInsets.all(0),
                      materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      visualDensity: VisualDensity.compact,
                      side: BorderSide(
                        color: isSelected ? palette.primary : palette.border,
                      ),
                    );
                  }).toList(),
                ),
                const SizedBox(height: 16),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: palette.chart1.withOpacity(0.1),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: palette.chart1.withOpacity(0.3)),
                  ),
                  child: Center(
                    child: Text(
                      'Texto de ejemplo',
                      style: GoogleFonts.inter(
                        fontSize: 14 * accessibilityProvider.textScale,
                        color: palette.chart1,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildButtonSizeCard(BuildContext context) {
    final palette = context.palette;

    return Consumer<AccessibilityProvider>(
      builder: (context, accessibilityProvider, _) {
        return Container(
          decoration: BoxDecoration(
            color: palette.card,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: palette.border),
          ),
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: palette.chart2.withOpacity(0.1),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Icon(
                        Icons.touch_app,
                        color: palette.chart2,
                        size: 24,
                      ),
                    ),
                    const SizedBox(width: 16),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Tamaño de botones',
                            style: GoogleFonts.inter(
                              fontSize: 16,
                              fontWeight: FontWeight.w600,
                              color: palette.foreground,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Actual: ${accessibilityProvider.buttonSize.label}',
                            style: GoogleFonts.inter(
                              fontSize: 13,
                              color: palette.mutedForeground,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 20),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: ButtonSize.values.map((size) {
                    final isSelected = accessibilityProvider.buttonSize == size;
                    return ChoiceChip(
                      label: Text(
                        size.label,
                        textAlign: TextAlign.center,
                      ),
                      selected: isSelected,
                      onSelected: (selected) {
                        if (selected) {
                          accessibilityProvider.setButtonSize(size);
                        }
                      },
                      showCheckmark: false,
                      selectedColor: palette.primary,
                      backgroundColor: palette.secondary,
                      labelStyle: GoogleFonts.inter(
                        color: isSelected
                            ? palette.primaryForeground
                            : palette.foreground,
                        fontWeight: isSelected ? FontWeight.w600 : FontWeight.w500,
                        fontSize: 13,
                        height: 1.2,
                      ),
                      labelPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                      padding: const EdgeInsets.all(0),
                      materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      visualDensity: VisualDensity.compact,
                      side: BorderSide(
                        color: isSelected ? palette.primary : palette.border,
                      ),
                    );
                  }).toList(),
                ),
                const SizedBox(height: 16),
                SizedBox(
                  width: double.infinity,
                  height: accessibilityProvider.minButtonHeight,
                  child: FilledButton.icon(
                    onPressed: () {},
                    icon: Icon(Icons.touch_app, size: 18),
                    label: Text(
                      'Botón de ejemplo',
                      style: GoogleFonts.inter(fontWeight: FontWeight.w600),
                    ),
                    style: FilledButton.styleFrom(
                      backgroundColor: palette.chart2,
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(10),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildResetButton(BuildContext context) {
    final palette = context.palette;

    return Consumer<AccessibilityProvider>(
      builder: (context, accessibilityProvider, _) {
        return SizedBox(
          width: double.infinity,
          child: OutlinedButton.icon(
            onPressed: () async {
              // Mostrar confirmación
              final confirm = await showDialog<bool>(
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
                    '¿Restablecer configuración?',
                    style: GoogleFonts.inter(
                      fontWeight: FontWeight.bold,
                      color: palette.foreground,
                    ),
                  ),
                  content: Text(
                    'Se restaurarán todos los ajustes a sus valores predeterminados.',
                    style: GoogleFonts.inter(
                      color: palette.mutedForeground,
                    ),
                  ),
                  actions: [
                    TextButton(
                      onPressed: () => Navigator.of(context).pop(false),
                      child: Text(
                        'Cancelar',
                        style: TextStyle(color: palette.mutedForeground),
                      ),
                    ),
                    FilledButton(
                      onPressed: () => Navigator.of(context).pop(true),
                      style: FilledButton.styleFrom(
                        backgroundColor: palette.primary,
                        foregroundColor: palette.primaryForeground,
                      ),
                      child: const Text('Restablecer'),
                    ),
                  ],
                ),
              );

              if (confirm == true) {
                await accessibilityProvider.resetToDefaults();
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(
                        'Configuración restablecida',
                        style: GoogleFonts.inter(color: Colors.white),
                      ),
                      backgroundColor: palette.chart2,
                      behavior: SnackBarBehavior.floating,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                    ),
                  );
                }
              }
            },
            icon: const Icon(Icons.restore, size: 18),
            label: const Text('Restablecer valores predeterminados'),
            style: OutlinedButton.styleFrom(
              foregroundColor: palette.foreground,
              padding: const EdgeInsets.symmetric(vertical: 14),
              side: BorderSide(color: palette.border),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(12),
              ),
            ),
          ),
        );
      },
    );
  }
}
