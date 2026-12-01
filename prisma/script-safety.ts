import { validatePassword } from '../apps/web/src/lib/auth/password';

export class ScriptSafetyError extends Error {}

type ScriptEnvironment = Record<string, string | undefined>;

export function requireScriptPassword(
  environment: ScriptEnvironment,
  name: 'ADMIN_PASSWORD' | 'DEMO_PASSWORD',
): string {
  const password = environment[name];
  if (!password?.trim()) {
    throw new ScriptSafetyError(`${name} es obligatoria; no se utilizará una contraseña predeterminada.`);
  }
  const validation = validatePassword(password);
  if (!validation.valid) {
    throw new ScriptSafetyError(`${name} no cumple la política: ${validation.errors.join('. ')}.`);
  }
  if (Buffer.byteLength(password, 'utf8') > 72) {
    throw new ScriptSafetyError(`${name} excede el límite de 72 bytes de bcrypt.`);
  }
  return password;
}

/** La reconciliación solo puede operar sobre una base local dedicada a demo. */
export function requireDemoConfiguration(environment: ScriptEnvironment): { password: string } {
  if (
    environment.NODE_ENV !== 'development' ||
    environment.CF_ENVIRONMENT_NAME !== 'development' ||
    environment.ALLOW_DEMO_RECONCILIATION !== '1'
  ) {
    throw new ScriptSafetyError(
      'La reconciliación requiere NODE_ENV=development, CF_ENVIRONMENT_NAME=development y ALLOW_DEMO_RECONCILIATION=1.',
    );
  }

  let databaseUrl: URL;
  try {
    databaseUrl = new URL(environment.DATABASE_URL ?? '');
  } catch {
    throw new ScriptSafetyError('DATABASE_URL debe identificar una base PostgreSQL local dedicada a demo.');
  }
  if (
    !['postgresql:', 'postgres:'].includes(databaseUrl.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(databaseUrl.hostname) ||
    databaseUrl.port === '5433' ||
    !/^\/cf_demo_[a-z0-9_]+$/.test(databaseUrl.pathname) ||
    databaseUrl.search !== '' ||
    databaseUrl.hash !== ''
  ) {
    throw new ScriptSafetyError(
      'La reconciliación requiere una base local cf_demo_*; no admite el puerto 5433 ni parámetros de conexión adicionales.',
    );
  }
  return { password: requireScriptPassword(environment, 'DEMO_PASSWORD') };
}
