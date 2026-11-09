import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { issueAccessSession } from '../src/lib/auth/session';
import { hashPassword } from '../src/lib/auth/password';
import { prisma } from '../src/lib/prisma';
import { POST as createTicket } from '../src/app/api/tickets/route';
import { PATCH as editTicket } from '../src/app/api/tickets/[id]/editar/route';
import { POST as reopenTicket } from '../src/app/api/tickets/[id]/reabrir/route';
import { POST as commentTicket } from '../src/app/api/tickets/[id]/comentarios/route';
import { GET as getTicket } from '../src/app/api/tickets/[id]/route';
import { GET as getLab } from '../src/app/api/laboratorios/desktop/[id]/route';
import { GET as getEquipment, PUT as updateEquipment } from '../src/app/api/equipos_api/[id]/route';
import { POST as createEquipment, GET as listEquipment } from '../src/app/api/equipos_api/route';
import { GET as getQr } from '../src/app/api/equipos_api/qr/[code]/route';
import { GET as listLabs } from '../src/app/api/laboratorios/route';
import { GET as listCredentials, POST as createCredential } from '../src/app/api/credenciales-docente/route';
import { PATCH as patchCredential } from '../src/app/api/credenciales-docente/[id]/route';
import { POST as login } from '../src/app/api/auth/login-desktop/route';
import { POST as renew } from '../src/app/api/auth/renew/route';

const request = (path: string, token: string, method = 'GET', body?: unknown) => new NextRequest(`http://localhost${path}`, {
  method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', 'idempotency-key': randomUUID() },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const payload = async (response: Response) => ({ status: response.status, ...(await response.json()) });
const ctx = (id: number | string) => ({ params: { id: String(id) } });
const password = 'Laboratorio123!';
async function escenario(t: test.TestContext, asignada = true) {
  const slug = `lab-credential-${randomUUID()}`;
  const tenant = await prisma.tenant.create({ data: { slug, nombre: slug, status: 'ACTIVE' } });
  const foreign = await prisma.tenant.create({ data: { slug: `foreign-${slug}`, nombre: slug, status: 'ACTIVE' } });
  const lab = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: 'Laboratorio 401' } });
  const other = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: 'Laboratorio 402' } });
  const foreignLab = await prisma.laboratorio.create({ data: { tenantId: foreign.id, nombre: 'Otro tenant' } });
  const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: 'PC' } });
  const foreignType = await prisma.tipoEquipo.create({ data: { tenantId: foreign.id, nombre: 'PC' } });
  const credential = await prisma.credencialDocente.create({ data: {
    tenantId: tenant.id, username: slug, passwordHash: await hashPassword(password), ...(asignada ? { laboratorioId: lab.id } : {}),
  } });
  const admin = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `${slug}@example.test`, nombre: 'Admin', rut: slug, telefono: '1', rol: 'ADMIN', accountState: 'ACTIVE', emailVerificado: true,
  } });
  const adminSession = await issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: 'ADMIN', authEpoch: 0, email: admin.email });
  const credentialSession = await issueAccessSession({ kind: 'DESKTOP_CREDENTIAL', id: credential.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: 'DESKTOP_CREDENTIAL', authEpoch: credential.authEpoch, username: credential.username });
  const equipo = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, laboratorioId: lab.id, rol: 'ESTUDIANTE', codigoQR: `own-${slug}` } });
  const ajeno = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, laboratorioId: other.id, codigoQR: `other-${slug}` } });
  const foreignEquipo = await prisma.equipo.create({ data: { tenantId: foreign.id, tipoId: foreignType.id, laboratorioId: foreignLab.id, codigoQR: `foreign-${slug}` } });
  t.after(async () => {
    const tenantId = { in: [tenant.id, foreign.id] };
    await prisma.eventDelivery.deleteMany({ where: { tenantId } });
    await prisma.domainEvent.deleteMany({ where: { tenantId } });
    await prisma.auditLog.deleteMany({ where: { tenantId } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: { in: [admin.id, credential.id] } } });
    await prisma.principalRevocation.deleteMany({ where: { tenantId } });
    await prisma.sessionRevocation.deleteMany({ where: { tenantId } });
    await prisma.comentarioTicket.deleteMany({ where: { ticket: { tenantId } } });
    await prisma.historialEquipo.deleteMany({ where: { tenantId } });
    await prisma.ticketReapertura.deleteMany({ where: { tenantId } });
    await prisma.ticketEquipoItem.deleteMany({ where: { tenantId } });
    await prisma.ticket.deleteMany({ where: { tenantId } });
    await prisma.equipo.deleteMany({ where: { tenantId } });
    await prisma.credencialDocente.deleteMany({ where: { tenantId } });
    await prisma.tipoEquipo.deleteMany({ where: { tenantId } });
    await prisma.laboratorio.deleteMany({ where: { tenantId } });
    await prisma.usuario.deleteMany({ where: { tenantId } });
    await prisma.tenant.deleteMany({ where: { id: tenantId } });
  });
  return { tenant, foreign, lab, other, foreignLab, type, credential, equipo, ajeno, foreignEquipo, token: credentialSession.accessToken, adminToken: adminSession.accessToken };
}

