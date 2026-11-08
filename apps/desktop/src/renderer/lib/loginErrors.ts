type LoginError = {
  code?: string;
  status?: number;
  apiMessage?: string;
};

const LOGIN_ERROR_MESSAGES = {
  credentials: 'Usuario o contraseña incorrectos',
  empty: 'Por favor, completa todos los campos',
  invalid: 'Revisa los datos ingresados e inténtalo nuevamente',
  unavailable: 'No se pudo conectar con el servidor',
  fallback: 'No fue posible iniciar sesión. Inténtalo nuevamente',
} as const;

const PRESERVE_API_MESSAGE_CODES = new Set(['TENANT_SUSPENDED', 'AUTH_REVOKED', 'REVOKED', 'SESSION_REVOKED']);

/** Traduce errores del IPC/login sin mostrar códigos internos en la pantalla. */
export function describirErrorLogin(error: LoginError | null | undefined): string {
  const code = error?.code;
  const status = error?.status;

  if (code === 'SERVER_UNAVAILABLE') return LOGIN_ERROR_MESSAGES.unavailable;
  if (code && PRESERVE_API_MESSAGE_CODES.has(code) && error?.apiMessage) return error.apiMessage;
  if (status === 401 || code === 'AUTH_REQUIRED') return LOGIN_ERROR_MESSAGES.credentials;
  if (code === 'BAD_REQUEST' && status === 400) return LOGIN_ERROR_MESSAGES.empty;
  if (status === 400) return LOGIN_ERROR_MESSAGES.invalid;

  return LOGIN_ERROR_MESSAGES.fallback;
}
