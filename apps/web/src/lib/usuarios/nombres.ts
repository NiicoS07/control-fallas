export type UsuarioNombre = { id: string; nombre: string; apellido: string | null };
export type BuscarUsuariosPorId = (ids: string[]) => Promise<UsuarioNombre[]>;

export function mapearNombresUsuarios(usuarios: UsuarioNombre[]): Map<string, string> {
  return new Map(usuarios.map((usuario) => [
    usuario.id,
    [usuario.nombre, usuario.apellido].filter(Boolean).join(" ").trim(),
  ]));
}

/** Hace exactamente una búsqueda por lote, ignorando ids repetidos o vacíos. */
export async function resolverNombresUsuariosEnLote(
  ids: Array<string | null | undefined>,
  buscar: BuscarUsuariosPorId,
): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unicos.length === 0) return new Map();
  return mapearNombresUsuarios(await buscar(unicos));
}

/** Resuelve nombres actuales en una sola consulta limitada al tenant. */
export async function resolverNombresUsuarios(
  tenantId: string,
  ids: Array<string | null | undefined>,
): Promise<Map<string, string>> {
  const { prisma } = await import("@/lib/prisma");
  return resolverNombresUsuariosEnLote(ids, (unicos) => prisma.usuario.findMany({
    where: { tenantId, id: { in: unicos } },
    select: { id: true, nombre: true, apellido: true },
  }));
}