test('an orphan credential has a clear laboratory error; login still succeeds and preserves historical tickets', async t => {
  const e = await escenario(t, false);
  const res = await payload(await createTicket(request('/api/tickets', e.token, 'POST', { tipo: 'FALLA', equipos: [{ equipoId: e.equipo.id }] })));
  assert.equal(res.status, 403); assert.equal(res.error.code, 'CREDENCIAL_SIN_LABORATORIO');
  const detalle = await payload(await getLab(request(`/api/laboratorios/desktop/${e.lab.id}`, e.token), ctx(e.lab.id)));
  assert.equal(detalle.error.code, 'CREDENCIAL_SIN_LABORATORIO');
  const authenticated = await payload(await login(request('/api/auth/login-desktop', '', 'POST', { username: e.credential.username, password })));
  assert.equal(authenticated.status, 200); assert.equal(authenticated.data.credential.laboratorio, null);
  const historical = await prisma.ticket.create({ data: { tenantId: e.tenant.id, titulo: 'Histórico', reportadoPor: e.credential.id, laboratorioId: e.other.id } });
  assert.equal((await getTicket(request(`/api/tickets/${historical.id}`, e.token), ctx(historical.id))).status, 200);
});

test('login, renewal and a laboratory with zero teacher PCs use direct laboratory membership', async t => {
  const e = await escenario(t);
  // Remove even the last student PC: opening an empty lab must still work.
  await prisma.equipo.update({ where: { id: e.equipo.id }, data: { laboratorioId: null } });
  const authenticated = await payload(await login(request('/api/auth/login-desktop', '', 'POST', { username: e.credential.username, password })));
  assert.equal(authenticated.status, 200); assert.equal(authenticated.data.credential.laboratorio.id, e.lab.id);
  assert.deepEqual(authenticated.data.credential.equiposAsignados, []);
  assert.equal((await getLab(request(`/api/laboratorios/desktop/${e.lab.id}`, e.token), ctx(e.lab.id))).status, 200);
  const future = await prisma.equipo.create({ data: { tenantId: e.tenant.id, tipoId: e.type.id, laboratorioId: e.lab.id, rol: 'ESTUDIANTE' } });
  assert.equal(future.credencialDocenteId, e.credential.id);
  const renewed = await payload(await renew(request('/api/auth/renew', authenticated.data.session.accessToken, 'POST', {})));
  assert.equal(renewed.status, 200); assert.equal(renewed.data.credential.laboratorio.id, e.lab.id);
  assert.deepEqual(renewed.data.credential.equiposAsignados.map((q: any) => q.id), [future.id]);
  assert.equal((await getEquipment(request(`/api/equipos_api/${future.id}`, e.token), ctx(future.id))).status, 200);
});

