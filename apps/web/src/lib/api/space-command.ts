import { Prisma } from '@prisma/client';
import { ApiError } from './rest';

/**
 * Guardas de borrado de un espacio (laboratorio o aula).
 *
 * Un espacio no se puede borrar mientras algo lo referencie: las FK de
 * `RegistroMantencion` y `RespuestaRequerimientos` hacia `Laboratorio` y `Aula`
 * son `RESTRICT`, decisión del usuario para **preservar el histórico** (la
 * alternativa, `CASCADE`, haría que el consolidado de un semestre ya cerrado
 * encogiera en silencio al borrar una sala).
 *
 * Sin estas guardas la FK salta como error crudo de Postgres y la ruta
 * responde 500. Los equipos ya tenían su propio 409 en las dos rutas; esto
 * cierra las otras dos referencias con la misma forma.
 */

export type TipoEspacio = 'lab' | 'classroom';

const ETIQUETA: Record<TipoEspacio, string> = { lab: 'El laboratorio', classroom: 'El aula' };

/**
 * Cuántas filas de cada tipo referencian el espacio. `RegistroMantencion` solo
 * apunta a laboratorios (su `laboratorioId` es obligatorio y no tiene `aulaId`),
 * así que para un aula ese conteo es siempre 0 y no se consulta.
 */
async function contarReferencias(
  tx: Prisma.TransactionClient,
  tenantId: string,
  kind: TipoEspacio,
  id: number,
): Promise<{ requerimientos: number; mantenciones: number }> {
  const where = kind === 'lab' ? { laboratorioId: id } : { aulaId: id };
  const [requerimientos, mantenciones] = await Promise.all([
    tx.respuestaRequerimientos.count({ where: { tenantId, ...where } }),
    kind === 'lab'
      ? tx.registroMantencion.count({ where: { tenantId, laboratorioId: id } })
      : Promise.resolve(0),
  ]);
  return { requerimientos, mantenciones };
}

/**
 * Rechaza el borrado si el espacio tiene historial. Corre dentro de la misma
 * transacción Serializable del comando, antes del `delete`.
 *
 * Los dos conteos viajan en `details` en los dos casos: la pantalla que muestra
 * el error quiere decir "tiene 3 requerimientos y 12 mantenciones", no solo lo
 * primero que falló.
 */
export async function assertEspacioSinHistorial(
  tx: Prisma.TransactionClient,
  tenantId: string,
  kind: TipoEspacio,
  id: number,
): Promise<void> {
  const conteos = await contarReferencias(tx, tenantId, kind, id);
  if (conteos.requerimientos) {
    throw new ApiError(
      409,
      'ESPACIO_CON_REQUERIMIENTOS',
      `${ETIQUETA[kind]} tiene requerimientos cargados; no se puede eliminar para preservar el historico`,
      conteos,
    );
  }
  if (conteos.mantenciones) {
    throw new ApiError(
      409,
      'ESPACIO_CON_MANTENCIONES',
      `${ETIQUETA[kind]} tiene registros de mantencion; no se puede eliminar para preservar el historico`,
      conteos,
    );
  }
}

/**
 * Red de seguridad para la carrera: entre el conteo de arriba y el `delete`,
 * otra transacción puede alcanzar a insertar una respuesta o una mantención del
 * espacio. Postgres hace saltar la FK y Prisma lo reporta como `P2003`, que sin
 * esto llegaría al cliente como un 500.
 *
 * No se vuelve a consultar para distinguir el caso: una vez que una sentencia
 * falla, la transacción queda abortada y cualquier query posterior falla
 * también. El nombre de la constraint que trae el error alcanza para elegir el
 * código; cuando no se reconoce, queda el 409 genérico, que es el significado
 * correcto de todos modos ("tiene referencias, no se puede borrar").
 */
export function traducirFkDeEspacio(error: unknown, kind: TipoEspacio): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
    const constraint = String((error.meta as { field_name?: unknown } | undefined)?.field_name ?? '');
    if (/RespuestaRequerimientos/i.test(constraint)) {
      throw new ApiError(
        409,
        'ESPACIO_CON_REQUERIMIENTOS',
        `${ETIQUETA[kind]} tiene requerimientos cargados; no se puede eliminar para preservar el historico`,
        { carrera: true },
      );
    }
    if (/RegistroMantencion/i.test(constraint)) {
      throw new ApiError(
        409,
        'ESPACIO_CON_MANTENCIONES',
        `${ETIQUETA[kind]} tiene registros de mantencion; no se puede eliminar para preservar el historico`,
        { carrera: true },
      );
    }
    throw new ApiError(
      409,
      'CONFLICT',
      `${ETIQUETA[kind]} tiene registros asociados; no se puede eliminar`,
      { carrera: true },
    );
  }
  throw error;
}

/** `assertEspacioSinHistorial` + el `delete` con su CAS, con la FK ya traducida. */
export async function borrarEspacioConGuardas(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; kind: TipoEspacio; id: number; version: number },
): Promise<void> {
  const { tenantId, kind, id, version } = input;
  await assertEspacioSinHistorial(tx, tenantId, kind, id);
  try {
    const cas = kind === 'lab'
      ? await tx.laboratorio.deleteMany({ where: { tenantId, id, version } })
      : await tx.aula.deleteMany({ where: { tenantId, id, version } });
    if (cas.count !== 1) {
      throw new ApiError(
        409,
        'CONFLICT',
        kind === 'lab'
          ? 'El laboratorio fue modificado por otra operacion, reintente'
          : 'El aula fue modificada por otra operacion, reintente',
      );
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    traducirFkDeEspacio(error, kind);
  }
}
