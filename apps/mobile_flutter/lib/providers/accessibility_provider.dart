import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Tamaños de texto disponibles
enum TextSize {
  small(0.9, 'Pequeño'),
  normal(1.0, 'Normal'),
  large(1.15, 'Grande'),
  extraLarge(1.3, 'Extra Grande');

  final double scale;
  final String label;

  const TextSize(this.scale, this.label);
}

/// Tamaños de botones disponibles
enum ButtonSize {
  compact(40.0, 'Compacto'),
  normal(48.0, 'Normal'),
  large(56.0, 'Grande');

  final double minHeight;
  final String label;

  const ButtonSize(this.minHeight, this.label);
}

class AccessibilityProvider extends ChangeNotifier {
  static const String _textSizeKey = 'accessibility_text_size';
  static const String _buttonSizeKey = 'accessibility_button_size';

  TextSize _textSize = TextSize.normal;
  ButtonSize _buttonSize = ButtonSize.normal;
  bool _isInitialized = false;

  TextSize get textSize => _textSize;
  ButtonSize get buttonSize => _buttonSize;
  bool get isInitialized => _isInitialized;

  /// Escala de texto actual
  double get textScale => _textSize.scale;

  /// Altura mínima de botones actual
  double get minButtonHeight => _buttonSize.minHeight;

  /// Inicializar preferencias desde SharedPreferences
  Future<void> initialize() async {
    if (_isInitialized) return;

    try {
      final prefs = await SharedPreferences.getInstance();

      // Cargar tamaño de texto
      final textSizeIndex = prefs.getInt(_textSizeKey);
      if (textSizeIndex != null && textSizeIndex < TextSize.values.length) {
        _textSize = TextSize.values[textSizeIndex];
      }

      // Cargar tamaño de botones
      final buttonSizeIndex = prefs.getInt(_buttonSizeKey);
      if (buttonSizeIndex != null && buttonSizeIndex < ButtonSize.values.length) {
        _buttonSize = ButtonSize.values[buttonSizeIndex];
      }

      _isInitialized = true;
      notifyListeners();
    } catch (e) {
      debugPrint('Error al cargar preferencias de accesibilidad: $e');
      _isInitialized = true;
    }
  }

  /// Cambiar tamaño de texto
  Future<void> setTextSize(TextSize size) async {
    if (_textSize == size) return;

    _textSize = size;
    notifyListeners();

    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setInt(_textSizeKey, size.index);
    } catch (e) {
      debugPrint('Error al guardar tamaño de texto: $e');
    }
  }

  /// Cambiar tamaño de botones
  Future<void> setButtonSize(ButtonSize size) async {
    if (_buttonSize == size) return;

    _buttonSize = size;
    notifyListeners();

    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setInt(_buttonSizeKey, size.index);
    } catch (e) {
      debugPrint('Error al guardar tamaño de botones: $e');
    }
  }

  /// Reiniciar a valores por defecto
  Future<void> resetToDefaults() async {
    _textSize = TextSize.normal;
    _buttonSize = ButtonSize.normal;
    notifyListeners();

    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(_textSizeKey);
      await prefs.remove(_buttonSizeKey);
    } catch (e) {
      debugPrint('Error al reiniciar preferencias: $e');
    }
  }
}
