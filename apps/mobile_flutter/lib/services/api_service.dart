import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class ApiService {
  static const String baseUrl = 'https://control-fallas.vercel.app/api';
  final FlutterSecureStorage _storage = const FlutterSecureStorage();

  // Obtener token almacenado
  Future<String?> getToken() async {
    return await _storage.read(key: 'auth_token');
  }

  // Guardar token
  Future<void> saveToken(String token) async {
    await _storage.write(key: 'auth_token', value: token);
  }

  // Guardar información del usuario
  Future<void> saveUserInfo(Map<String, dynamic> user) async {
    await _storage.write(key: 'user_info', value: jsonEncode(user));
  }

  // Obtener información del usuario guardada
  Future<Map<String, dynamic>?> getUserInfo() async {
    final userJson = await _storage.read(key: 'user_info');
    if (userJson != null) {
      return jsonDecode(userJson);
    }
    return null;
  }

  // Eliminar token (logout)
  Future<void> deleteToken() async {
    await _storage.delete(key: 'auth_token');
    await _storage.delete(key: 'user_info');
  }

  // Headers con autenticación
  Future<Map<String, String>> _getHeaders() async {
    final token = await getToken();
    return {
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token',
    };
  }

  // Login
  Future<Map<String, dynamic>> login(String email, String password) async {
    try {
      final response = await http.post(
        Uri.parse('$baseUrl/auth/custom-login'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'email': email,
          'password': password,
        }),
      );

      if (response.statusCode == 200) {
        final data = jsonDecode(response.body);

        // Guardar el sessionToken como token de autenticación
        if (data['sessionToken'] != null) {
          await saveToken(data['sessionToken']);
        }

        // Guardar información del usuario
        if (data['user'] != null) {
          await saveUserInfo(data['user']);
          print('✅ Usuario guardado: ${data['user']}');
        }

        return data;
      } else {
        final errorData = jsonDecode(response.body);
        throw Exception(errorData['error'] ?? 'Error de autenticación: ${response.statusCode}');
      }
    } catch (e) {
      throw Exception('Error al iniciar sesión: $e');
    }
  }

  // Obtener información del usuario actual
  Future<Map<String, dynamic>> getCurrentUser() async {
    try {
      final token = await getToken();
      if (token == null) {
        throw Exception('No hay token de autenticación');
      }

      // Obtener información del usuario guardada durante el login
      final userInfo = await getUserInfo();
      if (userInfo != null) {
        print('✅ getCurrentUser: ID del usuario = ${userInfo['id']}');
        return userInfo;
      }

      // Fallback: si no hay info guardada, lanzar error
      throw Exception('No hay información del usuario guardada');
    } catch (e) {
      throw Exception('Error al obtener usuario: $e');
    }
  }

  // Obtener tickets asignados al usuario
  Future<List<dynamic>> getAssignedTickets() async {
    try {
      // Obtener todos los tickets sin filtro de asignación
      // El backend retorna todos los tickets, podemos filtrar por estado
      final response = await http.get(
        Uri.parse('$baseUrl/tickets'),
        headers: await _getHeaders(),
      );

      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      } else {
        throw Exception('Error al obtener tickets: ${response.statusCode}');
      }
    } catch (e) {
      throw Exception('Error al obtener tickets: $e');
    }
  }

  // Obtener detalles de un equipo por ID
  Future<Map<String, dynamic>> getEquipmentById(int id) async {
    try {
      final response = await http.get(
        Uri.parse('$baseUrl/equipos_api/$id'),
        headers: await _getHeaders(),
      );

      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      } else {
        throw Exception('Error al obtener equipo: ${response.statusCode}');
      }
    } catch (e) {
      throw Exception('Error al obtener equipo: $e');
    }
  }

  // Obtener detalles de un equipo por código QR
  Future<Map<String, dynamic>> getEquipmentByQR(String qrCode) async {
    try {
      // Codificar el QR para la URL
      final encodedQR = Uri.encodeComponent(qrCode);
      final url = '$baseUrl/equipos_api/qr/$encodedQR';

      print('🌐 Llamando a: $url');

      final response = await http.get(
        Uri.parse(url),
        headers: await _getHeaders(),
      );

      print('📡 Status code: ${response.statusCode}');
      print('📡 Response body: ${response.body.substring(0, response.body.length > 200 ? 200 : response.body.length)}');

      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      } else {
        // Si no es JSON, mostrar el error HTML truncado
        String errorMsg = 'Error al obtener equipo: ${response.statusCode}';
        try {
          final errorData = jsonDecode(response.body);
          errorMsg = errorData['error'] ?? errorMsg;
        } catch (e) {
          // No es JSON, probablemente HTML
          errorMsg = 'El servidor retornó HTML (error 404 o 500). Código: ${response.statusCode}';
        }
        throw Exception(errorMsg);
      }
    } catch (e) {
      throw Exception('Error al obtener equipo: $e');
    }
  }

  // Actualizar estado de un ticket
  Future<Map<String, dynamic>> updateTicketStatus(
    String ticketId,
    String newStatus,
  ) async {
    try {
      final response = await http.patch(
        Uri.parse('$baseUrl/tickets/$ticketId/status'),
        headers: await _getHeaders(),
        body: jsonEncode({'status': newStatus}),
      );

      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      } else {
        throw Exception(
            'Error al actualizar estado: ${response.statusCode}');
      }
    } catch (e) {
      throw Exception('Error al actualizar estado: $e');
    }
  }

  // Agregar comentario a un ticket
  Future<Map<String, dynamic>> addComment(
    String ticketId,
    String mensaje,
  ) async {
    try {
      final response = await http.post(
        Uri.parse('$baseUrl/tickets/$ticketId/comentarios'),
        headers: await _getHeaders(),
        body: jsonEncode({'mensaje': mensaje}),
      );

      if (response.statusCode == 200 || response.statusCode == 201) {
        return jsonDecode(response.body);
      } else {
        final errorData = jsonDecode(response.body);
        throw Exception(errorData['error'] ?? 'Error al agregar comentario: ${response.statusCode}');
      }
    } catch (e) {
      throw Exception('Error al agregar comentario: $e');
    }
  }

  // Asignar ticket a un técnico (tomar ticket)
  Future<Map<String, dynamic>> asignarTicket(String ticketId) async {
    try {
      final response = await http.patch(
        Uri.parse('$baseUrl/tickets/$ticketId/asignar'),
        headers: await _getHeaders(),
      );

      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      } else {
        final errorData = jsonDecode(response.body);
        throw Exception(errorData['error'] ?? 'Error al asignar ticket: ${response.statusCode}');
      }
    } catch (e) {
      throw Exception('Error al asignar ticket: $e');
    }
  }

  // Liberar ticket (quitar asignación)
  Future<Map<String, dynamic>> liberarTicket(String ticketId) async {
    try {
      final response = await http.patch(
        Uri.parse('$baseUrl/tickets/$ticketId/liberar'),
        headers: await _getHeaders(),
      );

      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      } else {
        final errorData = jsonDecode(response.body);
        throw Exception(errorData['error'] ?? 'Error al liberar ticket: ${response.statusCode}');
      }
    } catch (e) {
      throw Exception('Error al liberar ticket: $e');
    }
  }

  // Cerrar ticket con comentario opcional
  Future<Map<String, dynamic>> closeTicket(String ticketId, {String? comentario}) async {
    try {
      final url = '$baseUrl/tickets/$ticketId/close';
      final headers = await _getHeaders();
      final bodyData = {
        if (comentario != null && comentario.isNotEmpty) 'comentario': comentario,
      };

      print('🌐 Llamando a closeTicket:');
      print('  URL: $url');
      print('  Ticket ID: $ticketId');
      print('  Headers: $headers');
      print('  Body: ${jsonEncode(bodyData)}');

      final response = await http.post(
        Uri.parse(url),
        headers: headers,
        body: jsonEncode(bodyData),
      );

      print('📡 Response Status: ${response.statusCode}');
      print('📡 Response Body: ${response.body}');

      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      } else {
        String errorMsg = 'Error al cerrar ticket: ${response.statusCode}';
        try {
          final errorData = jsonDecode(response.body);
          errorMsg = errorData['error'] ?? errorData['message'] ?? errorMsg;
        } catch (e) {
          errorMsg = 'Error ${response.statusCode}: ${response.body}';
        }
        throw Exception(errorMsg);
      }
    } catch (e) {
      print('❌ Error en closeTicket: $e');
      throw Exception('Error al cerrar ticket: $e');
    }
  }

  // Obtener laboratorio con layout
  Future<Map<String, dynamic>> getLaboratorioById(int id) async {
    try {
      final response = await http.get(
        Uri.parse('$baseUrl/laboratorios/$id'),
        headers: await _getHeaders(),
      );

      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      } else {
        throw Exception('Error al obtener laboratorio: ${response.statusCode}');
      }
    } catch (e) {
      throw Exception('Error al obtener laboratorio: $e');
    }
  }

  // Obtener todos los pisos
  Future<List<dynamic>> getFloors() async {
    try {
      final response = await http.get(
        Uri.parse('$baseUrl/pisos'),
        headers: await _getHeaders(),
      );

      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      } else {
        throw Exception('Error al obtener pisos: ${response.statusCode}');
      }
    } catch (e) {
      throw Exception('Error al obtener pisos: $e');
    }
  }

  // Actualizar estado de equipo
  Future<Map<String, dynamic>> updateEquipmentStatus(
    int equipoId,
    String newStatus,
  ) async {
    try {
      final url = '$baseUrl/equipos_api/$equipoId/status';
      final token = await getToken();

      print('🌐 Llamando a updateEquipmentStatus: $url');
      print('📦 Estado nuevo: $newStatus');
      print('🔑 Token existe: ${token != null}, length: ${token?.length}');

      final response = await http.patch(
        Uri.parse(url),
        headers: await _getHeaders(),
        body: jsonEncode({'estado': newStatus}),
      );

      print('📡 Status code: ${response.statusCode}');
      print('📡 Response body: ${response.body}');

      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      } else {
        String errorMsg = 'Error al actualizar estado del equipo';
        try {
          final errorData = jsonDecode(response.body);
          errorMsg = errorData['error'] ?? errorMsg;
        } catch (e) {
          errorMsg = 'Error ${response.statusCode}: ${response.body}';
        }
        throw Exception(errorMsg);
      }
    } catch (e) {
      print('❌ Error en updateEquipmentStatus: $e');
      throw Exception('Error al actualizar estado del equipo: $e');
    }
  }

  // Comenzar reparación (escanear QR y actualizar estados)
  Future<Map<String, dynamic>> startRepair(
    String ticketId,
    String qrCode,
  ) async {
    try {
      final url = '$baseUrl/tickets/$ticketId/start-repair';
      print('🌐 Llamando a startRepair: $url');
      print('📦 QR Code: $qrCode');

      final response = await http.post(
        Uri.parse(url),
        headers: await _getHeaders(),
        body: jsonEncode({'qrCode': qrCode}),
      );

      print('📡 Status code: ${response.statusCode}');
      print('📡 Response body: ${response.body}');

      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      } else {
        String errorMsg = 'Error al iniciar reparación';
        try {
          final errorData = jsonDecode(response.body);
          errorMsg = errorData['error'] ?? errorMsg;
        } catch (e) {
          errorMsg = 'El servidor retornó un error (${response.statusCode}). Body: ${response.body.substring(0, response.body.length > 100 ? 100 : response.body.length)}';
        }
        throw Exception(errorMsg);
      }
    } catch (e) {
      print('❌ Error en startRepair: $e');
      throw Exception('Error al iniciar reparación: $e');
    }
  }

  // NUEVOS MÉTODOS PARA SEGUIMIENTO INDIVIDUAL POR EQUIPO

  // Iniciar reparación de un item específico escaneando QR
  Future<Map<String, dynamic>> startItemRepair(
    int itemId,
    String qrCode,
  ) async {
    try {
      final url = '$baseUrl/tickets/items/$itemId';
      print('🌐 Llamando a startItemRepair: $url');
      print('📦 Item ID: $itemId, QR Code: $qrCode');

      final response = await http.patch(
        Uri.parse(url),
        headers: await _getHeaders(),
        body: jsonEncode({
          'action': 'start_repair',
          'qrCode': qrCode,
        }),
      );

      print('📡 Status code: ${response.statusCode}');
      print('📡 Response body: ${response.body}');

      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      } else {
        String errorMsg = 'Error al iniciar reparación del equipo';
        try {
          final errorData = jsonDecode(response.body);
          errorMsg = errorData['error'] ?? errorMsg;
        } catch (e) {
          errorMsg = 'Error ${response.statusCode}: ${response.body}';
        }
        throw Exception(errorMsg);
      }
    } catch (e) {
      print('❌ Error en startItemRepair: $e');
      throw Exception('Error al iniciar reparación del equipo: $e');
    }
  }

  // Marcar un item específico como resuelto con notas del técnico
  Future<Map<String, dynamic>> markItemResolved(
    int itemId, {
    String? notasTecnico,
  }) async {
    try {
      final url = '$baseUrl/tickets/items/$itemId';
      print('🌐 Llamando a markItemResolved: $url');
      print('📦 Item ID: $itemId');

      final response = await http.patch(
        Uri.parse(url),
        headers: await _getHeaders(),
        body: jsonEncode({
          'action': 'mark_resolved',
          if (notasTecnico != null && notasTecnico.isNotEmpty)
            'notasTecnico': notasTecnico,
        }),
      );

      print('📡 Status code: ${response.statusCode}');
      print('📡 Response body: ${response.body}');

      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      } else {
        String errorMsg = 'Error al marcar equipo como resuelto';
        try {
          final errorData = jsonDecode(response.body);
          errorMsg = errorData['error'] ?? errorMsg;
        } catch (e) {
          errorMsg = 'Error ${response.statusCode}: ${response.body}';
        }
        throw Exception(errorMsg);
      }
    } catch (e) {
      print('❌ Error en markItemResolved: $e');
      throw Exception('Error al marcar equipo como resuelto: $e');
    }
  }
}
