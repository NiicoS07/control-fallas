import { createHash } from 'crypto';
import type { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { requireScriptPassword, ScriptSafetyError } from './script-safety';

import {
  DEFAULT_TENANT_ID,
  DEFAULT_TENANT_NAME,
  DEFAULT_TENANT_SLUG,
} from '../packages/realtime-server/src/constants';
import { seedBaseCatalog } from '../packages/realtime-server/src/catalog-template';
import { solidColorPng1x1 } from '../packages/realtime-server/src/branding-seed-assets';

async function seed(prisma: PrismaClient, adminPassword: string) {
  console.log('Iniciando seed de base de datos...');

  const adminEmail = process.env.ADMIN_EMAIL || 'admin@sistema.com';
  const adminNombre = process.env.ADMIN_NOMBRE || 'Administrador';
  const adminApellido = process.env.ADMIN_APELLIDO || 'Sistema';
  const adminRut = process.env.ADMIN_RUT || '12345678-9';
  const adminTelefono = process.env.ADMIN_TELEFONO || '912345678';

  const tenant = await prisma.tenant.upsert({
    where: { id: DEFAULT_TENANT_ID },
    update: {
      slug: DEFAULT_TENANT_SLUG,
      nombre: DEFAULT_TENANT_NAME,
      activo: true,
    },
    create: {
      id: DEFAULT_TENANT_ID,
      slug: DEFAULT_TENANT_SLUG,
      nombre: DEFAULT_TENANT_NAME,
      activo: true,
    },
  });

  // Identidad visual por defecto (azul de marca Control de Fallas) publicada y cuotas explícitas para el tenant por
  // defecto (Dashboard Super Admin: TenantBranding/TenantQuota nunca ilimitados).
  // El logo se genera in-process (bootstrap controlado), nunca desde una ruta
  // de filesystem leída en runtime.
  const defaultLogoBytes = solidColorPng1x1(0x1d, 0x3a, 0x6b);
  const defaultLogoSha256 = createHash('sha256').update(defaultLogoBytes).digest('hex');
  const defaultLogoAsset = await prisma.tenantBrandingAsset.upsert({
    where: { tenantId_sha256: { tenantId: tenant.id, sha256: defaultLogoSha256 } },
    update: {},
    create: {
      tenantId: tenant.id,
      sha256: defaultLogoSha256,
      mimeType: 'image/png',
      bytes: defaultLogoBytes,
      byteLength: defaultLogoBytes.length,
    },
  });
  await prisma.tenantBranding.upsert({
    where: { tenantId: tenant.id },
    update: {},
    create: {
      tenantId: tenant.id,
      primaryColor: '#1D3A6B',
      accentColor: '#2F5FB8',
      secondaryColor: '#1D3A6B',
      logoAssetId: defaultLogoAsset.id,
    },
  });
  await prisma.tenantQuota.upsert({
    where: { tenantId: tenant.id },
    update: {},
    create: { tenantId: tenant.id, maxAdmins: 5, maxSupportUsers: 10, maxEquipment: 500, maxSpaces: 50 },
  });

  const adminExistente = await prisma.usuario.findFirst({
    where: { tenantId: tenant.id, rol: 'ADMIN' },
  });

  if (adminExistente) {
    console.log('Ya existe un administrador en el sistema');
    console.log(`Email: ${adminExistente.email}`);
    console.log(`Nombre: ${adminExistente.nombre} ${adminExistente.apellido}`);
    console.log(`RUT: ${adminExistente.rut}`);
  } else {
    const passwordHash = await bcrypt.hash(adminPassword, 12);

    const admin = await prisma.usuario.create({
      data: {
        tenantId: tenant.id,
        email: adminEmail,
        rol: 'ADMIN',
        nombre: adminNombre,
        apellido: adminApellido,
        rut: adminRut,
        telefono: adminTelefono,
        emailVerificado: true,
        activo: true,
        authCredential: {
          create: {
            passwordHash,
            passwordChangedAt: new Date(),
          },
        },
      },
    });

    console.log('Administrador creado exitosamente');
    console.log('-------------------------------------------');
    console.log(`Email: ${admin.email}`);
    console.log(`Nombre: ${admin.nombre} ${admin.apellido}`);
    console.log(`RUT: ${admin.rut}`);
    console.log(`Teléfono: ${admin.telefono}`);
    console.log('-------------------------------------------');
    console.log('IMPORTANTE: Cambia esta contraseña inmediatamente después del primer login');
  }

  console.log('Creando catálogo base del tenant...');
  await prisma.$transaction((tx) => seedBaseCatalog(tx, tenant.id));
  console.log('Catálogo base creado exitosamente');
}

async function main() {
  // Validar antes de crear el cliente: nunca aceptar un fallback del entorno.
  const adminPassword = requireScriptPassword(process.env, 'ADMIN_PASSWORD');
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient();
  try {
    await seed(prisma, adminPassword);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof ScriptSafetyError ? error.message : 'Error durante el seed; no se completó la operación.');
  process.exitCode = 1;
});
