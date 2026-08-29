import { RolUsuario } from '@prisma/client';

const ADMIN_PERMISSIONS = {
  crearUsuarios: true,
  editarUsuarios: true,
  eliminarUsuarios: true,
  verUsuarios: true,
  crearEquipos: true,
  editarEquipos: true,
  eliminarEquipos: true,
  verEquipos: true,
  gestionarEspacios: true,
  configuracionGlobal: true,
  accesoCompleto: true,
} as const;

// SUPERADMIN no participa de este mapa: es una identidad de plataforma
// (tenantId null) gobernada exclusivamente por requireSuperadmin() en
// ./superadmin.ts, nunca por los permisos tenant-scoped de abajo.
export const PERMISSIONS = {
  [RolUsuario.ADMIN]: ADMIN_PERMISSIONS,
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
type PermissionKey = keyof typeof ADMIN_PERMISSIONS;

export function hasPermission(rol: RolUsuario, permiso: PermissionKey): boolean {
  return (PERMISSIONS as Partial<Record<RolUsuario, typeof ADMIN_PERMISSIONS>>)[rol]?.[permiso] ?? false;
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
