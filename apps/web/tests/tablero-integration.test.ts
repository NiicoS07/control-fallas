import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

// Carga explícita del entorno, igual que las otras suites de integración: no
// depende de la convención de dotenv que aplique el runner, y nunca pisa el
// DATABASE_URL que pasa el arnés de Postgres efímero.
const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, '../.env.local') });
loadEnv({ path: path.resolve(testDir, '../.env') });

import { RolUsuario, TenantStatus, UserAccountState } from '@prisma/client';
import { NextRequest } from 'next/server';
import { issueAccessSession } from '../src/lib/auth/session';
import { prisma } from '../src/lib/prisma';
import { GET as getTablero } from '../src/app/api/tickets/tablero/route';
import { GET as getTicketDetail } from '../src/app/api/tickets/[id]/route';
import type { EstadoTablero, TarjetaTablero } from '../src/lib/tablero/columnas';

/**
 * La ruta del tablero (RF041): que agrupe por columna, que ordene como manda el
 * requisito, que los filtros filtren y —lo que más importa— que nunca deje ver
 * un ticket de otro tenant.
 */

type Escenario = Awaited<ReturnType<typeof crearEscenario>>;

async function crearEscenario(etiqueta: string) {
  const suffix = `${etiqueta}-${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e6)}`;
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `tab-${suffix}`, nombre: `Tab ${suffix}` },
  });
  const crearUsuario = (rol: RolUsuario, nombre: string) =>
    prisma.usuario.create({
      data: {
        tenantId: tenant.id, email: `tab-${nombre}-${suffix}@example.test`, nombre, apellido: 'Tab',
        rut: `TAB-${nombre}-${suffix}`, telefono: '900000000', rol, activo: true,
        accountState: UserAccountState.ACTIVE, emailVerificado: true,
        authCredential: { create: { passwordHash: 'integration-not-used' } },
      },
    });
  const support = await crearUsuario(RolUsuario.SOPORTE_TECNICO, 'soporte');
  const otroSupport = await crearUsuario(RolUsuario.SOPORTE_TECNICO, 'otro');
  const admin = await crearUsuario(RolUsuario.ADMIN, 'admin');
  const credential = await prisma.credencialDocente.create({
    data: { tenantId: tenant.id, username: `tab-${suffix}`, passwordHash: 'integration-not-used' },
  });
  const laboratorio = await prisma.laboratorio.create({
    data: { tenantId: tenant.id, nombre: `Lab ${suffix}`, numero: '503' },
  });
  const aula = await prisma.aula.create({
    data: { tenantId: tenant.id, nombre: `Aula ${suffix}`, numero: '12' },
  });
  const tipoEquipo = await prisma.tipoEquipo.create({
    data: { tenantId: tenant.id, nombre: `Tipo ${suffix}` },
  });
  const equipos = await Promise.all(
    [1, 2, 3].map((n) =>
      prisma.equipo.create({
        data: {
          tenantId: tenant.id, tipoId: tipoEquipo.id, codigoQR: `TAB-${suffix}-${n}`,
          laboratorioId: laboratorio.id,
        },
      }),
    ),
  );

  const sesion = async (usuario: { id: string; rol: RolUsuario; authEpoch: number; email: string }) =>
    (
      await issueAccessSession({
        kind: 'USER', id: usuario.id, tenantId: tenant.id, tenantAccessEpoch: 0,
        role: usuario.rol, authEpoch: usuario.authEpoch, email: usuario.email,
      })
    ).accessToken;
  const credentialSession = await issueAccessSession({
    kind: 'DESKTOP_CREDENTIAL', id: credential.id, tenantId: tenant.id, tenantAccessEpoch: 0,
    role: 'DESKTOP_CREDENTIAL', authEpoch: credential.authEpoch, username: credential.username,
  });

  return {
    tenant, support, otroSupport, admin, credential, laboratorio, aula, tipoEquipo, equipos,
    supportToken: await sesion(support),
    otroSupportToken: await sesion(otroSupport),
    adminToken: await sesion(admin),
    credentialToken: credentialSession.accessToken,
  };
}

