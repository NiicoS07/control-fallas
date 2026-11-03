/// Si una recarga que arrancó con el número de secuencia `solicitada`
/// todavía debe aplicar sus resultados con `setState`.
///
/// Las pantallas que recargan desde la red (`_reloadTicket` y similares)
/// incrementan un contador al empezar y lo capturan en una variable local;
/// esta función compara esa captura contra el valor `actual` del contador en
/// el momento de aplicar el resultado, DESPUÉS de cada `await`. Si no
/// coinciden, una recarga más nueva (otro llamado, un evento en vivo) ya
/// corrió y aplicó datos más recientes mientras esta esperaba una respuesta
/// -- aplicar los de esta ahora los pisaría con algo viejo.
///
/// Hay que llamarla de nuevo después de cada `await` adicional: el resultado
/// de la comprobación anterior no sigue valiendo una vez que el código vuelve
/// a ceder el control (otro `await`), porque otra recarga pudo arrancar y
/// terminar en el medio.
bool esRecargaVigente(int solicitada, int actual) => solicitada == actual;
