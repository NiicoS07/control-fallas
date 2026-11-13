import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';

@immutable
class AppColorPalette extends ThemeExtension<AppColorPalette> {
  const AppColorPalette({
    required this.background,
    required this.foreground,
    required this.card,
    required this.cardForeground,
    required this.popover,
    required this.popoverForeground,
    required this.primary,
    required this.primaryForeground,
    required this.secondary,
    required this.secondaryForeground,
    required this.muted,
    required this.mutedForeground,
    required this.accent,
    required this.accentForeground,
    required this.destructive,
    required this.destructiveForeground,
    required this.border,
    required this.input,
    required this.ring,
    required this.chart1,
    required this.chart2,
    required this.chart3,
    required this.chart4,
    required this.chart5,
  });

  final Color background;
  final Color foreground;
  final Color card;
  final Color cardForeground;
  final Color popover;
  final Color popoverForeground;
  final Color primary;
  final Color primaryForeground;
  final Color secondary;
  final Color secondaryForeground;
  final Color muted;
  final Color mutedForeground;
  final Color accent;
  final Color accentForeground;
  final Color destructive;
  final Color destructiveForeground;
  final Color border;
  final Color input;
  final Color ring;
  final Color chart1;
  final Color chart2;
  final Color chart3;
  final Color chart4;
  final Color chart5;

  @override
  AppColorPalette copyWith({
    Color? background,
    Color? foreground,
    Color? card,
    Color? cardForeground,
    Color? popover,
    Color? popoverForeground,
    Color? primary,
    Color? primaryForeground,
    Color? secondary,
    Color? secondaryForeground,
    Color? muted,
    Color? mutedForeground,
    Color? accent,
    Color? accentForeground,
    Color? destructive,
    Color? destructiveForeground,
    Color? border,
    Color? input,
    Color? ring,
    Color? chart1,
    Color? chart2,
    Color? chart3,
    Color? chart4,
    Color? chart5,
  }) {
    return AppColorPalette(
      background: background ?? this.background,
      foreground: foreground ?? this.foreground,
      card: card ?? this.card,
      cardForeground: cardForeground ?? this.cardForeground,
      popover: popover ?? this.popover,
      popoverForeground: popoverForeground ?? this.popoverForeground,
      primary: primary ?? this.primary,
      primaryForeground: primaryForeground ?? this.primaryForeground,
      secondary: secondary ?? this.secondary,
      secondaryForeground: secondaryForeground ?? this.secondaryForeground,
      muted: muted ?? this.muted,
      mutedForeground: mutedForeground ?? this.mutedForeground,
      accent: accent ?? this.accent,
      accentForeground: accentForeground ?? this.accentForeground,
      destructive: destructive ?? this.destructive,
      destructiveForeground:
          destructiveForeground ?? this.destructiveForeground,
      border: border ?? this.border,
      input: input ?? this.input,
      ring: ring ?? this.ring,
      chart1: chart1 ?? this.chart1,
      chart2: chart2 ?? this.chart2,
      chart3: chart3 ?? this.chart3,
      chart4: chart4 ?? this.chart4,
      chart5: chart5 ?? this.chart5,
    );
  }

  @override
  ThemeExtension<AppColorPalette> lerp(
    covariant ThemeExtension<AppColorPalette>? other,
    double t,
  ) {
    if (other is! AppColorPalette) {
      return this;
    }

    return AppColorPalette(
      background: Color.lerp(background, other.background, t)!,
      foreground: Color.lerp(foreground, other.foreground, t)!,
      card: Color.lerp(card, other.card, t)!,
      cardForeground: Color.lerp(cardForeground, other.cardForeground, t)!,
      popover: Color.lerp(popover, other.popover, t)!,
      popoverForeground: Color.lerp(popoverForeground, other.popoverForeground, t)!,
      primary: Color.lerp(primary, other.primary, t)!,
      primaryForeground: Color.lerp(primaryForeground, other.primaryForeground, t)!,
      secondary: Color.lerp(secondary, other.secondary, t)!,
      secondaryForeground: Color.lerp(secondaryForeground, other.secondaryForeground, t)!,
      muted: Color.lerp(muted, other.muted, t)!,
      mutedForeground: Color.lerp(mutedForeground, other.mutedForeground, t)!,
      accent: Color.lerp(accent, other.accent, t)!,
      accentForeground: Color.lerp(accentForeground, other.accentForeground, t)!,
      destructive: Color.lerp(destructive, other.destructive, t)!,
      destructiveForeground: Color.lerp(destructiveForeground, other.destructiveForeground, t)!,
      border: Color.lerp(border, other.border, t)!,
      input: Color.lerp(input, other.input, t)!,
      ring: Color.lerp(ring, other.ring, t)!,
      chart1: Color.lerp(chart1, other.chart1, t)!,
      chart2: Color.lerp(chart2, other.chart2, t)!,
      chart3: Color.lerp(chart3, other.chart3, t)!,
      chart4: Color.lerp(chart4, other.chart4, t)!,
      chart5: Color.lerp(chart5, other.chart5, t)!,
    );
  }
}