async function limpiar(e: Escenario) {
  const usuarios = [e.support.id, e.otroSupport.id, e.admin.id];
  await prisma.eventDelivery.deleteMany({ where: { event: { tenantId: e.tenant.id } } });
  await prisma.domainEvent.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticketEquipoItem.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticket.deleteMany({ where: { tenantId: e.tenant.id } });
  // Solo lo crea el test de exclusión de mantenciones programadas, pero el
  // ticket (que la referencia) ya se borró arriba, así que esto es un no-op
  // para el resto de los tests.
  await prisma.categoriaMantencion.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.historialEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.equipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tipoEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.laboratorio.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.aula.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.authCredential.deleteMany({ where: { userId: { in: usuarios } } });
  await prisma.usuario.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.credencialDocente.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tenant.delete({ where: { id: e.tenant.id } });
}

const pedir = (query: string, token: string) =>
  new NextRequest(`http://localhost/api/tickets/tablero${query}`, {
    method: 'GET',
    headers: { authorization: `Bearer ${token}` },
  });

type Columna = { estado: EstadoTablero; tarjetas: TarjetaTablero[]; total: number; recortada: boolean };
type Respuesta = {
  data?: { columnas: Columna[] };
  error?: { code?: string; message?: string };
};

async function tablero(query: string, token: string) {
  const response = await getTablero(pedir(query, token));
  const payload = (await response.json()) as Respuesta;
  return { status: response.status, payload };
}

/** El detalle del ticket, con el mismo usuario con el que se pide el tablero. */
async function detalle(id: number, token: string) {
  const request = new NextRequest(`http://localhost/api/tickets/${id}`, {
    method: 'GET',
    headers: { authorization: `Bearer ${token}` },
  });
  const response = await getTicketDetail(request, { params: { id: String(id) } });
  return { status: response.status };
}

/** Las tarjetas de una columna, por id, en el orden en que vinieron. */
function ids(columnas: Columna[], estado: EstadoTablero): number[] {
  return columnas.find((c) => c.estado === estado)!.tarjetas.map((t) => t.id);
}

function crearTicket(
  e: Escenario,
  datos: Partial<{
    estado: EstadoTablero;
    tipo: 'FALLA' | 'MANTENCION';
    prioridad: 'BAJA' | 'MEDIA' | 'ALTA';
    fechaReporte: Date;
    fechaCierre: Date | null;
    asignadoA: string | null;
    asignadoANombre: string | null;
    laboratorioId: number | null;
    aulaId: number | null;
    titulo: string;
  }> = {},
) {
  const { titulo, ...resto } = datos;
  return prisma.ticket.create({
    data: {
      tenantId: e.tenant.id,
      titulo: titulo ?? 'Ticket de prueba',
      reportadoPor: e.credential.id,
      laboratorioId: datos.aulaId ? null : (datos.laboratorioId ?? e.laboratorio.id),
      ...resto,
    },
  });
}

test('agrupa por columna, cuenta el total y solo muestra el tenant propio', async () => {
  const e = await crearEscenario('tenant');
  const ajeno = await crearEscenario('ajeno');
  try {
    const propio = await crearTicket(e, { estado: 'PENDIENTE', titulo: 'Propio' });
    await crearTicket(e, { estado: 'EN_REVISION', asignadoA: e.support.id, asignadoANombre: 'Soporte' });
    const delOtro = await crearTicket(ajeno, { estado: 'PENDIENTE', titulo: 'Del otro tenant' });

    const { status, payload } = await tablero('', e.supportToken);
    assert.equal(status, 200);
    const columnas = payload.data!.columnas;
    // Las cinco columnas vienen siempre, también vacías: el tablero no puede
    // quedarse sin una columna porque hoy no tenga tickets en ese estado.
    assert.deepEqual(
      columnas.map((c) => c.estado),
      ['PENDIENTE', 'EN_REVISION', 'REPARADO', 'CERRADO', 'CANCELADO'],
    );
    assert.deepEqual(ids(columnas, 'PENDIENTE'), [propio.id]);
    assert.equal(columnas.find((c) => c.estado === 'PENDIENTE')!.total, 1);
    assert.equal(columnas.find((c) => c.estado === 'EN_REVISION')!.total, 1);
    assert.equal(columnas.find((c) => c.estado === 'REPARADO')!.total, 0);

    const todos = columnas.flatMap((c) => c.tarjetas.map((t) => t.id));
    assert.ok(!todos.includes(delOtro.id), 'un ticket de otro tenant no puede aparecer');

    // El tablero del otro tenant ve lo suyo y nada de lo nuestro.
    const otro = await tablero('', ajeno.supportToken);
    assert.deepEqual(ids(otro.payload.data!.columnas, 'PENDIENTE'), [delOtro.id]);
  } finally {
    await limpiar(e);
    await limpiar(ajeno);
  }
});