test('desktop equipment, lab, QR and reporting isolate both laboratories and tenants, including filter overrides', async t => {
  const e = await escenario(t);
  for (const [equipo, expected] of [[e.ajeno, 403], [e.foreignEquipo, 404]] as const) {
    assert.equal((await getEquipment(request(`/api/equipos_api/${equipo.id}`, e.token), ctx(equipo.id))).status, expected);
    assert.equal((await getQr(request(`/api/equipos_api/qr/${equipo.codigoQR}`, e.token), { params: { code: equipo.codigoQR! } })).status, expected);
    for (const tipo of ['FALLA', 'MANTENCION', 'SOLICITUD']) {
      const response = await createTicket(request('/api/tickets', e.token, 'POST', { tipo, titulo: 'Reporte de prueba', descripcionGeneral: 'Descripción de prueba', equipos: [{ equipoId: equipo.id }] }));
      assert.equal(response.status, tipo === 'MANTENCION' ? 400 : expected, `${tipo}: ${await response.text()}`);
    }
  }
  assert.equal((await getLab(request(`/api/laboratorios/desktop/${e.other.id}`, e.token), ctx(e.other.id))).status, 403);
  assert.equal((await getLab(request(`/api/laboratorios/desktop/${e.foreignLab.id}`, e.token), ctx(e.foreignLab.id))).status, 404);
  const filtered = await listEquipment(request(`/api/equipos_api?laboratorioId=${e.other.id}`, e.token));
  assert.deepEqual(await filtered.json(), []);
  assert.deepEqual((await payload(await listLabs(request('/api/laboratorios', e.token)))).data.map((l: any) => l.id), [e.lab.id]);
  const created = await payload(await createTicket(request('/api/tickets', e.token, 'POST', { tipo: 'FALLA', equipos: [{ equipoId: e.equipo.id }] })));
  assert.equal(created.status, 201, JSON.stringify(created));
});

test('stale layout snapshots cannot disclose equipment from a different laboratory', async t => {
  const e = await escenario(t);
  await prisma.laboratorio.update({ where: { id: e.lab.id }, data: { layoutJson: [[{ type: 'ESTUDIANTE', equipoId: e.ajeno.id, equipo: { id: e.ajeno.id, secreto: 'otro lab' } }]] } });
  const result = await payload(await getLab(request(`/api/laboratorios/desktop/${e.lab.id}`, e.token), ctx(e.lab.id)));
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.layoutJson, [[{ type: 'ESTUDIANTE' }]]);
  const list = await payload(await listLabs(request('/api/laboratorios', e.token)));
  assert.deepEqual(list.data[0].layoutJson, [[{ type: 'ESTUDIANTE' }]]);
  const detail = await payload(await getEquipment(request(`/api/equipos_api/${e.equipo.id}`, e.token), ctx(e.equipo.id)));
  assert.ok(!('layoutJson' in detail.data.laboratorio));
  const qr = await payload(await getQr(request(`/api/equipos_api/qr/${e.equipo.codigoQR}`, e.token), { params: { code: e.equipo.codigoQR! } }));
  assert.ok(!('layoutJson' in qr.data.laboratorio));
  // Legacy layouts may also keep an embedded snapshot after clearing its ID.
  await prisma.laboratorio.update({ where: { id: e.lab.id }, data: { layoutJson: [[
    { type: 'ESTUDIANTE', equipo: { id: e.ajeno.id } },
    { type: 'ESTUDIANTE', equipoId: null, equipo: { id: e.foreignEquipo.id } },
  ]] } });
  const withoutIds = await payload(await listLabs(request('/api/laboratorios', e.token)));
  assert.deepEqual(withoutIds.data[0].layoutJson, [[{ type: 'ESTUDIANTE' }, { type: 'ESTUDIANTE' }]]);
});

