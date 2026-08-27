export async function invoke<T>(operationId: string, input: unknown = {}): Promise<T> {
  return window.controlFallas.invoke(operationId, input) as Promise<T>;
}