test('la tarjeta trae lo agregado que dibuja, sin items ni comentarios', async () => {
  const e = await crearEscenario('forma');
  try {
    const ticket = await crearTicket(e, {
      estado: 'EN_REVISION', tipo: 'MANTENCION', prioridad: 'ALTA',
      asignadoA: e.support.id, asignadoANombre: 'Soporte Tab', titulo: 'Mantención programada',
    });
    await prisma.ticketEquipoItem.createMany({
      data: e.equipos.map((equipo) => ({
        tenantId: e.tenant.id, ticketId: ticket.id, equipoId: equipo.id, descripcionFalla: 'Algo',
      })),
    });

    const { payload } = await tablero('', e.supportToken);
    const tarjeta = payload.data!.columnas.find((c) => c.estado === 'EN_REVISION')!.tarjetas[0];
    assert.equal(tarjeta.id, ticket.id);
    assert.equal(tarjeta.titulo, 'Mantención programada');
    assert.equal(tarjeta.tipo, 'MANTENCION');
    assert.equal(tarjeta.prioridad, 'ALTA');
    assert.equal(tarjeta.cantidadEquipos, 3);
    assert.equal(tarjeta.asignadoANombre, 'soporte Tab');
    assert.equal(tarjeta.ubicacion, `${e.laboratorio.nombre} 503`);
    assert.equal(tarjeta.espacio, `lab:${e.laboratorio.id}`);
    assert.equal(tarjeta.fechaCierre, null);
    // Solo agregados: nada de arrastrar los items y comentarios completos.
    assert.deepEqual(
      Object.keys(tarjeta).sort(),
      [
        'asignadoA', 'asignadoANombre', 'cantidadEquipos', 'espacio', 'estado', 'fechaCierre',
        'fechaReporte', 'id', 'prioridad', 'puedeAbrir', 'tipo', 'titulo', 'ubicacion',
      ],
    );
  } finally {
    await limpiar(e);
  }
});

test('una columna abierta ordena por prioridad y despues por antiguedad', async () => {
  const e = await crearEscenario('orden');
  try {
    const baja = await crearTicket(e, { prioridad: 'BAJA', fechaReporte: new Date('2026-01-01T00:00:00Z') });
    const altaNueva = await crearTicket(e, { prioridad: 'ALTA', fechaReporte: new Date('2026-05-01T00:00:00Z') });
    const media = await crearTicket(e, { prioridad: 'MEDIA', fechaReporte: new Date('2026-02-01T00:00:00Z') });
    const altaVieja = await crearTicket(e, { prioridad: 'ALTA', fechaReporte: new Date('2026-03-01T00:00:00Z') });

    const { payload } = await tablero('', e.supportToken);
    assert.deepEqual(ids(payload.data!.columnas, 'PENDIENTE'), [
      altaVieja.id, altaNueva.id, media.id, baja.id,
    ]);
  } finally {
    await limpiar(e);
  }
});

test('una columna terminal ordena por lo ultimo cerrado', async () => {
  const e = await crearEscenario('terminal');
  try {
    const viejo = await crearTicket(e, {
      estado: 'CERRADO', prioridad: 'ALTA',
      fechaReporte: new Date('2026-01-01T00:00:00Z'), fechaCierre: new Date('2026-01-02T00:00:00Z'),
    });
    const reciente = await crearTicket(e, {
      estado: 'CERRADO', prioridad: 'BAJA',
      fechaReporte: new Date('2026-01-01T00:00:00Z'), fechaCierre: new Date('2026-06-02T00:00:00Z'),
    });

    const { payload } = await tablero('', e.supportToken);
    assert.deepEqual(ids(payload.data!.columnas, 'CERRADO'), [reciente.id, viejo.id]);
  } finally {
    await limpiar(e);
  }
});

