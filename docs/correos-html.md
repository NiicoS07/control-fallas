# Correos HTML

Las plantillas usan tablas y estilos en línea porque Gmail, Outlook y otros clientes pueden eliminar o ignorar los bloques `<style>` del encabezado. El diseño esencial —fondo, cabecera, tarjeta, botón, enlace alternativo y pie— se conserva así.

El envío y la vista previa usan el mismo componente `TenantMailEmail` y el mismo renderizador React Email. El editor obtiene la vista al abrir, después de editar (con 600 ms de debounce) y al usar el botón; la muestra con datos ficticios en un iframe aislado. El logo y la paleta proceden del branding publicado de la institución.

Si el logo apunta a `localhost` o a una IP privada, el servidor adjunta los bytes del asset publicado con un CID y el HTML hace referencia a `cid:`. Así Gmail no tiene que alcanzar la red interna del servidor. En la vista previa del editor se conserva la URL del asset, accesible desde el navegador de la sesión local. Para clientes que reciben correos de producción, las imágenes remotas públicas todavía pueden bloquearse por las preferencias de privacidad del destinatario.

## Verificación

Desde `apps/web`, ejecutar `../../node_modules/.bin/tsc --noEmit` y `../../node_modules/.bin/tsx --test tests/mail-html.test.tsx`. Las pruebas de integración de plantillas y reportes requieren Postgres de prueba, migraciones aplicadas y `NODE_ENV=test TZ=UTC`, además de `DATABASE_URL` y `NEXTAUTH_SECRET` efímeros. Con `NODE_ENV=test`, Nodemailer usa `jsonTransport` y no envía mensajes reales.
