import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:mobile_flutter/providers/auth_provider.dart';
import 'package:mobile_flutter/providers/theme_provider.dart';
import 'package:mobile_flutter/screens/login_screen.dart';
import 'package:mobile_flutter/services/session_closure_notice.dart';
import 'package:mobile_flutter/theme/app_theme.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    GoogleFonts.config.allowRuntimeFetching = false;
  });

  test(
    'known reasons and relative age contain no server-provided private data',
    () async {
      final notice = await SessionClosureNotice.record('PASSWORD_CHANGED');
      expect(
        (await SessionClosureNotice.load())?.reason,
        'Contraseña cambiada',
      );
      expect(
        notice.label(now: notice.at.add(const Duration(minutes: 3))),
        'Tu sesión se cerró: Contraseña cambiada · hace 3 min',
      );
      expect(
        SessionClosureNotice.reasonFor('untrusted bearer private-token'),
        'Revocada por el servidor',
      );
      expect(SessionClosureNotice.reasonFor('AUTH_REVOKED'), 'La sesión ya no es válida');
      expect(SessionClosureNotice.reasonFor('AUTH_REQUIRED'), 'El servidor requiere autenticar la sesión');
      expect(SessionClosureNotice.reasonFor('LOGOUT'), 'Cerrada desde otro dispositivo');
      await SessionClosureNotice.clear();
      expect(await SessionClosureNotice.load(), isNull);
    },
  );

  testWidgets('login displays persisted notice and allows dismissing it', (
    tester,
  ) async {
    await tester.runAsync(
      () => SessionClosureNotice.record('TENANT_SUSPENDED'),
    );
    final auth = AuthProvider();
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider.value(value: auth),
          ChangeNotifierProvider(create: (_) => ThemeProvider()),
        ],
        child: MaterialApp(
          theme: AppTheme.getLightTheme(48),
          home: const LoginScreen(),
        ),
      ),
    );
    await tester.runAsync(auth.loadClosureNotice);
    await tester.pumpAndSettle();
    expect(
      find.textContaining('Tu sesión se cerró: Institución no disponible'),
      findsOneWidget,
    );
    await tester.tap(find.byTooltip('Descartar aviso'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Tu sesión se cerró:'), findsNothing);
    expect(await SessionClosureNotice.load(), isNull);
    await tester.pumpWidget(const SizedBox.shrink());
    auth.dispose();
  });
}
