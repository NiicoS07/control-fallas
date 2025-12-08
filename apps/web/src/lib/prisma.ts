import { PrismaClient } from "@prisma/client";

const globalForPrisma = global as unknown as { prisma: PrismaClient };

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

// Siempre usar la misma instancia global para evitar múltiples conexiones
if (!globalForPrisma.prisma) {
  globalForPrisma.prisma = prisma;
}

// En producción (Vercel), desconectar después de cada request para liberar conexiones
if (process.env.NODE_ENV === "production") {
  // Setear un timeout para cerrar conexiones idle
  const IDLE_TIMEOUT = 10000; // 10 segundos
  let disconnectTimer: NodeJS.Timeout | null = null;

  const resetDisconnectTimer = () => {
    if (disconnectTimer) {
      clearTimeout(disconnectTimer);
    }
    disconnectTimer = setTimeout(async () => {
      try {
        await prisma.$disconnect();
        console.log('🔌 Conexión Prisma desconectada por inactividad');
      } catch (e) {
        // Ignorar errores de desconexión
      }
    }, IDLE_TIMEOUT);
  };

  // Hook into Prisma middleware para resetear el timer en cada query
  prisma.$use(async (params, next) => {
    resetDisconnectTimer();
    const result = await next(params);
    resetDisconnectTimer();
    return result;
  });
}

// Cerrar conexión al finalizar el proceso (desarrollo)
if (process.env.NODE_ENV !== "production") {
  process.on("beforeExit", async () => {
    await prisma.$disconnect();
  });
}
