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

  // Seed de tipos de falla
  console.log('🌱 Creando tipos de falla predefinidos...');

  const tiposFalla = [
    { nombre: 'Hardware', descripcion: 'Problemas físicos del equipo' },
    { nombre: 'Software', descripcion: 'Problemas con programas o sistema operativo' },
    { nombre: 'Red', descripcion: 'Problemas de conectividad o internet' },
    { nombre: 'Mouse', descripcion: 'Problemas con el mouse' },
    { nombre: 'Teclado', descripcion: 'Problemas con el teclado' },
    { nombre: 'Monitor', descripcion: 'Problemas con la pantalla o monitor' },
    { nombre: 'Audio', descripcion: 'Problemas con sonido o parlantes' },
    { nombre: 'Impresora', descripcion: 'Problemas con impresora' },
    { nombre: 'Proyector', descripcion: 'Problemas con proyector' },
    { nombre: 'Otro', descripcion: 'Otro tipo de falla' },
  ];

  for (const tipo of tiposFalla) {
    await prisma.tipoFalla.upsert({
      where: { nombre: tipo.nombre },
      update: {},
      create: tipo,
    });
  }

  console.log('✅ Tipos de falla creados exitosamente');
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
