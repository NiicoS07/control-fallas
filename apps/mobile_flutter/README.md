# Control de Fallas - Aplicación Móvil (Flutter)

Aplicación móvil para el sistema de soporte técnico "Control de Fallas", desarrollada en Flutter.

## Características Implementadas

### Funcionalidades Principales
- **RF020**: Autenticación de usuarios
- **RF023**: Escaneo de códigos QR para identificar equipos
- **RF021**: Visualización de tickets asignados al técnico
- **Visualización de detalles de equipos**: Información completa del equipo escaneado

### Características Técnicas
- Interfaz moderna con Material Design 3
- Tema oscuro consistente con la aplicación web
- Gestión de estado con Provider
- Almacenamiento seguro de tokens con flutter_secure_storage
- Escaneo QR con mobile_scanner (funciona de manera confiable)
- Splash screen con verificación automática de sesión
- Orientación bloqueada a modo vertical

## Estructura del Proyecto

```
lib/
├── main.dart                 # Punto de entrada de la aplicación
├── models/                   # Modelos de datos
│   ├── user_model.dart
│   ├── ticket_model.dart
│   └── equipment_model.dart
├── providers/                # Gestión de estado
│   └── auth_provider.dart
├── screens/                  # Pantallas de la aplicación
│   ├── login_screen.dart
│   ├── home_screen.dart
│   ├── qr_scanner_screen.dart
│   └── equipment_detail_screen.dart
└── services/                 # Servicios de API
    └── api_service.dart
```

## Dependencias Principales

- **flutter**: SDK principal
- **provider**: Gestión de estado
- **http**: Cliente HTTP para llamadas a la API
- **flutter_secure_storage**: Almacenamiento seguro de tokens
- **mobile_scanner**: Escaneo de códigos QR
- **permission_handler**: Manejo de permisos
- **flutter_spinkit**: Indicadores de carga
- **google_fonts**: Tipografías personalizadas

## Configuración

### Backend API
La aplicación se conecta al backend en: `https://control-fallas.vercel.app/api`

### Endpoints utilizados:
- `POST /auth/login` - Inicio de sesión
- `GET /auth/me` - Información del usuario actual
- `GET /tickets/assigned` - Tickets asignados
- `GET /equipos_api/:id` - Detalles de un equipo

## Instalación y Desarrollo

### Prerrequisitos
- Flutter SDK 3.9.2 o superior
- Android SDK con NDK instalado
- Android Studio o VS Code con extensión de Flutter

### Instalar dependencias
```bash
cd apps/mobile_flutter
flutter pub get
```

### Ejecutar en modo desarrollo
```bash
flutter run
```

### Compilar APK de producción
```bash
flutter build apk --release
```

El APK se generará en: `build/app/outputs/flutter-apk/app-release.apk`

## Permisos de Android

La aplicación requiere los siguientes permisos:
- `CAMERA` - Para escanear códigos QR
- `INTERNET` - Para comunicarse con la API

## Diferencias con la versión React Native

Esta aplicación Flutter fue creada como alternativa a la versión React Native debido a:

1. **Problemas de compatibilidad**: React Native (Expo SDK 50/51) tenía múltiples problemas con la cámara y el escaneo QR
2. **Dependencias conflictivas**: Problemas con Kotlin, Gradle, y otras dependencias nativas
3. **Mejor estabilidad**: Flutter ofrece una experiencia más consistente en Android
4. **Mobile Scanner confiable**: El paquete mobile_scanner funciona de inmediato sin configuraciones complejas

## Próximas Funcionalidades

Funcionalidades pendientes según los requerimientos del proyecto:

- **RF022**: Cambiar estado de tickets (Pendiente, En Progreso, Resuelto)
- **RF024**: Agregar comentarios a tickets
- **RF027**: Cerrar tickets
- Visualización detallada de un ticket individual
- Sistema de notificaciones push
- Modo offline con sincronización

## Testing

Para probar la aplicación en un dispositivo físico:

1. Habilitar "Depuración USB" en el dispositivo Android
2. Conectar el dispositivo por USB
3. Ejecutar: `flutter devices` para verificar que el dispositivo es detectado
4. Ejecutar: `flutter run` para instalar y ejecutar la app

## Notas de Desarrollo

- El escaneo QR espera códigos con formato `EQUIPO:{id}` o simplemente el ID numérico
- La aplicación verifica automáticamente si hay una sesión activa al iniciar
- Los tokens de autenticación se almacenan de forma segura y persisten entre sesiones
- La UI está optimizada para pantallas en modo vertical

## Créditos

Desarrollado como parte del sistema de Control de Fallas para gestión de soporte técnico educativo.
