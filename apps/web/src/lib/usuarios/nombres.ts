import { prisma } from '@/lib/prisma';
/** Resuelve nombres actuales en una única consulta y limita la búsqueda al tenant. */
export async function resolverNombresUsuarios(tenantId: string, ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter((id): id is string => !!id))];
  if (!unicos.length) return new Map();
  const usuarios = await prisma.usuario.findMany({ where: { tenantId, id: { in: unicos } }, select: { id: true, nombre: true, apellido: true } });
  return new Map(usuarios.map((u) => [u.id, [u.nombre, u.apellido].filter(Boolean).join(' ')]));
}
