import 'dart:convert';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter/material.dart';
import '../screens/ticket_chat_screen.dart';
import '../screens/ticket_detail_screen.dart';
import '../models/ticket_model.dart';
import 'api_service.dart';

class NotificationService {
  static final NotificationService _instance = NotificationService._internal();
  factory NotificationService() => _instance;
  NotificationService._internal();

  final FirebaseMessaging _firebaseMessaging = FirebaseMessaging.instance;
  final FlutterLocalNotificationsPlugin _localNotifications =
      FlutterLocalNotificationsPlugin();

  bool _initialized = false;
  GlobalKey<NavigatorState>? _navigatorKey;
  RemoteMessage? _pendingMessage; // Mensaje pendiente de procesar
  String? _currentActiveTicketId; // ID del ticket actualmente en vista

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
    print('📬 ===== NOTIFICACIÓN RECIBIDA EN FOREGROUND =====');
    print('📬 Título: ${message.notification?.title}');
    print('📬 Cuerpo: ${message.notification?.body}');
    print('📬 Data: ${message.data}');
    print('📬 From: ${message.from}');
    print('📬 MessageId: ${message.messageId}');

    // Verificar si es un mensaje del ticket actualmente en vista
    final String? ticketId = message.data['ticketId'];
    if (ticketId != null && ticketId == _currentActiveTicketId) {
      print('🚫 Notificación suprimida: el usuario está viendo este ticket ($ticketId)');
      return; // No mostrar notificación si el usuario está en ese chat
    }

    RemoteNotification? notification = message.notification;
    AndroidNotification? android = message.notification?.android;

    // Mostrar notificación local
    if (notification != null && android != null) {
      print('✅ Mostrando notificación local...');
      _showLocalNotification(
        notification.title ?? 'Nuevo mensaje',
        notification.body ?? '',
        message.data,
      );
    } else {
      print('⚠️ No se pudo mostrar notificación: notification=$notification, android=$android');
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
  void _handleMessageOpenedApp(RemoteMessage message) {
    print('🔔 ===== NOTIFICACIÓN TOCADA =====');
    print('🔔 Data: ${message.data}');
    print('🔔 Type: ${message.data['type']}');
    print('🔔 Screen: ${message.data['screen']}');

    if (_navigatorKey?.currentContext == null) {
      print('⚠️ NavigatorKey no disponible aún, guardando mensaje pendiente...');
      _pendingMessage = message;
      return;
    }

    // Navegar según el tipo de notificación
    _navigateToScreen(message.data);
  }

  /// Procesar mensaje pendiente (llamar cuando la navegación esté lista)
  void processPendingMessage() {
    if (_pendingMessage != null && _navigatorKey?.currentContext != null) {
      print('✅ Procesando mensaje pendiente...');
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
    print('📌 Ticket activo establecido: $ticketId');
  }

  /// Limpiar el ticket activo (cuando se sale del chat)
  void clearActiveTicket() {
    print('📌 Ticket activo limpiado: $_currentActiveTicketId');
    _currentActiveTicketId = null;
  }

  /// Navegar a la pantalla correspondiente según los datos de la notificación
  void _navigateToScreen(Map<String, dynamic> data) async {
    if (_navigatorKey?.currentContext == null) return;

    final context = _navigatorKey!.currentContext!;
    final String? type = data['type'];
    final String? screen = data['screen'];
    final String? ticketId = data['ticketId'];
    final String? ticketEstado = data['ticketEstado'];

    if (ticketId == null) {
      print('⚠️ No hay ticketId en la notificación');
      return;
    }

    print('➡️ Navegando a ticket ID: $ticketId, screen: $screen, type: $type, estado: $ticketEstado');

    try {
      // Primero obtener los datos del ticket desde la API
      final api = ApiService();
      final tickets = await api.getAssignedTickets();
      final ticket = tickets.firstWhere(
        (t) => t['id'].toString() == ticketId,
        orElse: () => null,
      );

      if (ticket == null) {
        print('⚠️ Ticket no encontrado: $ticketId');
        return;
      }

      final ticketObj = Ticket.fromJson(ticket);

      // Determinar si el ticket está asignado al usuario actual
      final currentUser = await api.getCurrentUser();
      final currentUserId = currentUser['id'].toString();
      final isAssignedToMe = ticketObj.asignado?.id == currentUserId;

      // Navegar según el tipo de notificación y estado del ticket
      if (screen == 'ticket-chat' || type == 'new-comment') {
        // Navegar al chat del ticket (solo si está asignado al usuario)
        if (isAssignedToMe) {
          Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => TicketChatScreen(ticket: ticketObj),
            ),
          );
          print('✅ Navegación al chat del ticket completada');
        } else {
          // Si no está asignado, ir al detalle normal
          Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => TicketDetailScreen(ticket: ticketObj),
            ),
          );
          print('✅ Navegación a detalles del ticket (no asignado) completada');
        }
      } else if (type == 'new-ticket' || (ticketEstado == 'PENDIENTE' && ticketObj.asignado == null)) {
        // Ticket nuevo o disponible → navegar a detalle del ticket disponible
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => TicketDetailScreen(ticket: ticketObj),
          ),
        );
        print('✅ Navegación a detalle de ticket disponible completada');
      } else if (type == 'ticket-assigned' || type == 'ticket-reopened' || isAssignedToMe) {
        // Ticket asignado/reabierto o asignado al usuario → navegar al detalle con chat
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => TicketDetailScreen(ticket: ticketObj),
          ),
        );
        print('✅ Navegación a detalles del ticket asignado completada');
      } else {
        // Default: navegar al detalle normal
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => TicketDetailScreen(ticket: ticketObj),
          ),
        );
        print('✅ Navegación a detalles del ticket completada');
      }
    } catch (e) {
      print('❌ Error al navegar: $e');
    }
  }

  /// Manejar cuando se toca una notificación local
  void _onNotificationTapped(NotificationResponse response) {
    print('🔔 Notificación local tocada: ${response.payload}');

    if (_navigatorKey?.currentContext == null) {
      print('⚠️ NavigatorKey no disponible aún');
      return;
    }

    // Parsear el payload JSON y navegar
    if (response.payload != null) {
      try {
        final Map<String, dynamic> data = jsonDecode(response.payload!);
        print('📦 Payload parseado: $data');

        // Navegar a la pantalla correspondiente
        _navigateToScreen(data);
      } catch (e) {
        print('❌ Error al parsear payload: $e');
      }
    }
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
