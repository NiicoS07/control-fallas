const Module = require('node:module');
const load = Module._load;
Module._load = function (name, ...args) {
  const exported = load.call(this, name, ...args);
  if (name !== '@prisma/client') return exported;
  return { ...exported, PrismaClient: class extends exported.PrismaClient {
    constructor(...options) {
      super(...options);
      this.$queryRaw = async () => {
        process.stdout.write('stuck tick started\n');
        await new Promise(() => {});
      };
    }
  } };
};
