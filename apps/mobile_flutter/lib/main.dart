import 'package:flutter/foundation.dart' show defaultTargetPlatform, kIsWeb, TargetPlatform;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'firebase_options.dart';
import 'providers/auth_provider.dart';
import 'providers/theme_provider.dart';
import 'providers/tickets_provider.dart';
import 'providers/accessibility_provider.dart';
import 'providers/branding_provider.dart';
import 'screens/login_screen.dart';
import 'screens/home_screen.dart';
import 'screens/offline_screen.dart';
import 'package:flutter/services.dart';
import 'theme/app_theme.dart';
import 'services/notification_service.dart';
import 'services/realtime_service.dart';
import 'services/server_config.dart';
import 'widgets/brand_logo.dart';
import 'widgets/fps_overlay.dart';

// NavigatorKey global para navegación desde notificaciones
final GlobalKey<NavigatorState> navigatorKey = GlobalKey<NavigatorState>();

/// Handler de mensajes en background
@pragma('vm:entry-point')
Future<void> _firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  await Firebase.initializeApp(options: DefaultFirebaseOptions.currentPlatform);
  await handleFirebaseBackgroundMessage(message);
}

void main() async {
  // Asegurar que los widgets estén inicializados
  WidgetsFlutterBinding.ensureInitialized();
  await ServerConfig.load();
  await RealtimeService.instance.initialize();

  // iOS no tiene Firebase configurado (appId de relleno y sin APNs en cuenta
  // gratuita): inicializarlo ahí cierra la app al arrancar.
  final firebaseDisponible =
      kIsWeb || defaultTargetPlatform != TargetPlatform.iOS;

  // Inicializar Firebase
  try {
    if (!firebaseDisponible) throw UnsupportedError('Firebase no disponible');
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
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);

  runApp(const MyApp());
}

class MyApp extends StatelessWidget {
  const MyApp({Key? key}) : super(key: key);

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        // BrandingProvider primero: AuthProvider lo lee via context.read
        // en su propio create callback para inyectarlo (ticket 8).
        ChangeNotifierProvider(create: (_) => BrandingProvider()),
        ChangeNotifierProvider(
          create: (context) => AuthProvider(
            brandingProvider: context.read<BrandingProvider>(),
          ),
        ),
        ChangeNotifierProvider(create: (_) => ThemeProvider()),
        ChangeNotifierProvider(create: (_) => TicketsProvider(), lazy: false),
        ChangeNotifierProvider(create: (_) => AccessibilityProvider()),
      ],
      child: Consumer2<ThemeProvider, AccessibilityProvider>(
        builder: (context, themeProvider, accessibilityProvider, _) {
          return MaterialApp(
            title: 'Control de Fallas',
            debugShowCheckedModeBanner: false,
            navigatorKey: navigatorKey,
            theme: AppTheme.getLightTheme(
              accessibilityProvider.minButtonHeight,
            ),
            darkTheme: AppTheme.getDarkTheme(
              accessibilityProvider.minButtonHeight,
            ),
            themeMode: themeProvider.mode,
            home: const _AuthGate(),
            builder: (context, child) {
              // Aplicar textScale globalmente
              return MediaQuery(
                data: MediaQuery.of(context).copyWith(
                  textScaler: TextScaler.linear(
                    accessibilityProvider.textScale,
                  ),
                ),
                child: FpsOverlay(child: child!),
              );
            },
          );
        },
      ),
    );
  }
}

/// Raíz reactiva del Navigator. `MaterialApp.home` sólo fija la ruta inicial
/// una vez: por eso el enrutamiento por sesión debe vivir dentro de un único
/// widget de contenido fijo, no reconstruyendo MaterialApp con una key.
class _AuthGate extends StatefulWidget {
  const _AuthGate();

  @override
  State<_AuthGate> createState() => _AuthGateState();
}

class _AuthGateState extends State<_AuthGate> {
  int? _lastEpoch;
  bool? _lastAuthenticated;

  @override
  Widget build(BuildContext context) {
    final authProvider = context.watch<AuthProvider>();

    // Ante logout/revocación (o cambio de sesión) hay que descartar
    // cualquier pantalla apilada (detalle de ticket, chat, mapa, etc.)
    // y no sólo cambiar el contenido de la ruta raíz.
    final shouldReset =
        authProvider.sessionChecked &&
        (_lastAuthenticated == true && !authProvider.isAuthenticated ||
            (_lastEpoch != null && _lastEpoch != authProvider.sessionEpoch));
    _lastAuthenticated = authProvider.isAuthenticated;
    _lastEpoch = authProvider.sessionEpoch;
    if (shouldReset) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        navigatorKey.currentState?.popUntil((route) => route.isFirst);
      });
    }

    if (!authProvider.sessionChecked) return const SplashScreen();
    if (authProvider.hasConnectionError) return const OfflineScreen();
    return authProvider.isAuthenticated
        ? const HomeScreen()
        : const LoginScreen();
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
    final accessibilityProvider = Provider.of<AccessibilityProvider>(
      context,
      listen: false,
    );
    final brandingProvider = Provider.of<BrandingProvider>(
      context,
      listen: false,
    );

    // Inicializar preferencias de accesibilidad
    try {
      await accessibilityProvider.initialize().timeout(
        const Duration(seconds: 5),
      );
    } catch (_) {
      // Prefer defaults over trapping the user on the splash screen when the
      // platform preferences channel is temporarily unavailable.
    }

    // Cargar el snapshot de branding persistido (ticket 8) antes de
    // checkAuth, para que si hay sesión activa el refresh en checkAuth()
    // ya tenga un ETag cacheado y, si no la hay, la pantalla de login
    // pinte con el último branding conocido en vez del genérico.
    try {
      await brandingProvider.initialize().timeout(const Duration(seconds: 5));
    } catch (_) {
      // Se queda con el fallback genérico si SharedPreferences no responde.
    }

    await authProvider.checkAuth();

    // Si hay notificación pendiente, no esperar el splash
    final hasPendingNotification = NotificationService().hasPendingMessage();

    if (!hasPendingNotification) {
      // Esperar un poco para mostrar el splash screen
      await Future.delayed(const Duration(seconds: 1));
    }

    // El AuthProvider reconstruye el root autenticado y descarta rutas sensibles.
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final palette = Theme.of(context).extension<AppColorPalette>();
    // Ticket 8: el color de marca de la institución pisa el primary
    // genérico del tema una vez que hay un snapshot descargado; el resto
    // de la paleta (fondo, texto) sigue viniendo del tema claro/oscuro.
    final branding = context.watch<BrandingProvider>().snapshot;

    // Fallback colors si palette no está disponible
    final bgColor =
        palette?.background ??
        (isDark ? const Color(0xFF09090B) : const Color(0xFFFFFFFF));
    final primaryColor = branding.primaryColor;
    final foregroundColor =
        palette?.foreground ??
        (isDark ? const Color(0xFFFAFAFA) : const Color(0xFF09090B));
    final mutedForeground =
        palette?.mutedForeground ??
        (isDark ? const Color(0xFFA1A1AA) : const Color(0xFF71717A));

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
              child: BrandLogo(
                logoUrl: branding.logoUrl,
                size: 80,
                fallbackColor: primaryColor,
              ),
            ),
            const SizedBox(height: 24),
            Text(
              branding.displayName,
              style: TextStyle(
                fontSize: 32,
                fontWeight: FontWeight.bold,
                color: foregroundColor,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              'Sistema de Soporte Técnico',
              style: TextStyle(fontSize: 16, color: mutedForeground),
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

