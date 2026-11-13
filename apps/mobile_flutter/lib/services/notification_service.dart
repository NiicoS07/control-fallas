import 'dart:convert';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter/material.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';
import '../screens/ticket_chat_screen.dart';
import '../screens/ticket_detail_screen.dart';
import '../screens/mantencion_detail_screen.dart';
import '../models/ticket_model.dart';
import '../theme/app_theme.dart';
import 'api_service.dart';
import 'realtime_service.dart';

class NotificationService {
  static final NotificationService _instance = NotificationService._internal();
  factory NotificationService() => _instance;
  NotificationService._internal();

  // Lazy: en iOS sin Firebase configurado, acceder a la instancia lanza error.
  FirebaseMessaging get _firebaseMessaging => FirebaseMessaging.instance;
  final FlutterLocalNotificationsPlugin _localNotifications =
      FlutterLocalNotificationsPlugin();

  bool _initialized = false;
  GlobalKey<NavigatorState>? _navigatorKey;
  RemoteMessage? _pendingMessage; // Mensaje pendiente de procesar
  String? _currentActiveTicketId; // ID del ticket actualmente en vista

  // Callback para cuando llega un nuevo ticket
  void Function()? _onNewTicketCallback;
  void Function(Ticket ticket)? _onTicketNavigationCallback;

