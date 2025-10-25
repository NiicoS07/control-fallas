import { PrismaClient, RolUsuario } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Iniciando seed de base de datos...');

  // Leer variables de entorno para el admin inicial
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@sistema.com';
  const adminPassword = process.env.ADMIN_PASSWORD || 'Admin123!';
  const adminNombre = process.env.ADMIN_NOMBRE || 'Administrador';
  const adminApellido = process.env.ADMIN_APELLIDO || 'Sistema';
  const adminRut = process.env.ADMIN_RUT || '12345678-9';
  const adminTelefono = process.env.ADMIN_TELEFONO || '912345678';

  // Verificar si ya existe un admin
  const adminExistente = await prisma.usuario.findFirst({
    where: { rol: RolUsuario.ADMIN },
  });

  if (adminExistente) {
    console.log('ℹ️  Ya existe un administrador en el sistema');
    console.log(`📧 Email: ${adminExistente.email}`);
    console.log(`👤 Nombre: ${adminExistente.nombre} ${adminExistente.apellido}`);
    console.log(`🆔 RUT: ${adminExistente.rut}`);
    return;
  }

  // Crear el hash de la contraseña
  const passwordHash = await bcrypt.hash(adminPassword, 12);

  // Crear el usuario admin
  const admin = await prisma.usuario.create({
    data: {
      email: adminEmail,
      passwordHash,
      rol: RolUsuario.ADMIN,
      nombre: adminNombre,
      apellido: adminApellido,
      rut: adminRut,
      telefono: adminTelefono,
      emailVerificado: true,
      activo: true,
    },
  });

  console.log('✅ Primer administrador creado exitosamente');
  console.log('═══════════════════════════════════════════');
  console.log(`📧 Email: ${admin.email}`);
  console.log(`🔑 Password: ${adminPassword}`);
  console.log(`👤 Nombre: ${admin.nombre} ${admin.apellido}`);
  console.log(`🆔 RUT: ${admin.rut}`);
  console.log(`📱 Teléfono: ${admin.telefono}`);
  console.log('═══════════════════════════════════════════');
  console.log('⚠️  IMPORTANTE: Cambia esta contraseña inmediatamente después del primer login');
  console.log('');
}

main()
  .catch((e) => {
    console.error('❌ Error durante el seed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
