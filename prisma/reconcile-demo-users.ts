/**
 * Reconciliación exclusiva para bases locales de demostración cf_demo_*.
 * Requiere NODE_ENV=development, CF_ENVIRONMENT_NAME=development,
 * ALLOW_DEMO_RECONCILIATION=1 y DEMO_PASSWORD explícita y válida.
 * Solo configura cuentas ADMIN/SOPORTE de las instituciones demo;
 * nunca crea, convierte ni modifica cuentas SUPERADMIN.
 */
import { createHash } from 'crypto';
import type { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { requireDemoConfiguration, ScriptSafetyError } from './script-safety';

import { DEFAULT_TENANT_ID } from '../packages/realtime-server/src/constants';
import { BASE_FAILURE_TYPES, BASE_MAINTENANCE_CATEGORIES } from '../packages/realtime-server/src/catalog-template';
import { provisionTenant } from '../packages/realtime-server/src/provision-tenant';
import { solidColorPng1x1 } from '../packages/realtime-server/src/branding-seed-assets';

const INSTITUTIONS = [
  {
    id: DEFAULT_TENANT_ID, slug: 'inacap', nombre: 'INACAP', adminEmail: 'admin@inacap.example.test', adminRut: '11111111-1',
    supportEmail: 'soporte01@inacap.example.test', supportRut: '11111111-2',
  },
  {
    id: null, slug: 'duoc', nombre: 'DUOC UC', adminEmail: 'admin@duoc.example.test', adminRut: '22222222-2',
    supportEmail: 'soporte01@duoc.example.test', supportRut: '22222222-3',
  },
] as const;

async function reconcile(prisma: PrismaClient, password: string) {
  const passwordHash = await bcrypt.hash(password, 12);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await assertDemoUsersAreTenantScoped(tx);
    for (const inst of INSTITUTIONS) {
      let tenant = await tx.tenant.findUnique({ where: { slug: inst.slug } });
      if (!tenant) {
        if (inst.id) throw new Error(`Tenant ${inst.slug} (${inst.id}) no existe`);
        // ensureDuoc() already provisioned it before this transaction.
        throw new Error(`Tenant ${inst.slug} no existe`);
      }

      tenant = await tx.tenant.update({
        where: { id: tenant.id },
        data: {
          status: 'ACTIVE',
          provisionedAt: tenant.provisionedAt ?? now,
          firstActivatedAt: tenant.firstActivatedAt ?? now,
        },
      });

      const logo = solidColorPng1x1(0x1d, 0x3a, 0x6b);
      const sha256 = createHash('sha256').update(logo).digest('hex');
      const asset = await tx.tenantBrandingAsset.upsert({
        where: { tenantId_sha256: { tenantId: tenant.id, sha256 } },
        update: {},
        create: { tenantId: tenant.id, sha256, mimeType: 'image/png', bytes: logo, byteLength: logo.length },
      });
      await tx.tenantBranding.upsert({
        where: { tenantId: tenant.id },
        update: {},
        create: { tenantId: tenant.id, primaryColor: '#1D3A6B', accentColor: '#2F5FB8', secondaryColor: '#1D3A6B', logoAssetId: asset.id },
      });
      await tx.tenantQuota.upsert({
        where: { tenantId: tenant.id },
        update: {},
        create: { tenantId: tenant.id, maxAdmins: 5, maxSupportUsers: 10, maxEquipment: 500, maxSpaces: 50 },
      });

      const admin = await tx.usuario.upsert({
        where: { email: inst.adminEmail },
        update: { tenantId: tenant.id, rol: 'ADMIN', accountState: 'ACTIVE', emailVerificado: true, activo: true },
        create: {
          tenantId: tenant.id, email: inst.adminEmail, rol: 'ADMIN', nombre: 'Administrador', apellido: inst.nombre,
          rut: inst.adminRut, telefono: '900000000', emailVerificado: true, activo: true, accountState: 'ACTIVE',
        },
      });
      await tx.authCredential.upsert({
        where: { userId: admin.id },
        update: { passwordHash, passwordChangedAt: now, credentialVersion: { increment: 1 } },
        create: { userId: admin.id, passwordHash, passwordChangedAt: now },
      });
      await tx.tenant.update({ where: { id: tenant.id }, data: { primaryAdminId: admin.id } });

      const support = await tx.usuario.upsert({
        where: { email: inst.supportEmail },
        update: { tenantId: tenant.id, rol: 'SOPORTE_TECNICO', accountState: 'ACTIVE', emailVerificado: true, activo: true },
        create: {
          tenantId: tenant.id, email: inst.supportEmail, rol: 'SOPORTE_TECNICO', nombre: 'Soporte', apellido: inst.nombre,
          rut: inst.supportRut, telefono: '900000000', emailVerificado: true, activo: true, accountState: 'ACTIVE',
        },
      });
      await tx.authCredential.upsert({
        where: { userId: support.id },
        update: { passwordHash, passwordChangedAt: now, credentialVersion: { increment: 1 } },
        create: { userId: support.id, passwordHash, passwordChangedAt: now },
      });

      // RF039: el catálogo que ya existía quedó entero como FALLA al migrar
      // (es el default de la columna nueva). Reencauza las entradas base para
      // que mouse y teclado aparezcan como mantención en los tenants demo.
      for (const failureType of BASE_FAILURE_TYPES) {
        await tx.tipoFalla.updateMany({
          where: { tenantId: tenant.id, nombre: failureType.nombre },
          data: { tipoReporte: failureType.tipoReporte },
        });
      }

      // El catálogo de mantenciones (RF040) no existe en una base anterior a
      // su migración, y DUOC lo clona de INACAP antes de que INACAP lo tenga.
      for (const category of BASE_MAINTENANCE_CATEGORIES) {
        await tx.categoriaMantencion.upsert({
          where: { tenantId_nombre: { tenantId: tenant.id, nombre: category.nombre } },
          update: { descripcion: category.descripcion, activo: true },
          create: { tenantId: tenant.id, ...category },
        });
      }
    }

    // Users that were already usable before the lifecycle migration.
    const activated = await tx.usuario.updateMany({
      where: {
        tenant: { slug: { in: INSTITUTIONS.map(institution => institution.slug) } },
        rol: { in: ['ADMIN', 'SOPORTE_TECNICO'] },
        accountState: 'INVITED',
        emailVerificado: true,
        activo: true,
        authCredential: { passwordHash: { not: null } },
      },
      data: { accountState: 'ACTIVE' },
    });
    console.log(`Usuarios existentes activados: ${activated.count}`);

  }, { maxWait: 20_000, timeout: 120_000, isolationLevel: 'Serializable' });
}

