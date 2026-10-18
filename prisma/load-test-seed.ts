// Seed de volumen para la prueba de carga RNF09/RNF10/RNF14 (acceptance/load).
// Un solo tenant aislado, nunca el tenant por defecto, con un tamaño
// realista: ~10 laboratorios, ~300 equipos, ~500 tickets históricos y ~20
// abiertos, 40 cuentas web (admin/soporte) y 10 credenciales de escritorio.
import bcrypt from 'bcryptjs';
import { PrismaClient, RolUsuario } from '@prisma/client';

import { seedBaseCatalog } from '../packages/realtime-server/src/catalog-template';

const prisma = new PrismaClient();

const TENANT_ID = process.env.LOAD_TEST_TENANT_ID || 'tenant_loadtest';
const TENANT_SLUG = process.env.LOAD_TEST_TENANT_SLUG || 'loadtest';
const PASSWORD = process.env.LOAD_TEST_PASSWORD || 'LoadTest123!';
const LABS = Number(process.env.LOAD_TEST_LABS || 10);
const EQUIPOS = Number(process.env.LOAD_TEST_EQUIPOS || 300);
const TICKETS_HISTORICOS = Number(process.env.LOAD_TEST_TICKETS_HISTORICOS || 500);
const TICKETS_ABIERTOS = Number(process.env.LOAD_TEST_TICKETS_ABIERTOS || 20);
const WEB_ADMINS = Number(process.env.LOAD_TEST_ADMINS || 10);
const WEB_SOPORTE = Number(process.env.LOAD_TEST_SOPORTE || 30);
const DESKTOP_CREDS = Number(process.env.LOAD_TEST_DESKTOP || 10);

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pastDate(daysAgoMax: number): Date {
  const days = Math.random() * daysAgoMax;
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

async function main() {
  const passwordHash = await bcrypt.hash(PASSWORD, 12);

  const tenant = await prisma.tenant.upsert({
    where: { id: TENANT_ID },
    update: { slug: TENANT_SLUG, nombre: 'Prueba de carga RNF10', status: 'ACTIVE', accessEpoch: 0 },
    create: { id: TENANT_ID, slug: TENANT_SLUG, nombre: 'Prueba de carga RNF10', status: 'ACTIVE', accessEpoch: 0 },
  });

  await prisma.$transaction((tx) => seedBaseCatalog(tx, tenant.id));
  const tipoEquipo = await prisma.tipoEquipo.findFirstOrThrow({ where: { tenantId: tenant.id, nombre: 'PC' } });
  const marca = await prisma.marca.findFirstOrThrow({ where: { tenantId: tenant.id, nombre: 'Genérica' } });
  const modelo = await prisma.modelo.findFirstOrThrow({ where: { tenantId: tenant.id, nombre: 'Modelo genérico' } });
  const tiposFalla = await prisma.tipoFalla.findMany({ where: { tenantId: tenant.id, tipoReporte: 'FALLA' } });

  // --- Pisos y laboratorios ---------------------------------------------
  const pisosCount = Math.max(1, Math.ceil(LABS / 4));
  const pisos = [];
  for (let i = 1; i <= pisosCount; i++) {
    pisos.push(await prisma.piso.create({
      data: { tenantId: tenant.id, numero: i, tipo: 'LABORATORIO', nombre: `Piso ${i}` },
    }));
  }

  const laboratorios = [];
  for (let i = 1; i <= LABS; i++) {
    const piso = pisos[(i - 1) % pisos.length];
    laboratorios.push(await prisma.laboratorio.create({
      data: { tenantId: tenant.id, nombre: `Laboratorio ${i}`, numero: String(i), pisoId: piso.id },
    }));
  }

  // --- Credenciales de escritorio (una por laboratorio) ------------------
  const credenciales = [];
  for (let i = 1; i <= DESKTOP_CREDS; i++) {
    const laboratorio = laboratorios[(i - 1) % laboratorios.length];
    credenciales.push(await prisma.credencialDocente.upsert({
      where: { username: `load-desktop-${String(i).padStart(2, '0')}` },
      update: { passwordHash, activo: true, tenantId: tenant.id },
      create: {
        tenantId: tenant.id,
        username: `load-desktop-${String(i).padStart(2, '0')}`,
        passwordHash,
        activo: true,
        descripcion: laboratorio.nombre,
      },
    }));
    // Marca cuál laboratorio es "suyo" para efectos de la carga: el primer
    // equipo de ese laboratorio queda asignado a la credencial.
  }

  // --- Equipos -------------------------------------------------------------
  const equipos = [];
  for (let i = 1; i <= EQUIPOS; i++) {
    const laboratorio = laboratorios[(i - 1) % laboratorios.length];
    equipos.push(await prisma.equipo.create({
      data: {
        tenantId: tenant.id,
        tipoId: tipoEquipo.id,
        marcaId: marca.id,
        modeloId: modelo.id,
        laboratorioId: laboratorio.id,
        estadoOperativo: 'ACTIVO',
        estadoTecnico: 'OK',
        codigoQR: `LOADQR-${i}`,
      },
    }));
  }

  // Asigna, por laboratorio con credencial, varios equipos a su credencial
  // (define el espacio desde el que esa credencial puede reportar, RF007/RF011;
  // `GET /api/equipos_api` para una credencial de escritorio solo devuelve sus
  // propios equipos, así que necesita más de uno para poder crear varios
  // tickets sin chocar con "el equipo ya tiene un ticket activo").
  const ASIGNADOS_POR_CREDENCIAL = 10;
  for (let i = 0; i < credenciales.length; i++) {
    const laboratorio = laboratorios[i % laboratorios.length];
    const propios = equipos.filter((eq) => eq.laboratorioId === laboratorio.id).slice(0, ASIGNADOS_POR_CREDENCIAL);
    for (const equipo of propios) {
      await prisma.equipo.update({
        where: { tenantId_id: { tenantId: tenant.id, id: equipo.id } },
        data: { credencialDocenteId: credenciales[i].id, rol: 'DOCENTE' },
      });
    }
  }

  // --- Usuarios web (admin / soporte) --------------------------------------
  const usuarios: { email: string; rol: RolUsuario }[] = [];
  for (let i = 1; i <= WEB_ADMINS; i++) {
    const email = `load-admin-${String(i).padStart(2, '0')}@loadtest.local`;
    await prisma.usuario.upsert({
      where: { email },
      update: { authCredential: { upsert: { update: { passwordHash }, create: { passwordHash } } } },
      create: {
        tenantId: tenant.id,
        email,
        rol: RolUsuario.ADMIN,
        nombre: `Admin Carga ${i}`,
        rut: `1${String(1000000 + i)}-0`,
        telefono: '900000000',
        emailVerificado: true,
        accountState: 'ACTIVE',
        authCredential: { create: { passwordHash, passwordChangedAt: new Date() } },
      },
    });
    usuarios.push({ email, rol: RolUsuario.ADMIN });
  }
  for (let i = 1; i <= WEB_SOPORTE; i++) {
    const email = `load-soporte-${String(i).padStart(2, '0')}@loadtest.local`;
    await prisma.usuario.upsert({
      where: { email },
      update: { authCredential: { upsert: { update: { passwordHash }, create: { passwordHash } } } },
      create: {
        tenantId: tenant.id,
        email,
        rol: RolUsuario.SOPORTE_TECNICO,
        nombre: `Soporte Carga ${i}`,
        rut: `2${String(1000000 + i)}-0`,
        telefono: '900000000',
        emailVerificado: true,
        accountState: 'ACTIVE',
        authCredential: { create: { passwordHash, passwordChangedAt: new Date() } },
      },
    });
    usuarios.push({ email, rol: RolUsuario.SOPORTE_TECNICO });
  }
  const soporteUsers = await prisma.usuario.findMany({ where: { tenantId: tenant.id, rol: RolUsuario.SOPORTE_TECNICO } });

  // --- Tickets históricos (cerrados/cancelados) ----------------------------
  const estadosHistoricos = ['CERRADO', 'CERRADO', 'CERRADO', 'CERRADO', 'CANCELADO'] as const;
  for (let i = 1; i <= TICKETS_HISTORICOS; i++) {
    const equipo = pick(equipos);
    const fechaReporte = pastDate(365);
    const estado = pick([...estadosHistoricos]);
    const soporte = pick(soporteUsers);
    await prisma.ticket.create({
      data: {
        tenantId: tenant.id,
        titulo: `Falla histórica #${i}`,
        estado,
        tipo: 'FALLA',
        prioridad: pick(['BAJA', 'MEDIA', 'ALTA']),
        reportadoPorNombre: 'Carga histórica',
        laboratorioId: equipo.laboratorioId,
        asignadoA: soporte.id,
        asignadoANombre: soporte.nombre,
        fechaReporte,
        fechaCierre: new Date(fechaReporte.getTime() + Math.random() * 5 * 24 * 60 * 60 * 1000),
        itemsEquipo: {
          create: {
            equipoId: equipo.id,
            tipoFallaId: tiposFalla.length ? pick(tiposFalla).id : null,
            descripcionFalla: 'Falla histórica generada por el seed de carga',
            descripcionFallaOriginal: 'Falla histórica generada por el seed de carga',
            estado: estado === 'CANCELADO' ? 'CANCELADO' : 'CERRADO',
          },
        },
        comentarios: {
          create: [
            { autorId: soporte.id, autorNombre: soporte.nombre, autorTipo: 'SOPORTE_TECNICO', mensaje: 'Revisado y cerrado.' },
          ],
        },
      },
    });
  }

  // --- Tickets abiertos (trabajo en curso, para tablero/mapa/estadísticas) -
  // Cada ticket abierto queda reportado por la credencial de escritorio
  // "dueña" de ese laboratorio: `authorize()` (TICKET_COMMENT) solo permite
  // comentar a admin/soporte-asignado/credencial-que-reportó, así que un
  // reportadoPor nulo haría que CUALQUIER credencial de carga reciba 403 al
  // intentar comentar (se detectó corriendo realtime-latency.mjs contra el
  // entorno real).
  const laboratorioACredencial = new Map(laboratorios.map((lab, i) => [lab.id, credenciales[i % credenciales.length]]));
  const equiposAbiertos = equipos.slice(0, Math.min(TICKETS_ABIERTOS, equipos.length));
  const ticketsAbiertos: { id: number; username: string }[] = [];
  for (let i = 0; i < TICKETS_ABIERTOS; i++) {
    const equipo = equiposAbiertos[i % equiposAbiertos.length];
    const soporte = pick(soporteUsers);
    const credencialDueña = laboratorioACredencial.get(equipo.laboratorioId!);
    const ticketAbierto = await prisma.ticket.create({
      data: {
        tenantId: tenant.id,
        titulo: `Falla abierta #${i + 1}`,
        estado: pick(['PENDIENTE', 'EN_REVISION']),
        tipo: 'FALLA',
        prioridad: pick(['MEDIA', 'ALTA']),
        reportadoPor: credencialDueña?.id ?? null,
        reportadoPorNombre: credencialDueña?.descripcion ?? 'Carga abierta',
        laboratorioId: equipo.laboratorioId,
        asignadoA: soporte.id,
        asignadoANombre: soporte.nombre,
        fechaReporte: pastDate(3),
        itemsEquipo: {
          create: {
            equipoId: equipo.id,
            tipoFallaId: tiposFalla.length ? pick(tiposFalla).id : null,
            descripcionFalla: 'Falla abierta generada por el seed de carga',
            descripcionFallaOriginal: 'Falla abierta generada por el seed de carga',
          },
        },
      },
    });
    await prisma.equipo.update({
      where: { tenantId_id: { tenantId: tenant.id, id: equipo.id } },
      data: { estadoTecnico: 'FALLA_REPORTADA' },
    });
    if (credencialDueña) ticketsAbiertos.push({ id: ticketAbierto.id, username: credencialDueña.username });
  }

  const resumen = {
    status: 'pass',
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    password: PASSWORD,
    laboratorios: laboratorios.map((l) => l.id),
    webUsers: usuarios,
    desktopCredentials: credenciales.map((c) => c.username),
    ticketsAbiertos,
    counts: { laboratorios: laboratorios.length, equipos: equipos.length, ticketsHistoricos: TICKETS_HISTORICOS, ticketsAbiertos: TICKETS_ABIERTOS },
  };
  process.stdout.write(`${JSON.stringify(resumen)}\n`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
