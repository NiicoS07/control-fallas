export type RutaBreadcrumb = {
  patron: string;
  etiqueta: string;
  padre?: string;
  navegable: boolean;
};

// Canónicas según el navbar: /buscador-equipos y /historial-equipos (acceso general),
// /laboratorios/vista (vista general), y /admin/* para gestión protegida. Las
// variantes duplicadas de buscador e historial permanecen activas porque el middleware
// restringe /admin a ADMIN; un redirect cruzaría una frontera de permisos.
// Registro de páginas y de los grupos lógicos del navbar. Los patrones dinámicos
// conservan [id] para que tests y resolver compartan una fuente de verdad.
export const rutasBreadcrumb: RutaBreadcrumb[] = [
  { patron: '/', etiqueta: 'Inicio', navegable: true },
  { patron: '/auth/login', etiqueta: 'Iniciar sesión', padre: '/', navegable: true },
  { patron: '/auth/activate', etiqueta: 'Activar cuenta', padre: '/', navegable: true },
  { patron: '/auth/forgot-password', etiqueta: 'Recuperar contraseña', padre: '/', navegable: true },
  { patron: '/auth/reset-password', etiqueta: 'Restablecer contraseña', padre: '/', navegable: true },
  { patron: '/institucion-suspendida', etiqueta: 'Institución suspendida', padre: '/', navegable: true },
  { patron: '/inicio', etiqueta: 'Inicio', navegable: true },
  { patron: '/tablero', etiqueta: 'Tablero', padre: '/tickets', navegable: true },
  { patron: '/historial', etiqueta: 'Historial de tickets', padre: '/tickets', navegable: true },
  { patron: '/tickets', etiqueta: 'Tickets', padre: '/', navegable: false },
  { patron: '/tickets/[id]', etiqueta: 'Detalle', padre: '/tickets', navegable: false },
  { patron: '/laboratorios', etiqueta: 'Laboratorios y equipos', padre: '/', navegable: false },
  { patron: '/laboratorios/vista', etiqueta: 'Vista de laboratorios', padre: '/laboratorios', navegable: true },
  { patron: '/laboratorios/[id]', etiqueta: 'Detalle', padre: '/laboratorios/vista', navegable: false },
  { patron: '/buscador-equipos', etiqueta: 'Buscador de equipos', padre: '/laboratorios', navegable: true },
  { patron: '/historial-equipos', etiqueta: 'Historial de equipos con fallas', padre: '/laboratorios', navegable: true },
  { patron: '/equipos', etiqueta: 'Equipos', padre: '/laboratorios', navegable: false },
  { patron: '/equipos/detalle/[id]', etiqueta: 'Detalle', padre: '/buscador-equipos', navegable: false },
  { patron: '/mantenciones', etiqueta: 'Mantenciones', padre: '/', navegable: true },
  { patron: '/mantenciones/[id]', etiqueta: 'Detalle', padre: '/mantenciones', navegable: false },
  { patron: '/mantenciones/nueva', etiqueta: 'Nueva', padre: '/mantenciones', navegable: true },
  { patron: '/mantenciones/programadas', etiqueta: 'Programadas', padre: '/mantenciones', navegable: true },
  { patron: '/mantenciones/programadas/[id]', etiqueta: 'Detalle', padre: '/mantenciones/programadas', navegable: false },
  { patron: '/mantenciones/programadas/nueva', etiqueta: 'Nueva', padre: '/mantenciones/programadas', navegable: true },
  { patron: '/estadisticas', etiqueta: 'Estadísticas', padre: '/', navegable: true },
  { patron: '/admin', etiqueta: 'Administración', padre: '/', navegable: false },
  { patron: '/admin/usuarios', etiqueta: 'Usuarios', padre: '/admin', navegable: true },
  { patron: '/admin/credenciales', etiqueta: 'Credenciales de laboratorios', padre: '/admin', navegable: true },
  { patron: '/admin/plantillas', etiqueta: 'Plantillas de reportes', padre: '/admin', navegable: true },
  { patron: '/admin/plantillas-correo', etiqueta: 'Plantillas de correo', padre: '/admin', navegable: true },
  { patron: '/admin/pisos', etiqueta: 'Pisos', padre: '/admin', navegable: true },
  { patron: '/admin/pisos/[id]/layout', etiqueta: 'Plano', padre: '/admin/pisos', navegable: false },
  { patron: '/admin/laboratorios', etiqueta: 'Laboratorios por piso', padre: '/admin', navegable: true },
  { patron: '/admin/laboratorios/gestion', etiqueta: 'Gestión de laboratorios', padre: '/admin', navegable: true },
  { patron: '/admin/laboratorios/[id]/equipos', etiqueta: 'Equipos del laboratorio', padre: '/admin/laboratorios/gestion', navegable: false },
  { patron: '/admin/laboratorios/[id]/layout', etiqueta: 'Plano', padre: '/admin/laboratorios/gestion', navegable: false },
  { patron: '/admin/equipos', etiqueta: 'Equipos', padre: '/admin', navegable: true },
  { patron: '/admin/equipos/catalogo', etiqueta: 'Catálogo de equipos', padre: '/admin', navegable: true },
  { patron: '/admin/equipos/baja', etiqueta: 'Baja de equipos', padre: '/admin/equipos', navegable: true },
  { patron: '/admin/equipos/qr', etiqueta: 'QR', padre: '/admin/equipos', navegable: true },
  { patron: '/admin/equipos/detalle/[id]', etiqueta: 'Detalle', padre: '/admin/equipos', navegable: false },
  { patron: '/admin/tipos-falla', etiqueta: 'Tipos de falla', padre: '/admin', navegable: true },
  { patron: '/admin/categorias-mantencion', etiqueta: 'Categorías de mantención', padre: '/admin', navegable: true },
  { patron: '/admin/auditoria', etiqueta: 'Auditoría', padre: '/admin', navegable: true },
  { patron: '/admin/buscador-equipos', etiqueta: 'Buscador de equipos', padre: '/admin', navegable: true },
  { patron: '/admin/historial-equipos', etiqueta: 'Historial de equipos', padre: '/admin', navegable: true },
  { patron: '/admin/minimapa-demo', etiqueta: 'Minimapa demo', padre: '/admin', navegable: true },
  { patron: '/admin/ui-galeria', etiqueta: 'Galería de UI', padre: '/admin', navegable: true },
  { patron: '/platform', etiqueta: 'Plataforma', padre: '/', navegable: true },
  { patron: '/platform/activity', etiqueta: 'Actividad', padre: '/platform', navegable: true },
  { patron: '/platform/instituciones', etiqueta: 'Instituciones', padre: '/platform', navegable: false },
  { patron: '/platform/instituciones/nueva', etiqueta: 'Nueva institución', padre: '/platform/instituciones', navegable: true },
  { patron: '/platform/instituciones/[id]', etiqueta: 'Detalle', padre: '/platform/instituciones', navegable: false },
  { patron: '/platform/instituciones/[id]/actividad', etiqueta: 'Actividad', padre: '/platform/instituciones/[id]', navegable: true },
  { patron: '/platform/instituciones/[id]/administradores', etiqueta: 'Administradores', padre: '/platform/instituciones/[id]', navegable: true },
  { patron: '/platform/instituciones/[id]/branding', etiqueta: 'Branding', padre: '/platform/instituciones/[id]', navegable: true },
  { patron: '/platform/instituciones/[id]/correos', etiqueta: 'Correos', padre: '/platform/instituciones/[id]', navegable: true },
  { patron: '/platform/instituciones/[id]/cuotas', etiqueta: 'Cuotas', padre: '/platform/instituciones/[id]', navegable: true },
  { patron: '/platform/instituciones/[id]/plantillas', etiqueta: 'Plantillas', padre: '/platform/instituciones/[id]', navegable: true },
  { patron: '/platform/instituciones/[id]/transiciones', etiqueta: 'Transiciones', padre: '/platform/instituciones/[id]', navegable: true },
  { patron: '/perfil', etiqueta: 'Mi perfil', padre: '/', navegable: true },
  { patron: '/perfil/cambiar-contrasena', etiqueta: 'Cambiar contraseña', padre: '/', navegable: true },
];