test('admin creates one credential per lab, derives description, and cannot assign another tenant', async t => {
  const e = await escenario(t);
  const create = (laboratorioId: number, username: string) => createCredential(request('/api/credenciales-docente', e.adminToken, 'POST', { laboratorioId, username, password, descripcion: 'ignorada' }));
  const created = await payload(await create(e.other.id, `new-${e.credential.username}`));
  assert.equal(created.status, 201); assert.equal(created.data.laboratorioId, e.other.id); assert.equal(created.data.descripcion, e.other.nombre);
  assert.equal((await create(e.other.id, `duplicate-${e.credential.username}`)).status, 409);
  assert.equal((await create(e.foreignLab.id, `foreign-${e.credential.username}`)).status, 404);
  assert.equal((await createCredential(request('/api/credenciales-docente', e.adminToken, 'POST', { username: 'sin-lab', password }))).status, 400);
  await assert.rejects(prisma.credencialDocente.create({ data: { tenantId: e.tenant.id, laboratorioId: e.lab.id, username: `db-${e.credential.username}`, passwordHash: 'unused' } }), (err: any) => err.code === 'P2002');
  await assert.rejects(prisma.credencialDocente.create({ data: { tenantId: e.tenant.id, laboratorioId: e.foreignLab.id, username: `cross-${e.credential.username}`, passwordHash: 'unused' } }), (err: any) => err.code === 'P2003');
  const rows = await payload(await listCredentials(request('/api/credenciales-docente', e.adminToken)));
  assert.ok(rows.data.every((c: any) => !('passwordHash' in c)));
  assert.equal(rows.data.find((c: any) => c.id === created.data.id).laboratorio.nombre, e.other.nombre);
});

test('assigning an orphan, resetting password and activation revoke prior sessions and keep ticket authorship', async t => {
  const e = await escenario(t, false);
  const historical = await prisma.ticket.create({ data: { tenantId: e.tenant.id, titulo: 'Histórico', estado: 'CERRADO', reportadoPor: e.credential.id, laboratorioId: e.other.id } });
  const historicalItem = await prisma.ticketEquipoItem.create({ data: { tenantId: e.tenant.id, ticketId: historical.id, equipoId: e.ajeno.id, descripcionFalla: 'Falla heredada', estado: 'CERRADO' } });
  const patch = (body: unknown) => patchCredential(request(`/api/credenciales-docente/${e.credential.id}`, e.adminToken, 'PATCH', body), ctx(e.credential.id));
  assert.equal((await patch({ laboratorioId: e.foreignLab.id })).status, 404);
  assert.equal((await patch({ laboratorioId: e.lab.id })).status, 200);
  assert.equal((await getEquipment(request(`/api/equipos_api/${e.equipo.id}`, e.token), ctx(e.equipo.id))).status, 401);
  assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipo.id } })).credencialDocenteId, e.credential.id);
  const nextPassword = 'NuevaClave123!';
  assert.equal((await patch({ password: nextPassword })).status, 200);
  assert.equal((await login(request('/api/auth/login-desktop', '', 'POST', { username: e.credential.username, password }))).status, 401);
  const authenticated = await payload(await login(request('/api/auth/login-desktop', '', 'POST', { username: e.credential.username, password: nextPassword })));
  assert.equal(authenticated.status, 200);
  assert.equal((await getTicket(request(`/api/tickets/${historical.id}`, authenticated.data.session.accessToken), ctx(historical.id))).status, 200);
  const historicalToken = authenticated.data.session.accessToken;
  assert.equal((await reopenTicket(request(`/api/tickets/${historical.id}/reabrir`, historicalToken, 'POST', { equiposSeleccionados: [historicalItem.id], motivo: 'Persiste el problema' }), ctx(historical.id))).status, 200);
  assert.equal((await commentTicket(request(`/api/tickets/${historical.id}/comentarios`, historicalToken, 'POST', { mensaje: 'El historial sigue disponible' }), ctx(historical.id))).status, 201);
  assert.equal((await patch({ activo: false })).status, 200);
  const inactive = await payload(await login(request('/api/auth/login-desktop', '', 'POST', { username: e.credential.username, password: nextPassword })));
  assert.equal(inactive.status, 401); assert.equal(inactive.error.message, 'Credenciales incorrectas');
  assert.equal((await patch({ activo: true })).status, 200);
  assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: historical.id } })).reportadoPor, e.credential.id);
});

