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
};

/**
 * Verifica si un rol tiene un permiso específico
 */
type PermissionKey = keyof (typeof PERMISSIONS)['ADMIN'];

export function hasPermission(rol: RolUsuario, permiso: PermissionKey): boolean {
  return PERMISSIONS[rol]?.[permiso] ?? false;
}

/**
 * Verifica si un rol puede acceder a una ruta
 */
export function canAccessRoute(rol: RolUsuario, route: string): boolean {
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