class AppTheme {
  static const floatingNavigationDarkSurface = Color(0xC7303036);
  static const floatingNavigationDarkBorder = Color(0x14FFFFFF);
  static const floatingNavigationDarkInactive = Color(0xFFB4B4BD);
  static const floatingNavigationLightSurface = Color(0xEFFFFFFF);
  static const floatingNavigationLightBorder = Color(0x14000000);
  static const floatingNavigationLightInactive = Color(0xFF6B7280);

  // D1 light palette: mantiene la jerarquía y el acento con superficies claras.
  static const lightPalette = AppColorPalette(
    background: Color(0xFFF4F5F7),
    foreground: Color(0xFF14161A),
    card: Color(0xFFFFFFFF),
    cardForeground: Color(0xFF14161A),
    popover: Color(0xFFFFFFFF),
    popoverForeground: Color(0xFF14161A),
    primary: Color(0xFF14161A),
    primaryForeground: Color(0xFFFFFFFF),
    secondary: Color(0xFFE9EAEE),
    secondaryForeground: Color(0xFF14161A),
    muted: Color(0xFFE9EAEE),
    mutedForeground: Color(0xFF6B7280),
    accent: Color(0xFFE9EAEE),
    accentForeground: Color(0xFF14161A),
    destructive: Color(0xFFD0161B),
    destructiveForeground: Color(0xFFFFFFFF),
    border: Color(0xFFE8E9ED),
    input: Color(0xFFE8E9ED),
    ring: Color(0xFFD0161B),
    chart1: Color(0xFFD0161B),
    chart2: Color(0xFF2563A6),
    chart3: Color(0xFFB7791F),
    chart4: Color(0xFF16805D),
    chart5: Color(0xFF6B7280),
  );

  // D1 dark palette: tokens compartidos por todas las pestañas.
  static const darkPalette = AppColorPalette(
    background: Color(0xFF0D0D0F),
    foreground: Color(0xFFF4F4F5),
    card: Color(0xFF18181C),
    cardForeground: Color(0xFFF4F4F5),
    popover: Color(0xFF18181C),
    popoverForeground: Color(0xFFF4F4F5),
    primary: Color(0xFFF4F4F5),
    primaryForeground: Color(0xFF0D0D0F),
    secondary: Color(0xFF222227),
    secondaryForeground: Color(0xFFF4F4F5),
    muted: Color(0xFF222227),
    mutedForeground: Color(0xFF9A9AA4),
    accent: Color(0xFF222227),
    accentForeground: Color(0xFFF4F4F5),
    destructive: Color(0xFFD0161B),
    destructiveForeground: Color(0xFFFFFFFF),
    border: Color(0xFF26262B),
    input: Color(0xFF222227),
    ring: Color(0xFFD0161B),
    chart1: Color(0xFFD0161B),
    chart2: Color(0xFF60A5FA),
    chart3: Color(0xFFFBBF24),
    chart4: Color(0xFF34D399),
    chart5: Color(0xFF9A9AA4),
  );

  static ThemeData get lightTheme => getTheme(false, 48.0);
  static ThemeData get darkTheme => getTheme(true, 48.0);

  static ThemeData getLightTheme(double minButtonHeight) => getTheme(false, minButtonHeight);
  static ThemeData getDarkTheme(double minButtonHeight) => getTheme(true, minButtonHeight);

  static ThemeData getTheme(bool isDark, double minButtonHeight) {
    final palette = isDark ? darkPalette : lightPalette;
    return _getThemeWithPalette(isDark, minButtonHeight, palette);
  }

