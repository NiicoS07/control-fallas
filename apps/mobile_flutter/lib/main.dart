import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'firebase_options.dart';
import 'providers/auth_provider.dart';
import 'providers/theme_provider.dart';
import 'providers/tickets_provider.dart';
import 'providers/accessibility_provider.dart';
import 'screens/login_screen.dart';
import 'screens/home_screen.dart';
import 'package:flutter/services.dart';
import 'package:flutter/scheduler.dart';
import 'theme/app_theme.dart';
import 'services/notification_service.dart';

// NavigatorKey global para navegación desde notificaciones
final GlobalKey<NavigatorState> navigatorKey = GlobalKey<NavigatorState>();

/// Handler de mensajes en background
@pragma('vm:entry-point')
Future<void> _firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  await Firebase.initializeApp(options: DefaultFirebaseOptions.currentPlatform);
  // Notificación recibida en background
}

void main() async {
  // Asegurar que los widgets estén inicializados
  WidgetsFlutterBinding.ensureInitialized();

  // Inicializar Firebase
  try {
    await Firebase.initializeApp(
      options: DefaultFirebaseOptions.currentPlatform,
    );

    // Configurar handler de background messages
    FirebaseMessaging.onBackgroundMessage(_firebaseMessagingBackgroundHandler);

    // Inicializar servicio de notificaciones con navigatorKey
    await NotificationService().initialize(navigatorKey);
  } catch (e) {
    // Continuar sin notificaciones si falla
  }

  // Configurar la orientación a solo vertical
  SystemChrome.setPreferredOrientations([
    DeviceOrientation.portraitUp,
    DeviceOrientation.portraitDown,
  ]);

  // Habilitar modo edge-to-edge para mejor rendimiento visual
  SystemChrome.setEnabledSystemUIMode(
    SystemUiMode.edgeToEdge,
  );

  runApp(const MyApp());
}

class MyApp extends StatelessWidget {
  const MyApp({Key? key}) : super(key: key);

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        ChangeNotifierProvider(create: (_) => AuthProvider()),
        ChangeNotifierProvider(create: (_) => ThemeProvider()),
        ChangeNotifierProvider(create: (_) => TicketsProvider()),
        ChangeNotifierProvider(create: (_) => AccessibilityProvider()),
      ],
      child: Consumer2<ThemeProvider, AccessibilityProvider>(
        builder: (context, themeProvider, accessibilityProvider, _) {
          return MaterialApp(
            title: 'Control de Fallas',
            debugShowCheckedModeBanner: false,
            navigatorKey: navigatorKey,
            theme: AppTheme.getLightTheme(accessibilityProvider.minButtonHeight),
            darkTheme: AppTheme.getDarkTheme(accessibilityProvider.minButtonHeight),
            themeMode: themeProvider.mode,
            home: const SplashScreen(),
            builder: (context, child) {
              // Aplicar textScale globalmente
              return MediaQuery(
                data: MediaQuery.of(context).copyWith(
                  textScaler: TextScaler.linear(accessibilityProvider.textScale),
                ),
                child: child!,
              );
            },
          );
        },
      ),
    );
  }
}

class SplashScreen extends StatefulWidget {
  const SplashScreen({Key? key}) : super(key: key);

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> {
  @override
  void initState() {
    super.initState();
    _checkAuth();
  }

  Future<void> _checkAuth() async {
    final authProvider = Provider.of<AuthProvider>(context, listen: false);
    final accessibilityProvider = Provider.of<AccessibilityProvider>(context, listen: false);

    // Inicializar preferencias de accesibilidad
    await accessibilityProvider.initialize();

    final isAuthenticated = await authProvider.checkAuth();

    // Si hay notificación pendiente, no esperar el splash
    final hasPendingNotification = NotificationService().hasPendingMessage();

    if (!hasPendingNotification) {
      // Esperar un poco para mostrar el splash screen
      await Future.delayed(const Duration(seconds: 1));
    }

    if (mounted) {
      Navigator.of(context).pushReplacement(
        MaterialPageRoute(
          builder: (_) =>
              isAuthenticated ? const HomeScreen() : const LoginScreen(),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final palette = Theme.of(context).extension<AppColorPalette>();

    // Fallback colors si palette no está disponible
    final bgColor = palette?.background ?? (isDark ? const Color(0xFF09090B) : const Color(0xFFFFFFFF));
    final primaryColor = palette?.primary ?? const Color(0xFFDC2626);
    final foregroundColor = palette?.foreground ?? (isDark ? const Color(0xFFFAFAFA) : const Color(0xFF09090B));
    final mutedForeground = palette?.mutedForeground ?? (isDark ? const Color(0xFFA1A1AA) : const Color(0xFF71717A));

    return Scaffold(
      backgroundColor: bgColor,
      body: Center(
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Container(
              padding: const EdgeInsets.all(24),
              decoration: BoxDecoration(
                color: primaryColor.withOpacity(0.1),
                shape: BoxShape.circle,
              ),
              child: Icon(
                Icons.build_circle,
                size: 80,
                color: primaryColor,
              ),
            ),
            const SizedBox(height: 24),
            Text(
              'Control de Fallas',
              style: TextStyle(
                fontSize: 32,
                fontWeight: FontWeight.bold,
                color: foregroundColor,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              'Sistema de Soporte Técnico',
              style: TextStyle(
                fontSize: 16,
                color: mutedForeground,
              ),
            ),
            const SizedBox(height: 48),
            SizedBox(
              width: 40,
              height: 40,
              child: CircularProgressIndicator(
                strokeWidth: 3,
                valueColor: AlwaysStoppedAnimation<Color>(primaryColor),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
