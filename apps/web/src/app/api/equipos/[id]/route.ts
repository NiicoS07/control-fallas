// Alias para /api/equipos_api/[id]
export { GET, PUT, DELETE } from '../../equipos_api/[id]/route';

// Agregar PATCH como alias de PUT para compatibilidad
export { PUT as PATCH } from '../../equipos_api/[id]/route';