  static ThemeData _getThemeWithPalette(
    bool isDark,
    double minButtonHeight,
    AppColorPalette palette,
  ) {
    return ThemeData(
      useMaterial3: true,
      brightness: isDark ? Brightness.dark : Brightness.light,
      colorScheme: ColorScheme(
        brightness: isDark ? Brightness.dark : Brightness.light,
        primary: palette.primary,
        onPrimary: palette.primaryForeground,
        secondary: palette.secondary,
        onSecondary: palette.secondaryForeground,
        error: palette.destructive,
        onError: palette.destructiveForeground,
        background: palette.background,
        onBackground: palette.foreground,
        surface: palette.card,
        onSurface: palette.cardForeground,
        surfaceContainerHighest: palette.secondary,
        outline: palette.border,
      ),
      scaffoldBackgroundColor: palette.background,
      cardTheme: CardThemeData(
        color: palette.card,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16), // More rounded
          side: BorderSide(color: palette.border, width: 1),
        ),
        margin: EdgeInsets.zero,
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: palette.background,
        foregroundColor: palette.foreground,
        systemOverlayStyle: SystemUiOverlayStyle(
          statusBarColor: palette.background,
          statusBarIconBrightness: isDark ? Brightness.light : Brightness.dark,
          statusBarBrightness: isDark ? Brightness.dark : Brightness.light,
          systemNavigationBarColor: palette.background,
          systemNavigationBarIconBrightness: isDark
              ? Brightness.light
              : Brightness.dark,
          systemNavigationBarDividerColor: palette.border,
          systemNavigationBarContrastEnforced: false,
        ),
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        titleTextStyle: GoogleFonts.inter(
          fontSize: 20,
          fontWeight: FontWeight.w600,
          color: palette.foreground,
          letterSpacing: -0.5,
        ),
        iconTheme: IconThemeData(color: palette.foreground),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: palette.primary,
          foregroundColor: palette.primaryForeground,
          elevation: 0,
          minimumSize: Size.fromHeight(minButtonHeight),
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
          ),
          textStyle: GoogleFonts.inter(
            fontWeight: FontWeight.w600,
            fontSize: 14,
          ),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: palette.foreground,
          side: BorderSide(color: palette.border),
          minimumSize: Size.fromHeight(minButtonHeight),
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
          ),
          textStyle: GoogleFonts.inter(
            fontWeight: FontWeight.w600,
            fontSize: 14,
          ),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: palette.secondary.withOpacity(0.5),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: BorderSide(color: palette.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: BorderSide(color: palette.primary),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: palette.secondary,
          foregroundColor: palette.secondaryForeground,
          minimumSize: Size.fromHeight(minButtonHeight),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: palette.foreground,
          minimumSize: Size.fromHeight(minButtonHeight),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        ),
      ),
      extensions: <ThemeExtension<dynamic>>[palette],
    );
  }
}

extension AppThemeContext on BuildContext {
  AppColorPalette get palette =>
      Theme.of(this).extension<AppColorPalette>()!;

  /// El alto mínimo de botón que pidió la preferencia de accesibilidad
  /// (Compacto 40 / Normal 48 / Grande 56), leído del tema en vez de
  /// repetirlo acá. 48 solo como respaldo para un tema armado a mano (un
  /// test, por ejemplo) que no traiga `elevatedButtonTheme`.
  double get altoMinimoBoton =>
      Theme.of(this)
          .elevatedButtonTheme
          .style
          ?.minimumSize
          ?.resolve(const <WidgetState>{})
          ?.height ??
      48.0;

  /// El `minimumSize` que necesita un botón que comparte una fila con otro.
  ///
  /// Los cuatro temas de botón usan `minimumSize: Size.fromHeight(...)`, y
  /// `Size.fromHeight` deja el ancho mínimo en **infinito**: dentro de una
  /// columna eso es justo lo que los hace de ancho completo, porque el ancho
  /// disponible está acotado y recorta ese infinito. Dentro de un `Row` o un
  /// `Wrap` no hay tal cota -- un hijo no flexible recibe el ancho sin
  /// acotar-- así que el botón exige un ancho infinito: en debug salta
  /// "BoxConstraints forces an infinite width" y en release no hay assert
  /// que avise, el botón simplemente no se pinta y queda el hueco de su
  /// alto. Así desaparecieron "Guardar" y "Cancelar" de la ejecución de una
  /// solicitud en el build de iOS, dejando el ticket sin forma de avanzar.
  ///
  /// Conserva el alto accesible y suelta solo el ancho.
  Size get botonEnFila => Size(0, altoMinimoBoton);
}
