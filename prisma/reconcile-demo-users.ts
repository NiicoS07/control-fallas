/**
 * One-off, idempotent reconciliation for an environment whose database predates
 * the tenant lifecycle migration (Azure demo VM):
 *  - tenant_default (INACAP) and its already-activated users become ACTIVE
 *    (the migration defaults them to PREPARATION / INVITED, which blocks login);
 *  - DUOC is provisioned from the INACAP catalog;
 *  - one ADMIN and one SOPORTE_TECNICO per institution and one platform SUPERADMIN, all with a known
 *    demo password;
 *  - the base maintenance categories (RF040) exist in both institutions: a
 *    database that predates the registro-de-mantenciones migration has none,
 *    and the quick form is unusable without them.
 * Everything runs in one transaction. Usage (from repo root, DATABASE_URL set):
 *   npx tsx prisma/reconcile-demo-users.ts
 */
import { createHash } from 'crypto';
import { PrismaClient, RolUsuario, TenantStatus, UserAccountState } from '@prisma/client';
import bcrypt from 'bcryptjs';

import { DEFAULT_TENANT_ID } from '../packages/realtime-server/src/constants';
import { BASE_FAILURE_TYPES, BASE_MAINTENANCE_CATEGORIES } from '../packages/realtime-server/src/catalog-template';
import { provisionTenant } from '../packages/realtime-server/src/provision-tenant';
import { solidColorPng1x1 } from '../packages/realtime-server/src/branding-seed-assets';

const prisma = new PrismaClient();

const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? '1234';
const SUPERADMIN_EMAIL = process.env.SUPERADMIN_EMAIL ?? 'nicolas.esparza296@gmail.com';
const INSTITUTIONS = [
  {
    id: DEFAULT_TENANT_ID, slug: 'inacap', nombre: 'INACAP', adminEmail: 'admin@inacapmail.cl', adminRut: '11111111-1',
    supportEmail: 'soporte01@inacapmail.cl', supportRut: '11111111-2',
  },
  {
    id: null, slug: 'duoc', nombre: 'DUOC UC', adminEmail: 'admin@duocmail.cl', adminRut: '22222222-2',
    supportEmail: 'soporte01@duocmail.cl', supportRut: '22222222-3',
  },
] as const;

async function main() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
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
          status: TenantStatus.ACTIVE,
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
        update: { tenantId: tenant.id, rol: RolUsuario.ADMIN, accountState: UserAccountState.ACTIVE, emailVerificado: true, activo: true },
        create: {
          tenantId: tenant.id, email: inst.adminEmail, rol: RolUsuario.ADMIN, nombre: 'Administrador', apellido: inst.nombre,
          rut: inst.adminRut, telefono: '900000000', emailVerificado: true, activo: true, accountState: UserAccountState.ACTIVE,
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
        update: { tenantId: tenant.id, rol: RolUsuario.SOPORTE_TECNICO, accountState: UserAccountState.ACTIVE, emailVerificado: true, activo: true },
        create: {
          tenantId: tenant.id, email: inst.supportEmail, rol: RolUsuario.SOPORTE_TECNICO, nombre: 'Soporte', apellido: inst.nombre,
          rut: inst.supportRut, telefono: '900000000', emailVerificado: true, activo: true, accountState: UserAccountState.ACTIVE,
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
      where: { accountState: UserAccountState.INVITED, emailVerificado: true, activo: true, authCredential: { passwordHash: { not: null } } },
      data: { accountState: UserAccountState.ACTIVE },
    });
    console.log(`Usuarios existentes activados: ${activated.count}`);

    // Platform identity: tenantId null. PushDevice is tied to (tenantId, user), so
    // devices registered while the user was a tenant ADMIN must go.
    const existing = await tx.usuario.findUnique({ where: { email: SUPERADMIN_EMAIL } });
    let superadminId: string;
    if (existing) {
      await tx.pushDevice.deleteMany({ where: { expectedUserId: existing.id } });
      await tx.session.deleteMany({ where: { userId: existing.id } });
      const updated = await tx.usuario.update({
        where: { id: existing.id },
        data: {
          tenantId: null, rol: RolUsuario.SUPERADMIN, accountState: UserAccountState.ACTIVE,
          emailVerificado: true, activo: true, authEpoch: { increment: 1 },
        },
      });
      superadminId = updated.id;
    } else {
      const created = await tx.usuario.create({
        data: {
          tenantId: null, email: SUPERADMIN_EMAIL, rol: RolUsuario.SUPERADMIN, nombre: 'Nicolás', apellido: 'Esparza',
          rut: 'superadmin-1', telefono: '900000000', emailVerificado: true, activo: true, accountState: UserAccountState.ACTIVE,
        },
      });
      superadminId = created.id;
    }
    await tx.authCredential.upsert({
      where: { userId: superadminId },
      update: { passwordHash, passwordChangedAt: now, credentialVersion: { increment: 1 } },
      create: { userId: superadminId, passwordHash, passwordChangedAt: now },
    });
  }, { maxWait: 20_000, timeout: 120_000 });
}

async function ensureDuoc() {
  if (await prisma.tenant.findUnique({ where: { slug: 'duoc' } })) return;
  const result = await provisionTenant(prisma, { slug: 'duoc', nombre: 'DUOC UC', sourceTenantId: DEFAULT_TENANT_ID });
  console.log('DUOC provisionado:', JSON.stringify(result.cloned));
}

ensureDuoc()
  .then(main)
  .then(() => console.log('Reconciliación completa'))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