test('filtra por tipo, prioridad, espacio y solo mios', async () => {
  const e = await crearEscenario('filtros');
  try {
    const fallaAlta = await crearTicket(e, { tipo: 'FALLA', prioridad: 'ALTA' });
    const mantencionBaja = await crearTicket(e, { tipo: 'MANTENCION', prioridad: 'BAJA' });
    const enAula = await crearTicket(e, { aulaId: e.aula.id });
    const mio = await crearTicket(e, {
      estado: 'EN_REVISION', asignadoA: e.support.id, asignadoANombre: 'Soporte',
    });
    await crearTicket(e, {
      estado: 'EN_REVISION', asignadoA: e.otroSupport.id, asignadoANombre: 'Otro',
    });

    const porTipo = await tablero('?tipo=MANTENCION', e.supportToken);
    assert.deepEqual(ids(porTipo.payload.data!.columnas, 'PENDIENTE'), [mantencionBaja.id]);

    const porPrioridad = await tablero('?prioridad=ALTA', e.supportToken);
    assert.deepEqual(ids(porPrioridad.payload.data!.columnas, 'PENDIENTE'), [fallaAlta.id]);

    const porAula = await tablero(`?espacio=aula:${e.aula.id}`, e.supportToken);
    assert.deepEqual(ids(porAula.payload.data!.columnas, 'PENDIENTE'), [enAula.id]);
    assert.equal(
      porAula.payload.data!.columnas.find((c) => c.estado === 'PENDIENTE')!.tarjetas[0].ubicacion,
      `${e.aula.nombre} 12`,
    );

    // "Solo míos" sale del principal autenticado, no de un id de la URL.
    const soloMios = await tablero('?soloMios=1', e.supportToken);
    assert.deepEqual(ids(soloMios.payload.data!.columnas, 'EN_REVISION'), [mio.id]);
  } finally {
    await limpiar(e);
  }
});

test('excluye las mantenciones programadas: tienen su propia vista (RF041 opcion B)', async () => {
  const e = await crearEscenario('excluye-programadas');
  try {
    const falla = await crearTicket(e, { tipo: 'FALLA', estado: 'PENDIENTE' });
    const mantencionHistorica = await crearTicket(e, { tipo: 'MANTENCION', estado: 'PENDIENTE' });
    const categoria = await prisma.categoriaMantencion.create({
      data: { tenantId: e.tenant.id, nombre: 'Limpieza excluye-programadas' },
    });
    const programada = await prisma.ticket.create({
      data: {
        tenantId: e.tenant.id, titulo: 'Mantención programada', tipo: 'MANTENCION',
        mantencionProgramada: true, periodo: '2027-1', estado: 'PENDIENTE', laboratorioId: e.laboratorio.id,
        categoriaMantencionId: categoria.id,
      },
    });

    const { payload } = await tablero('', e.supportToken);
    const todos = payload.data!.columnas.flatMap((c) => c.tarjetas.map((t) => t.id));
    assert.ok(!todos.includes(programada.id), 'una mantención programada no aparece en la vista de reportes');
    assert.ok(todos.includes(falla.id));
    assert.ok(todos.includes(mantencionHistorica.id), 'un MANTENCION histórico no programado sigue apareciendo');

    // El conteo de la columna tampoco cuenta la programada.
    const pendiente = payload.data!.columnas.find((c) => c.estado === 'PENDIENTE')!;
    assert.equal(pendiente.total, 2);

    // El filtro de tipo=MANTENCION en reportes solo trae el histórico no programado.
    const porTipo = await tablero('?tipo=MANTENCION', e.supportToken);
    assert.deepEqual(ids(porTipo.payload.data!.columnas, 'PENDIENTE'), [mantencionHistorica.id]);

    // «Fallas» (el predeterminado del tablero) también trae el histórico, nunca la programada.
    const porFallas = await tablero('?tipo=FALLA', e.supportToken);
    assert.deepEqual(ids(porFallas.payload.data!.columnas, 'PENDIENTE').sort((a, b) => a - b), [falla.id, mantencionHistorica.id].sort((a, b) => a - b));

    // La vista de mantenciones programadas es la que la muestra, excluyendo las otras dos.
    const vistaMantenciones = await tablero('?vista=mantenciones', e.supportToken);
    const idsMantenciones = (
      vistaMantenciones.payload.data as unknown as { columnas: Array<{ tarjetas: Array<{ id: number }> }> }
    ).columnas.flatMap((c) => c.tarjetas.map((t) => t.id));
    assert.deepEqual(idsMantenciones, [programada.id]);
  } finally {
    await limpiar(e);
  }
});

