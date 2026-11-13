# Recuperación de una respuesta perdida al renovar sesión

## Secuencia

1. El cliente genera una `Idempotency-Key` para el intento lógico y la guarda en Flutter Secure Storage junto a la sesión actual.
2. El servidor valida S1 y ejecuta `auth.renew` dentro de `withIdempotency`: emite S2, registra la revocación `RENEW` de S1 y guarda el resultado HTTP en una sola transacción.
3. El cliente persiste S2 y sus metadatos. Solo después borra la clave pendiente. Así no publica S2 antes de tener guardado el par de sesión.
4. Si iOS suspende la app o se pierde la respuesta después del commit, el siguiente intento vuelve a enviar S1 con la misma clave. El servidor permite pasar la comprobación de revocación únicamente cuando es una revocación `RENEW` del mismo principal/authEpoch ocurrida en los últimos treinta minutos.
5. En ese caso, el endpoint exige un outcome idempotente ya completado. Devuelve exactamente la respuesta guardada; una clave distinta, un comando en curso o la ausencia de respuesta no pueden emitir otra sesión.
6. 401/403 solo cierran sesión cuando el servidor devuelve un código definitivo reconocido. Respuestas sin código conocido se conservan como fallo recuperable para que la app muestre el estado de conexión y permita reintentar.

La clave nunca se registra en logs. Se elimina al confirmar la sesión nueva o al limpiar la sesión local.
