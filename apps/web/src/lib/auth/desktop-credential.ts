import type { Prisma } from '@prisma/client';

/** Public session snapshot. Lab membership, never a teacher-PC flag, owns access. */
export async function desktopCredentialView(db: Pick<Prisma.TransactionClient, 'credencialDocente'>, tenantId: string, id: string) {
  const credential = await db.credencialDocente.findUnique({
    where: { tenantId_id: { tenantId, id } },
    select: {
      id: true, username: true, descripcion: true, laboratorioId: true,
      laboratorio: { select: { id: true, nombre: true,
        equipos: { select: { id: true, tipo: { select: { nombre: true } } } },
      } },
    },
  });
  if (!credential) return null;
  const { laboratorio, ...fields } = credential;
  const lab = laboratorio ? { id: laboratorio.id, nombre: laboratorio.nombre } : null;
  return { ...fields, laboratorio: lab,
    // Compatibility with older desktop clients; always derived from the lab.
    equiposAsignados: laboratorio?.equipos.map(e => ({ ...e, laboratorio: lab })) ?? [],
  };
}
