export interface IpcErrorEnvelope {
  __ipcError: true;
  code: string;
  status?: number;
  message?: string;
  details?: unknown;
}

function isIpcErrorEnvelope(value: unknown): value is IpcErrorEnvelope {
  return !!value && typeof value === 'object' && (value as any).__ipcError === true;
}

// `message` queda igual al `code` (p.ej. "CONFLICT", "EQUIPO_CON_TICKET_ACTIVO")
// porque todo el codigo existente ya revisa `err.message` esperando eso. `code`
// es el mismo valor con un nombre mas claro; `apiMessage` y `details` son lo
// nuevo que antes se perdia cruzando el puente de Electron.
export class IpcInvokeError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly apiMessage?: string;
  readonly details?: unknown;

  constructor(envelope: IpcErrorEnvelope) {
    super(envelope.code);
    this.name = 'IpcInvokeError';
    this.code = envelope.code;
    this.status = envelope.status;
    this.apiMessage = envelope.message;
    this.details = envelope.details;
  }
}

export function toRendererError(result: unknown): IpcInvokeError | null {
  return isIpcErrorEnvelope(result) ? new IpcInvokeError(result) : null;
}

export async function invoke<T>(operationId: string, input: unknown = {}): Promise<T> {
  const result = await window.controlFallas.invoke(operationId, input);
  const error = toRendererError(result);
  if (error) throw error;
  return result as T;
}