export type ElementoBreadcrumb = { etiqueta: string; href?: string; actual: boolean };

function coincide(patron: string, pathname: string): boolean {
  const p = patron.split('/').filter(Boolean);
  const v = pathname.split('/').filter(Boolean);
  return p.length === v.length && p.every((segmento, i) => segmento.startsWith('[') ? !!v[i] : segmento === v[i]);
}

function rutaReal(patron: string, pathname: string): string {
  const p = patron.split('/').filter(Boolean);
  const v = pathname.split('/').filter(Boolean);
  return '/' + p.map((segmento, i) => segmento.startsWith('[') ? v[i] : segmento).join('/');
}

export function resolverBreadcrumb(pathname: string, searchParams?: { get: (key: string) => string | null } | Record<string, string | string[] | undefined>): ElementoBreadcrumb[] {
  const ruta = rutasBreadcrumb.filter((r) => coincide(r.patron, pathname)).sort((a, b) => b.patron.length - a.patron.length)[0];
  if (!ruta) return [];
  const cadena: RutaBreadcrumb[] = [];
  let cursor: RutaBreadcrumb | undefined = ruta;
  while (cursor) {
    cadena.unshift(cursor);
    cursor = cursor.padre ? rutasBreadcrumb.find((r) => r.patron === cursor!.padre) : undefined;
  }
  const get = (key: string): string | undefined => {
    if (!searchParams) return undefined;
    if ('get' in searchParams && typeof searchParams.get === 'function') return searchParams.get(key) ?? undefined;
    const value = (searchParams as Record<string, string | string[] | undefined>)[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const vista = get('vista');
  if (ruta.patron === '/tablero' && (vista === 'mantenciones' || vista === 'reportes')) {
    cadena.push({ patron: '', etiqueta: vista === 'mantenciones' ? 'Mantenciones programadas' : 'Reportes', navegable: false });
  }
  const incluyeInicio = cadena[0]?.patron === '/';
  return (incluyeInicio ? cadena : [{ patron: '/', etiqueta: 'Inicio', navegable: true } as RutaBreadcrumb, ...cadena]).map((item, i, all) => {
    const actual = i === all.length - 1;
    let etiqueta = item.etiqueta;
    if (item.patron.includes('[id]')) {
      const id = pathname.split('/').filter(Boolean).find((part) => /^\d+$/.test(part));
      if (id) {
        if (item.patron.startsWith('/tickets/')) etiqueta = `Ticket #${id}`;
        else if (item.patron.startsWith('/mantenciones/programadas/')) etiqueta = `Mantención #${id}`;
        else if (item.patron.startsWith('/mantenciones/')) etiqueta = `Mantención #${id}`;
        else if (item.patron.startsWith('/laboratorios/')) etiqueta = `Laboratorio #${id}`;
        else if (item.patron.includes('instituciones/')) etiqueta = `Institución #${id}`;
        else if (item.patron.includes('equipos/')) etiqueta = `Equipo #${id}`;
        else etiqueta = `Detalle #${id}`;
      }
    }
    if (item.patron === '/tablero' && cadena.length > 1) etiqueta = 'Tablero';
    return { etiqueta, ...(item.navegable && !actual && item.patron !== '/' ? { href: rutaReal(item.patron, pathname) } : {}), actual };
  });
}
