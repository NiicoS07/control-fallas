import { PrismaClient, RolUsuario } from '@prisma/client';
import bcrypt from 'bcryptjs';

import {
  DEFAULT_TENANT_ID,
  DEFAULT_TENANT_NAME,
  DEFAULT_TENANT_SLUG,
} from '../packages/realtime-server/src/constants';
import { seedBaseCatalog } from '../packages/realtime-server/src/catalog-template';

const prisma = new PrismaClient();

async function main() {
  console.log('Iniciando seed de base de datos...');

  const adminEmail = process.env.ADMIN_EMAIL || 'admin@sistema.com';
  const adminPassword = process.env.ADMIN_PASSWORD || 'Admin123!';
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

  const adminExistente = await prisma.usuario.findFirst({
    where: { tenantId: tenant.id, rol: RolUsuario.ADMIN },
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
        rol: RolUsuario.ADMIN,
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
    console.log(`Password: ${adminPassword}`);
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

main()
  .catch((e) => {
    console.error('Error durante el seed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
