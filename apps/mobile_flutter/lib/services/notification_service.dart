import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

class NotificationService {
  static final NotificationService _instance = NotificationService._internal();
  factory NotificationService() => _instance;
  NotificationService._internal();

  final FirebaseMessaging _firebaseMessaging = FirebaseMessaging.instance;
  final FlutterLocalNotificationsPlugin _localNotifications =
      FlutterLocalNotificationsPlugin();

  bool _initialized = false;

  /// Inicializar notificaciones
  Future<void> initialize() async {
    if (_initialized) return;

    // Solicitar permisos
    NotificationSettings settings = await _firebaseMessaging.requestPermission(
      alert: true,
      announcement: false,
      badge: true,
      carPlay: false,
      criticalAlert: false,
      provisional: false,
      sound: true,
    );

    if (settings.authorizationStatus == AuthorizationStatus.authorized) {
      print('✅ Permisos de notificaciones otorgados');

      // Configurar local notifications
      await _initializeLocalNotifications();

      // Obtener FCM token
      String? token = await _firebaseMessaging.getToken();
      print('📱 FCM Token: $token');

      // Escuchar cuando cambia el token
      _firebaseMessaging.onTokenRefresh.listen((newToken) {
        print('🔄 FCM Token actualizado: $newToken');
        // TODO: Enviar el token al backend para guardarlo
      });

      // Manejar mensajes cuando la app está en foreground
      FirebaseMessaging.onMessage.listen(_handleForegroundMessage);

      // Manejar cuando el usuario toca una notificación (app en background)
      FirebaseMessaging.onMessageOpenedApp.listen(_handleMessageOpenedApp);

      // Verificar si la app se abrió desde una notificación
      RemoteMessage? initialMessage =
          await _firebaseMessaging.getInitialMessage();
      if (initialMessage != null) {
        _handleMessageOpenedApp(initialMessage);
      }

      _initialized = true;
    } else {
      print('❌ Permisos de notificaciones denegados');
    }
  }

  /// Configurar notificaciones locales
  Future<void> _initializeLocalNotifications() async {
    const AndroidInitializationSettings initializationSettingsAndroid =
        AndroidInitializationSettings('@mipmap/ic_launcher');

    const DarwinInitializationSettings initializationSettingsDarwin =
        DarwinInitializationSettings(
      requestSoundPermission: true,
      requestBadgePermission: true,
      requestAlertPermission: true,
    );

    const InitializationSettings initializationSettings =
        InitializationSettings(
      android: initializationSettingsAndroid,
      iOS: initializationSettingsDarwin,
    );

    await _localNotifications.initialize(
      initializationSettings,
      onDidReceiveNotificationResponse: _onNotificationTapped,
    );
  }

  /// Manejar mensajes en foreground
  void _handleForegroundMessage(RemoteMessage message) {
    print('📬 Mensaje recibido en foreground: ${message.notification?.title}');

    RemoteNotification? notification = message.notification;
    AndroidNotification? android = message.notification?.android;

    // Mostrar notificación local
    if (notification != null && android != null) {
      _showLocalNotification(
        notification.title ?? 'Nuevo mensaje',
        notification.body ?? '',
        message.data,
      );
    }
  }

  /// Mostrar notificación local
  Future<void> _showLocalNotification(
    String title,
    String body,
    Map<String, dynamic> data,
  ) async {
    const AndroidNotificationDetails androidDetails =
        AndroidNotificationDetails(
      'default_channel',
      'Notificaciones Generales',
      channelDescription: 'Notificaciones de la app',
      importance: Importance.max,
      priority: Priority.high,
      showWhen: true,
    );

    const DarwinNotificationDetails iOSDetails = DarwinNotificationDetails();

    const NotificationDetails platformDetails = NotificationDetails(
      android: androidDetails,
      iOS: iOSDetails,
    );

    await _localNotifications.show(
      DateTime.now().millisecond,
      title,
      body,
      platformDetails,
      payload: data.toString(),
    );
  }

  /// Manejar cuando se toca una notificación
  void _handleMessageOpenedApp(RemoteMessage message) {
    print('🔔 Notificación tocada: ${message.data}');

    // TODO: Navegar a la pantalla correspondiente
    // Por ejemplo, si el mensaje contiene ticketId, navegar al chat del ticket
    if (message.data.containsKey('ticketId')) {
      int ticketId = int.parse(message.data['ticketId'].toString());
      print('➡️ Navegar al ticket: $ticketId');
      // Aquí deberías usar un NavigatorKey global para navegar
    }
  }

  /// Manejar cuando se toca una notificación local
  void _onNotificationTapped(NotificationResponse response) {
    print('🔔 Notificación local tocada: ${response.payload}');
    // TODO: Similar a _handleMessageOpenedApp
  }

  /// Obtener el token FCM actual
  Future<String?> getToken() async {
    return await _firebaseMessaging.getToken();
  }

  /// Suscribirse a un topic
  Future<void> subscribeToTopic(String topic) async {
    await _firebaseMessaging.subscribeToTopic(topic);
    print('✅ Suscrito al topic: $topic');
  }

  /// Desuscribirse de un topic
  Future<void> unsubscribeFromTopic(String topic) async {
    await _firebaseMessaging.unsubscribeFromTopic(topic);
    print('❌ Desuscrito del topic: $topic');
  }
}

/// Handler para mensajes en background (debe ser función top-level)
@pragma('vm:entry-point')
Future<void> firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  print('📬 Mensaje recibido en background: ${message.notification?.title}');
}