test('per-PC credential assignment is rejected; the database projection always follows moves', async t => {
  const e = await escenario(t);
  const response = await updateEquipment(request(`/api/equipos_api/${e.equipo.id}`, e.adminToken, 'PUT', { credencialDocenteId: null }), ctx(e.equipo.id));
  assert.equal(response.status, 400);
  await prisma.equipo.update({ where: { id: e.ajeno.id }, data: { credencialDocenteId: e.credential.id } });
  assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: e.ajeno.id } })).credencialDocenteId, null);
  await prisma.equipo.update({ where: { id: e.equipo.id }, data: { laboratorioId: e.other.id } });
  assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipo.id } })).credencialDocenteId, null);
  assert.equal((await prisma.credencialDocente.findUniqueOrThrow({ where: { id: e.credential.id } })).laboratorioId, e.lab.id);
});


test('editing a ticket cannot add equipment from another lab or tenant', async t => {
  const e = await escenario(t);
  const created = await payload(await createTicket(request('/api/tickets', e.token, 'POST', { tipo: 'FALLA', equipos: [{ equipoId: e.equipo.id }] })));
  assert.equal(created.status, 201);
  const id = created.data.id;
  for (const [equipoId, status] of [[e.ajeno.id, 403], [e.foreignEquipo.id, 404]]) {
    const result = await editTicket(request(`/api/tickets/${id}/editar`, e.token, 'PATCH', { equiposAAgregar: [{ equipoId }] }), ctx(id));
    assert.equal(result.status, status);
  }
  assert.equal(await prisma.ticketEquipoItem.count({ where: { ticketId: id } }), 1);
  const future = await prisma.equipo.create({ data: { tenantId: e.tenant.id, tipoId: e.type.id, laboratorioId: e.lab.id } });
  const result = await editTicket(request(`/api/tickets/${id}/editar`, e.token, 'PATCH', { equiposAAgregar: [{ equipoId: future.id }] }), ctx(id));
  assert.equal(result.status, 200, await result.text());
});


test('concurrent creation/assignment keeps exactly one credential and a consistent equipment projection', async t => {
  const e = await escenario(t, false);
  const orphan = await prisma.credencialDocente.create({ data: { tenantId: e.tenant.id, username: `race-${e.credential.username}`, passwordHash: 'unused' } });
  const assignments = await Promise.all([e.credential.id, orphan.id].map(id => patchCredential(request(`/api/credenciales-docente/${id}`, e.adminToken, 'PATCH', { laboratorioId: e.lab.id }), ctx(id))));
  assert.deepEqual(assignments.map(r => r.status).sort(), [200, 409]);
  const owner = await prisma.credencialDocente.findUniqueOrThrow({ where: { tenantId_laboratorioId: { tenantId: e.tenant.id, laboratorioId: e.lab.id } } });
  assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipo.id } })).credencialDocenteId, owner.id);
  const creations = await Promise.all([1, 2].map(i => createCredential(request('/api/credenciales-docente', e.adminToken, 'POST', { laboratorioId: e.other.id, username: `create-race-${i}-${e.credential.username}`, password }))));
  assert.deepEqual(creations.map(r => r.status).sort(), [201, 409]);
});


test('assigning a credential while PCs are added or moved keeps the derived projection consistent', async t => {
  const e = await escenario(t, false);
  const [assigned, created, moved] = await Promise.all([
    patchCredential(request(`/api/credenciales-docente/${e.credential.id}`, e.adminToken, 'PATCH', { laboratorioId: e.lab.id }), ctx(e.credential.id)),
    createEquipment(request('/api/equipos_api', e.adminToken, 'POST', { tipoId: e.type.id, laboratorioId: e.lab.id })),
    updateEquipment(request(`/api/equipos_api/${e.ajeno.id}`, e.adminToken, 'PUT', { laboratorioId: e.lab.id }), ctx(e.ajeno.id)),
  ]);
  assert.equal(assigned.status, 200, await assigned.text());
  assert.equal(created.status, 201, await created.text());
  assert.equal(moved.status, 200, await moved.text());
  const equipment = await prisma.equipo.findMany({ where: { tenantId: e.tenant.id, laboratorioId: e.lab.id } });
  assert.equal(equipment.length, 3);
  assert.ok(equipment.every(q => q.credencialDocenteId === e.credential.id));
});