test('filtra por rango de fechas con el hasta inclusivo', async () => {
  const e = await crearEscenario('fechas');
  try {
    // Mediodía local, para que el día del filtro sea el mismo que el del
    // ticket en cualquier zona horaria donde corra el test.
    const alMediodia = (iso: string) => new Date(`${iso}T12:00:00`);
    const antes = await crearTicket(e, { fechaReporte: alMediodia('2026-03-01') });
    const dentro = await crearTicket(e, { fechaReporte: alMediodia('2026-03-05') });
    const borde = await crearTicket(e, { fechaReporte: alMediodia('2026-03-10') });

    const rango = await tablero('?desde=2026-03-05&hasta=2026-03-10', e.supportToken);
    const vistos = ids(rango.payload.data!.columnas, 'PENDIENTE');
    assert.ok(vistos.includes(dentro.id));
    assert.ok(vistos.includes(borde.id), 'el hasta tiene que incluir el dia completo');
    assert.ok(!vistos.includes(antes.id));
  } finally {
    await limpiar(e);
  }
});

test('el dia del filtro es el dia chileno, no el del proceso', async () => {
  // Esta prueba corre con `TZ=UTC` (ver el script `test:tablero-integration`),
  // la zona del servidor de producción: es la que hacía que el día del filtro
  // fuera un día UTC y no un día chileno, el mismo bug que `lib/fechas.ts`
  // vino a matar en los exports y el dashboard.
  assert.equal(process.env.TZ, 'UTC', 'esta prueba solo fija el bug corriendo en UTC');

  const e = await crearEscenario('fechas-chile');
  try {
    // 21:30 del 10 de octubre en Chile (verano, UTC-3) son las 00:30 UTC del
    // 11. Con el día del proceso (UTC) este ticket caía en el filtro del 11,
    // no del 10 — el "un día corrido hacia adelante" que describe el ticket.
    const tardeChile = await crearTicket(e, { fechaReporte: new Date('2026-10-11T00:30:00Z') });

    const diaChileno = await tablero('?desde=2026-10-10&hasta=2026-10-10', e.supportToken);
    assert.ok(
      ids(diaChileno.payload.data!.columnas, 'PENDIENTE').includes(tardeChile.id),
      'un ticket de las 21:30 de Chile tiene que caer en el filtro del 10, su dia chileno',
    );

    const diaSiguienteUtc = await tablero('?desde=2026-10-11&hasta=2026-10-11', e.supportToken);
    assert.ok(
      !ids(diaSiguienteUtc.payload.data!.columnas, 'PENDIENTE').includes(tardeChile.id),
      'el mismo ticket no puede aparecer tambien en el dia calendario UTC',
    );
  } finally {
    await limpiar(e);
  }
});

test('un filtro mal escrito es 400 y no un tablero vacio en silencio', async () => {
  const e = await crearEscenario('malos');
  try {
    for (const query of [
      '?tipo=INVENTADO',
      '?prioridad=URGENTE',
      '?espacio=lab',
      '?espacio=piso:3',
      '?espacio=lab:abc',
      '?desde=05-03-2026',
      '?hasta=2026-13-99',
      '?desde=2026-03-10&hasta=2026-03-05',
      '?vista=invalida',
    ]) {
      const { status, payload } = await tablero(query, e.supportToken);
      assert.equal(status, 400, `${query} deberia ser 400`);
      assert.equal(payload.error?.code, 'BAD_REQUEST', `${query}`);
    }
  } finally {
    await limpiar(e);
  }
});

