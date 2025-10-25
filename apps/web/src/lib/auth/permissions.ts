import { RolUsuario } from '@prisma/client';

// Define los permisos de cada rol
export const PERMISSIONS = {
  [RolUsuario.ADMIN]: {
    // Gestión de usuarios
    crearUsuarios: true,
    editarUsuarios: true,
    eliminarUsuarios: true,
    verUsuarios: true,

    // Gestión de equipos
    crearEquipos: true,
    editarEquipos: true,
    eliminarEquipos: true,
    verEquipos: true,

    // Gestión de laboratorios y aulas
    gestionarEspacios: true,

    // Configuración del sistema
    configuracionGlobal: true,

    // Acceso completo
    accesoCompleto: true,
  },
  [RolUsuario.SOPORTE_TECNICO]: {
    // Gestión de usuarios
    crearUsuarios: false,
    editarUsuarios: false,
    eliminarUsuarios: false,
    verUsuarios: false,

    // Gestión de equipos (limitado)
    crearEquipos: false,
    editarEquipos: true, // Solo actualizar estado
    eliminarEquipos: false,
    verEquipos: true,

    // Gestión de laboratorios y aulas
    gestionarEspacios: false,

    // Configuración del sistema
    configuracionGlobal: false,

    // Acceso limitado
    accesoCompleto: false,
  },
  [RolUsuario.DOCENTE_CREDENTIAL]: {
    // Sin acceso a la aplicación web
    crearUsuarios: false,
    editarUsuarios: false,
    eliminarUsuarios: false,
    verUsuarios: false,
    crearEquipos: false,
    editarEquipos: false,
    eliminarEquipos: false,
    verEquipos: false,
    gestionarEspacios: false,
    configuracionGlobal: false,
    accesoCompleto: false,
  },
};

/**
 * Verifica si un rol tiene un permiso específico
 */
export function hasPermission(rol: RolUsuario, permiso: keyof typeof PERMISSIONS[RolUsuario.ADMIN]): boolean {
  return PERMISSIONS[rol]?.[permiso] ?? false;
}

/**
 * Verifica si un rol puede acceder a una ruta
 */
export function canAccessRoute(rol: RolUsuario, route: string): boolean {
  // DOCENTE_CREDENTIAL no puede acceder a ninguna ruta web
  if (rol === RolUsuario.DOCENTE_CREDENTIAL) {
    return false;
  }

  // Rutas de admin
  if (route.startsWith('/admin')) {
    return rol === RolUsuario.ADMIN;
  }

  // Rutas de soporte técnico (pueden acceder a algunas vistas)
  if (route.startsWith('/soporte')) {
    return rol === RolUsuario.ADMIN || rol === RolUsuario.SOPORTE_TECNICO;
  }

  // Rutas públicas o de inicio
  if (route.startsWith('/inicio') || route === '/') {
    return rol === RolUsuario.ADMIN || rol === RolUsuario.SOPORTE_TECNICO;
  }

  return false;
}