  /// Inicializar notificaciones
  Future<void> initialize(GlobalKey<NavigatorState> navigatorKey) async {
    _navigatorKey = navigatorKey;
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
      // Configurar local notifications
      await _initializeLocalNotifications();

      // Obtener FCM token
      final token = await _firebaseMessaging.getToken();
      if (token != null)
        await ApiService().registerOrRenewPushDevice(refreshedToken: token);

      // Escuchar cuando cambia el token
      _firebaseMessaging.onTokenRefresh.listen(
        (newToken) =>
            ApiService().registerOrRenewPushDevice(refreshedToken: newToken),
      );

      // Manejar mensajes cuando la app está en foreground
      FirebaseMessaging.onMessage.listen(_handleForegroundMessage);

      // Manejar cuando el usuario toca una notificación (app en background)
      FirebaseMessaging.onMessageOpenedApp.listen(_handleMessageOpenedApp);

      // Verificar si la app se abrió desde una notificación
      RemoteMessage? initialMessage = await _firebaseMessaging
          .getInitialMessage();
      if (initialMessage != null) {
        await _handleMessageOpenedApp(initialMessage);
      }

      _initialized = true;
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
  Future<void> _handleForegroundMessage(RemoteMessage message) async {
    final accepted = await RealtimeService.instance.ingestPushData(
      message.data,
    );
    if (!accepted) return;
    // Verificar si es un mensaje del ticket actualmente en vista
    final String? ticketId = message.data['ticketId'];
    if (ticketId != null && ticketId == _currentActiveTicketId) {
      return; // No mostrar notificación si el usuario está en ese chat
    }

    await _showLocalNotification(
      message.data['title'] ?? 'Control de Fallas',
      message.data['body'] ??
          'Hay novedades disponibles. Toca para actualizar.',
      message.data,
    );

    // Disparar callback si es un nuevo ticket
    final String? type = message.data['type'];
    if (type == 'new-ticket' && _onNewTicketCallback != null) {
      _onNewTicketCallback!();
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

    // Convertir data a JSON para poder parsearlo después
    final String payloadJson = jsonEncode(data);

    await _localNotifications.show(
      DateTime.now().millisecond,
      title,
      body,
      platformDetails,
      payload: payloadJson,
    );
  }

  /// Manejar cuando se toca una notificación
  Future<void> _handleMessageOpenedApp(RemoteMessage message) async {
    if (_navigatorKey?.currentContext == null) {
      _pendingMessage = message;
      return;
    }
    await RealtimeService.instance.ingestPushData(message.data);

    // Disparar callback si es un nuevo ticket
    final String? type = message.data['type'];
    if (type == 'new-ticket' && _onNewTicketCallback != null) {
      _onNewTicketCallback!();
    }

    // Navegar según el tipo de notificación
    _navigateToScreen(message.data);
  }

  /// Procesar mensaje pendiente (llamar cuando la navegación esté lista)
  Future<void> processPendingMessage() async {
    if (_pendingMessage != null && _navigatorKey?.currentContext != null) {
      await RealtimeService.instance.ingestPushData(_pendingMessage!.data);
      _navigateToScreen(_pendingMessage!.data);
      _pendingMessage = null;
    }
  }

  /// Verificar si hay mensaje pendiente
  bool hasPendingMessage() {
    return _pendingMessage != null;
  }

  /// Establecer el ticket actualmente en vista (para no mostrar notificaciones de ese ticket)
  void setActiveTicket(String ticketId) {
    _currentActiveTicketId = ticketId;
  }

  /// Limpiar el ticket activo (cuando se sale del chat)
  void clearActiveTicket() {
    _currentActiveTicketId = null;
  }

  void setTicketNavigationCallback(void Function(Ticket ticket) callback) {
    _onTicketNavigationCallback = callback;
  }

  void clearTicketNavigationCallback() {
    _onTicketNavigationCallback = null;
  }

  /// Registrar callback para cuando llega un nuevo ticket
  void setOnNewTicketCallback(void Function() callback) {
    _onNewTicketCallback = callback;
  }

  /// Limpiar callback de nuevo ticket
  void clearOnNewTicketCallback() {
    _onNewTicketCallback = null;
  }

  /// Navegar a la pantalla correspondiente según los datos de la notificación
  void _navigateToScreen(Map<String, dynamic> data) async {
    if (_navigatorKey?.currentContext == null) return;

    final context = _navigatorKey!.currentContext!;
    final palette = context.palette;
    final String? type = data['type'];
    final String? screen = data['screen'];
    final String? ticketId = data['ticketId'];
    final String? ticketEstado = data['ticketEstado'];

    if (ticketId == null) return;

    // Mostrar spinner de carga
    showDialog(
      context: context,
      barrierDismissible: false,
      builder: (context) => Center(
        child: SpinKitRing(color: palette.primary, size: 50.0, lineWidth: 3),
      ),
    );

    try {
      // Primero obtener los datos del ticket desde la API
      final api = ApiService();
      final tickets = await api.getAssignedTickets();
      final ticket = tickets.firstWhere(
        (t) => t['id'].toString() == ticketId,
        orElse: () => null,
      );

      if (ticket == null) {
        // Cerrar loading y salir
        if (context.mounted) {
          Navigator.of(context).pop();
        }
        return;
      }

      final ticketObj = Ticket.fromJson(ticket);
      _onTicketNavigationCallback?.call(ticketObj);

      // Determinar si el ticket está asignado al usuario actual
      final currentUser = await api.getCurrentUser();
      final currentUserId = currentUser['id'].toString();
      final isAssignedToMe = ticketObj.asignado?.id == currentUserId;

      // Cerrar el loading
      if (context.mounted) {
        Navigator.of(context).pop();
      }

      // Una mantención programada abre el detalle propio de su flujo.
      if (ticketObj.mantencionProgramada) {
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => MantencionDetailScreen(ticket: ticketObj),
          ),
        );
        return;
      }

      // Navegar según el tipo de notificación y estado del ticket
      if (screen == 'ticket-chat' || type == 'new-comment') {
        // Navegar al chat del ticket (solo si está asignado al usuario)
        if (isAssignedToMe) {
          Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => TicketChatScreen(ticket: ticketObj),
            ),
          );
        } else {
          // Si no está asignado, ir al detalle normal
          Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => TicketDetailScreen(ticket: ticketObj),
            ),
          );
        }
      } else if (type == 'new-ticket' ||
          (ticketEstado == 'PENDIENTE' && ticketObj.asignado == null)) {
        // Ticket nuevo o disponible → navegar a detalle del ticket disponible
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => TicketDetailScreen(ticket: ticketObj),
          ),
        );
      } else if (type == 'ticket-assigned' ||
          type == 'ticket-reopened' ||
          isAssignedToMe) {
        // Ticket asignado/reabierto o asignado al usuario → navegar al detalle con chat
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => TicketDetailScreen(ticket: ticketObj),
          ),
        );
      } else {
        // Default: navegar al detalle normal
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => TicketDetailScreen(ticket: ticketObj),
          ),
        );
      }
    } catch (e) {
      // Cerrar loading en caso de error
      if (context.mounted) {
        Navigator.of(context).pop();
      }
      // Error al navegar desde notificación (silencioso)
    }
  }

  /// Manejar cuando se toca una notificación local
  void _onNotificationTapped(NotificationResponse response) {
    if (_navigatorKey?.currentContext == null) return;

    // Parsear el payload JSON y navegar
    if (response.payload != null) {
      try {
        final Map<String, dynamic> data = jsonDecode(response.payload!);
        // Navegar a la pantalla correspondiente
        _navigateToScreen(data);
      } catch (e) {
        // Error al parsear payload de notificación
      }
    }
  }

  /// Obtener el token FCM actual
  Future<String?> getToken() async {
    return await _firebaseMessaging.getToken();
  }
}

/// Handler para mensajes en background (debe ser función top-level)
@pragma('vm:entry-point')
Future<void> firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  await handleFirebaseBackgroundMessage(message);
}

@pragma('vm:entry-point')
Future<void> handleFirebaseBackgroundMessage(RemoteMessage message) async {
  final accepted = await RealtimeService.instance.recordPushFromBackground(
    message.data,
  );
  if (!accepted) return;
  final notifications = FlutterLocalNotificationsPlugin();
  const initialization = InitializationSettings(
    android: AndroidInitializationSettings('@mipmap/ic_launcher'),
    iOS: DarwinInitializationSettings(),
  );
  await notifications.initialize(initialization);
  const details = NotificationDetails(
    android: AndroidNotificationDetails(
      'default_channel',
      'Notificaciones Generales',
      channelDescription: 'Notificaciones de la app',
      importance: Importance.max,
      priority: Priority.high,
    ),
    iOS: DarwinNotificationDetails(),
  );
  await notifications.show(
    message.data['eventId'].hashCode,
    'Control de Fallas',
    'Hay novedades disponibles. Toca para actualizar.',
    details,
    payload: jsonEncode(message.data),
  );
}