async function ensureDuoc(prisma: PrismaClient) {
  if (await prisma.tenant.findUnique({ where: { slug: 'duoc' } })) return;
  const result = await provisionTenant(prisma, { slug: 'duoc', nombre: 'DUOC UC', sourceTenantId: DEFAULT_TENANT_ID });
  console.log('DUOC provisionado:', JSON.stringify(result.cloned));
}

async function assertDemoUsersAreTenantScoped(client: Pick<PrismaClient, 'usuario'>) {
  const users = await client.usuario.findMany({
    where: { email: { in: INSTITUTIONS.flatMap(institution => [institution.adminEmail, institution.supportEmail]) } },
    select: { email: true, rol: true, tenant: { select: { slug: true } } },
  });
  for (const user of users) {
    const expected = INSTITUTIONS.find(institution => institution.adminEmail === user.email || institution.supportEmail === user.email);
    if (user.rol === 'SUPERADMIN' || user.tenant?.slug !== expected?.slug) {
      throw new ScriptSafetyError('Una cuenta demo coincide con una identidad de plataforma o de otra institución; no se modificará ninguna cuenta.');
    }
  }
}

async function main() {
  const { password } = requireDemoConfiguration(process.env);
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient();
  try {
    // Detectar colisiones antes de provisionar o escribir datos.
    await assertDemoUsersAreTenantScoped(prisma);
    await ensureDuoc(prisma);
    await reconcile(prisma, password);
    console.log('Reconciliación local completa; las identidades de plataforma no se modificaron.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof ScriptSafetyError ? error.message : 'Error durante la reconciliación local; no se completó la operación.');
  process.exitCode = 1;
});