test('el tope de cada columna abierta es suyo: una cargada no vacia a las otras', async () => {
  // El caso que encontró la revisión fría: con un solo `take` sobre las tres
  // columnas abiertas, 405 PENDIENTE se comían la cuota y En revisión llegaba
  // vacía con su total diciendo 5. Una columna que miente es peor que una
  // respuesta grande.
  const e = await crearEscenario('tope');
  try {
    const comun = {
      tenantId: e.tenant.id,
      titulo: 'Relleno',
      reportadoPor: e.credential.id,
      laboratorioId: e.laboratorio.id,
    };
    await prisma.ticket.createMany({
      data: Array.from({ length: 405 }, () => ({
        ...comun, estado: 'PENDIENTE' as const, prioridad: 'ALTA' as const,
      })),
    });
    await prisma.ticket.createMany({
      data: Array.from({ length: 5 }, () => ({
        ...comun, estado: 'EN_REVISION' as const, prioridad: 'BAJA' as const,
      })),
    });

    const { payload } = await tablero('', e.supportToken);
    const columnas = payload.data!.columnas;
    const pendiente = columnas.find((c) => c.estado === 'PENDIENTE')!;
    const enRevision = columnas.find((c) => c.estado === 'EN_REVISION')!;

    assert.equal(pendiente.total, 405);
    assert.equal(pendiente.tarjetas.length, 400, 'PENDIENTE se recorta en su propio tope');
    assert.equal(pendiente.recortada, true);

    assert.equal(enRevision.total, 5);
    assert.equal(enRevision.tarjetas.length, 5, 'En revisión viene completa pese a la otra columna');
    assert.equal(enRevision.recortada, false);
  } finally {
    await limpiar(e);
  }
});

test('el tablero es de admin y soporte: la credencial docente no entra', async () => {
  const e = await crearEscenario('roles');
  try {
    await crearTicket(e, { estado: 'PENDIENTE' });

    const admin = await tablero('', e.adminToken);
    assert.equal(admin.status, 200);
    assert.equal(admin.payload.data!.columnas.find((c) => c.estado === 'PENDIENTE')!.total, 1);

    const docente = await tablero('', e.credentialToken);
    assert.equal(docente.status, 403);
    assert.equal(docente.payload.error?.code, 'FORBIDDEN');
  } finally {
    await limpiar(e);
  }
});

test('puedeAbrir marca lo mio y lo pendiente sin asignar; admin lo abre todo', async () => {
  // Decisión A (tablero-autorizacion): un soporte ve toda la tarjeta, pero
  // solo puede abrir lo suyo más los PENDIENTE sin asignar, que puede tomar.
  const e = await crearEscenario('puede-abrir');
  try {
    const mio = await crearTicket(e, {
      estado: 'EN_REVISION', asignadoA: e.support.id, asignadoANombre: 'Soporte',
    });
    const sinAsignar = await crearTicket(e, { estado: 'PENDIENTE' });
    const deOtro = await crearTicket(e, {
      estado: 'EN_REVISION', asignadoA: e.otroSupport.id, asignadoANombre: 'Otro',
    });

    const { payload } = await tablero('', e.supportToken);
    const tarjetas = payload.data!.columnas.flatMap((c) => c.tarjetas);
    const porId = new Map(tarjetas.map((t) => [t.id, t]));
    assert.equal(porId.get(mio.id)!.puedeAbrir, true, 'lo mio se puede abrir');
    assert.equal(porId.get(sinAsignar.id)!.puedeAbrir, true, 'un pendiente sin asignar se puede tomar, y abrir');
    assert.equal(porId.get(deOtro.id)!.puedeAbrir, false, 'lo de otro soporte no se puede abrir');
  } finally {
    await limpiar(e);
  }
});

