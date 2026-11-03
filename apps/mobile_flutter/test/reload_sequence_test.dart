import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_flutter/utils/reload_sequence.dart';

void main() {
  group('esRecargaVigente', () {
    test('la recarga sigue vigente si nadie incrementó la secuencia', () {
      expect(esRecargaVigente(3, 3), isTrue);
    });

    test('una secuencia obsoleta (otra recarga más nueva ya corrió) no se aplica', () {
      // La recarga A capturó 3, pero mientras esperaba una respuesta, la
      // recarga B incrementó el contador a 4 y ya aplicó sus propios datos.
      // A no debe pisarlos con los suyos, más viejos.
      expect(esRecargaVigente(3, 4), isFalse);
    });

    test('nunca es vigente una secuencia mayor que la actual (no debería pasar)', () {
      expect(esRecargaVigente(5, 3), isFalse);
    });
  });
}
