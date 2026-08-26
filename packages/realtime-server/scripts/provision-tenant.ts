import { PrismaClient } from "@prisma/client";

import { provisionTenant } from "../src/provision-tenant";

function readArgument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  const slug = readArgument("slug");
  const nombre = readArgument("nombre");
  const sourceTenantId = readArgument("source-tenant-id");

  if (!slug || !nombre) {
    throw new Error(
      "Usage: npm run provision:tenant --workspace=@control-fallas/realtime-server -- --slug <slug> --nombre <name> [--source-tenant-id <id>]",
    );
  }

  const prisma = new PrismaClient();
  try {
    const result = await provisionTenant(prisma, { slug, nombre, sourceTenantId });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
