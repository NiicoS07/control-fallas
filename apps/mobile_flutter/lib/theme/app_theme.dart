import 'package:flutter/material.dart';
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
  // Zinc / Slate inspired palette
  static const lightPalette = AppColorPalette(
    background: Color(0xFFFFFFFF),
    foreground: Color(0xFF09090B), // Zinc 950
    card: Color(0xFFFFFFFF),
    cardForeground: Color(0xFF09090B),
    popover: Color(0xFFFFFFFF),
    popoverForeground: Color(0xFF09090B),
    primary: Color(0xFF18181B), // Zinc 900
    primaryForeground: Color(0xFFFAFAFA), // Zinc 50
    secondary: Color(0xFFF4F4F5), // Zinc 100
    secondaryForeground: Color(0xFF18181B),
    muted: Color(0xFFF4F4F5), // Zinc 100
    mutedForeground: Color(0xFF71717A), // Zinc 500
    accent: Color(0xFFF4F4F5), // Zinc 100
    accentForeground: Color(0xFF18181B),
    destructive: Color(0xFFEF4444), // Red 500
    destructiveForeground: Color(0xFFFAFAFA),
    border: Color(0xFFE4E4E7), // Zinc 200
    input: Color(0xFFE4E4E7),
    ring: Color(0xFF18181B),
    chart1: Color(0xFFE76E50),
    chart2: Color(0xFF2A9D8F),
    chart3: Color(0xFF264653),
    chart4: Color(0xFFF4A261),
    chart5: Color(0xFFE9C46A),
  );

  static const darkPalette = AppColorPalette(
    background: Color(0xFF09090B), // Zinc 950
    foreground: Color(0xFFFAFAFA), // Zinc 50
    card: Color(0xFF09090B),
    cardForeground: Color(0xFFFAFAFA),
    popover: Color(0xFF09090B),
    popoverForeground: Color(0xFFFAFAFA),
    primary: Color(0xFFFAFAFA), // Zinc 50
    primaryForeground: Color(0xFF18181B), // Zinc 900
    secondary: Color(0xFF27272A), // Zinc 800
    secondaryForeground: Color(0xFFFAFAFA),
    muted: Color(0xFF27272A), // Zinc 800
    mutedForeground: Color(0xFFA1A1AA), // Zinc 400
    accent: Color(0xFF27272A), // Zinc 800
    accentForeground: Color(0xFFFAFAFA),
    destructive: Color(0xFF7F1D1D), // Red 900
    destructiveForeground: Color(0xFFFAFAFA),
    border: Color(0xFF27272A), // Zinc 800
    input: Color(0xFF27272A),
    ring: Color(0xFFD4D4D8), // Zinc 300
    chart1: Color(0xFF2662D9),
    chart2: Color(0xFF2EB886),
    chart3: Color(0xFFE23670),
    chart4: Color(0xFFE88C30),
    chart5: Color(0xFF2AF598),
  );

  static ThemeData get lightTheme => getTheme(false);
  static ThemeData get darkTheme => getTheme(true);

  static ThemeData getTheme(bool isDark) {
    final palette = isDark ? darkPalette : lightPalette;
    
    // Modern Typography using Google Fonts (Inter)
    final baseTextTheme = GoogleFonts.interTextTheme(
      isDark ? ThemeData.dark().textTheme : ThemeData.light().textTheme,
    );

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
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
        ),
      ),
      extensions: <ThemeExtension<dynamic>>[palette],
    );
  }
}

extension AppThemeContext on BuildContext {
  AppColorPalette get palette =>
      Theme.of(this).extension<AppColorPalette>()!;
}