test('puedeAbrir marca cualquier CERRADO/CANCELADO del tenant, aunque sea de otro soporte (tablero-modal-ticket)', async () => {
  // Decisión del usuario tras probar el tablero: un soporte puede abrir
  // (solo lectura) cualquier ticket CERRADO o CANCELADO del tenant, no solo
  // los suyos o los PENDIENTE sin asignar. Lo que sigue bloqueado es lo
  // abierto (EN_REVISION/REPARADO) de otro soporte.
  const e = await crearEscenario('cerrados-abiertos');
  try {
    const cerradoDeOtro = await crearTicket(e, {
      estado: 'CERRADO', asignadoA: e.otroSupport.id, asignadoANombre: 'Otro', fechaCierre: new Date(),
    });
    const canceladoSinAsignar = await crearTicket(e, { estado: 'CANCELADO', fechaCierre: new Date() });
    const enRevisionDeOtro = await crearTicket(e, {
      estado: 'EN_REVISION', asignadoA: e.otroSupport.id, asignadoANombre: 'Otro',
    });

    const { payload } = await tablero('', e.supportToken);
    const tarjetas = payload.data!.columnas.flatMap((c) => c.tarjetas);
    const porId = new Map(tarjetas.map((t) => [t.id, t]));
    assert.equal(porId.get(cerradoDeOtro.id)!.puedeAbrir, true, 'un cerrado de otro soporte se puede ver');
    assert.equal(porId.get(canceladoSinAsignar.id)!.puedeAbrir, true, 'un cancelado se puede ver aunque no sea PENDIENTE');
    assert.equal(porId.get(enRevisionDeOtro.id)!.puedeAbrir, false, 'lo abierto de otro soporte sigue bloqueado');

    // El invariante no cambia: lo que el tablero marca abrible responde 200
    // en el detalle real, con el mismo usuario.
    assert.equal((await detalle(cerradoDeOtro.id, e.supportToken)).status, 200);
    assert.equal((await detalle(canceladoSinAsignar.id, e.supportToken)).status, 200);
    assert.equal((await detalle(enRevisionDeOtro.id, e.supportToken)).status, 403);
  } finally {
    await limpiar(e);
  }
});

test('cada tarjeta que un usuario puede abrir responde 200 en su propio detalle (soporte A, soporte B, admin)', async () => {
  // El invariante que pide el ticket: ningun usuario ve una tarjeta abrible
  // que despues le responda 403, verificado contra la ruta de detalle real,
  // con soporte A, soporte B y admin sobre el mismo tenant.
  const e = await crearEscenario('invariante');
  try {
    await crearTicket(e, { estado: 'EN_REVISION', asignadoA: e.support.id, asignadoANombre: 'Soporte A' });
    await crearTicket(e, { estado: 'PENDIENTE' });
    await crearTicket(e, { estado: 'EN_REVISION', asignadoA: e.otroSupport.id, asignadoANombre: 'Soporte B' });
    await crearTicket(e, { estado: 'REPARADO', asignadoA: e.otroSupport.id, asignadoANombre: 'Soporte B' });
    await crearTicket(e, {
      estado: 'CERRADO', asignadoA: e.support.id, asignadoANombre: 'Soporte A', fechaCierre: new Date(),
    });
    await crearTicket(e, { estado: 'CANCELADO', fechaCierre: new Date() });

    const identidades = [
      { nombre: 'soporte A', token: e.supportToken, esAdmin: false },
      { nombre: 'soporte B', token: e.otroSupportToken, esAdmin: false },
      { nombre: 'admin', token: e.adminToken, esAdmin: true },
    ];

    for (const identidad of identidades) {
      const { payload } = await tablero('', identidad.token);
      const tarjetas = payload.data!.columnas.flatMap((c) => c.tarjetas);
      assert.ok(tarjetas.length > 0, `${identidad.nombre}: el tablero no trajo tarjetas`);

      let vioAbrible = false;
      let vioBloqueada = false;
      for (const tarjeta of tarjetas) {
        const respuesta = await detalle(tarjeta.id, identidad.token);
        if (tarjeta.puedeAbrir) {
          vioAbrible = true;
          assert.equal(
            respuesta.status, 200,
            `${identidad.nombre}: #${tarjeta.id} vino marcada abrible pero el detalle respondio ${respuesta.status}`,
          );
        } else {
          vioBloqueada = true;
          assert.equal(
            respuesta.status, 403,
            `${identidad.nombre}: #${tarjeta.id} vino marcada sin acceso pero el detalle respondio ${respuesta.status}`,
          );
        }
      }
      assert.ok(vioAbrible, `${identidad.nombre}: deberia poder abrir al menos una tarjeta`);
      assert.equal(vioBloqueada, !identidad.esAdmin, `${identidad.nombre}: el admin abre todo, el soporte no`);
    }
  } finally {
    await limpiar(e);
  }
});
