/// Mapea errores técnicos a mensajes amigables para el usuario
class ErrorMapper {
  /// Convierte un error técnico en un mensaje amigable para el usuario
  static String getUserFriendlyMessage(dynamic error) {
    final errorMsg = error.toString().toLowerCase();

    // Errores de red
    if (errorMsg.contains('socket') ||
        errorMsg.contains('network') ||
        errorMsg.contains('connection') ||
        errorMsg.contains('failed host lookup')) {
      return 'No hay conexión a internet. Verifica tu red e intenta nuevamente.';
    }

    // Timeout
    if (errorMsg.contains('timeout')) {
      return 'La conexión tardó demasiado. Verifica tu internet e intenta de nuevo.';
    }

    // Errores de autenticación
    if (errorMsg.contains('401') ||
        errorMsg.contains('unauthorized') ||
        errorMsg.contains('credenciales')) {
      return 'Credenciales incorrectas. Verifica tu email y contraseña.';
    }

    // Token expirado
    if (errorMsg.contains('token') && errorMsg.contains('expirado')) {
      return 'Tu sesión ha expirado. Por favor inicia sesión nuevamente.';
    }

    // Errores de servidor
    if (errorMsg.contains('500') ||
        errorMsg.contains('502') ||
        errorMsg.contains('503') ||
        errorMsg.contains('server error')) {
      return 'El servidor no está disponible. Intenta más tarde.';
    }

    // Error 404
    if (errorMsg.contains('404') || errorMsg.contains('not found')) {
      return 'No se encontró el recurso solicitado.';
    }

    // Errores de permisos
    if (errorMsg.contains('403') ||
        errorMsg.contains('forbidden') ||
        errorMsg.contains('permisos')) {
      return 'No tienes permisos para realizar esta acción.';
    }

    // Error de QR
    if (errorMsg.contains('qr') && errorMsg.contains('invalid')) {
      return 'El código QR no es válido. Escanea nuevamente.';
    }

    // Equipo no encontrado
    if (errorMsg.contains('equipo') && errorMsg.contains('no encontrado')) {
      return 'No se encontró el equipo. Verifica el código QR.';
    }

    // Ticket ya asignado
    if (errorMsg.contains('ticket') &&
        (errorMsg.contains('asignado') || errorMsg.contains('tomado'))) {
      return 'Este ticket ya fue asignado a otro técnico.';
    }

    // No es el dueño del ticket
    if (errorMsg.contains('no eres') ||
        errorMsg.contains('not owner') ||
        errorMsg.contains('propietario')) {
      return 'No puedes modificar un ticket que no te fue asignado.';
    }

    // Equipos pendientes
    if (errorMsg.contains('equipos pendientes') ||
        errorMsg.contains('pending items')) {
      return 'Aún hay equipos sin resolver. Completa todas las reparaciones primero.';
    }

    // Error de formato
    if (errorMsg.contains('format') || errorMsg.contains('parse')) {
      return 'Los datos recibidos tienen un formato incorrecto.';
    }

    // Error genérico pero amigable
    if (errorMsg.contains('exception:')) {
      // ApiService methods wrap their own thrown Exception again in an outer
      // catch (e.g. "Exception: Error al asignar ticket: Exception: <razón
      // real>"), so the real reason is the LAST "exception:" segment, not the
      // second one — taking parts[1] surfaced the generic wrapper text
      // instead of what actually went wrong.
      final parts = errorMsg.split('exception:');
      if (parts.length > 1) {
        return parts.last.trim().replaceAll('_', ' ');
      }
    }

    // Default amigable
    return 'Ocurrió un error inesperado. Por favor intenta nuevamente.';
  }

  /// Obtiene el título apropiado para un error
  static String getErrorTitle(dynamic error) {
    final errorMsg = error.toString().toLowerCase();

    if (errorMsg.contains('network') || errorMsg.contains('socket')) {
      return 'Sin conexión';
    }

    if (errorMsg.contains('401') || errorMsg.contains('unauthorized')) {
      return 'Error de autenticación';
    }

    if (errorMsg.contains('403') || errorMsg.contains('forbidden')) {
      return 'Acceso denegado';
    }

    if (errorMsg.contains('500') || errorMsg.contains('server')) {
      return 'Error del servidor';
    }

    if (errorMsg.contains('ticket')) {
      return 'Error con el ticket';
    }

    if (errorMsg.contains('qr') || errorMsg.contains('equipo')) {
      return 'Error al escanear';
    }

    return 'Error';
  }

  /// Retorna detalles técnicos del error (solo para desarrollo)
  static String getTechnicalDetails(dynamic error) {
    return error.toString();
  }
}
