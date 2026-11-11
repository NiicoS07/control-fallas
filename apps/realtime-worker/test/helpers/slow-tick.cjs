// Preload only for the subprocess shutdown regression. Delay the real first
// database probe; no timers or mock shutdown handles survive in the parent.
const Module = require('node:module');
const load = Module._load;
Module._load = function (name, ...args) {
  const exported = load.call(this, name, ...args);
  if (name !== '@prisma/client') return exported;
  return { ...exported, PrismaClient: class extends exported.PrismaClient {
    constructor(...options) {
      super(...options);
      const query = this.$queryRaw.bind(this);
      this.$queryRaw = async (...queryArgs) => {
        process.stdout.write('slow tick started\n');
        await this.$queryRawUnsafe('SELECT pg_sleep(1.5)::text');
        process.stdout.write('slow tick finished\n');
        return query(...queryArgs);
      };
    }
  } };
};
