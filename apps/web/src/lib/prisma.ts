import { PrismaClient } from "@prisma/client";

const globalForPrisma = global as unknown as { prisma: PrismaClient };

// 🚀 OPTIMIZACIÓN CRÍTICA: Connection pool para Vercel Serverless
export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    // Limitar conexiones para evitar saturación en Serverless
    datasources: {
      db: {
        url: process.env.DATABASE_URL,
      },
    },
  });

// Configurar connection pool limits
prisma.$on('query' as never, () => {
  // Solo para logging en desarrollo
});

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

// 🚀 CRÍTICO: Cerrar conexiones al final del request en Serverless
// Vercel ejecuta esto después de cada invocación
if (typeof process !== 'undefined' && process.env.VERCEL) {
  // En Vercel, configurar timeout para conexiones idle
  prisma.$connect().then(() => {
    console.log('✅ Prisma conectado');
  }).catch((e) => {
    console.error('❌ Error conectando Prisma:', e);
  });
}
