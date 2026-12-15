# Facebook para Vendebot

Facebook reúne las respuestas de Messenger y las publicaciones programadas de Marketplace en Vendebot Plus. Abre **Navegador** e inicia sesión con tu cuenta de Facebook. Ambos usan ese navegador y el perfil del negocio. La bandeja se abre en `https://www.facebook.com/messages/`.

## Messenger

1. En **Ajustes**, elige el bot y los contactos de prueba. El modo de prueba empieza encendido y solo permite atender a los contactos elegidos.
2. Enciende **Atender Messenger**. Vendebot toma como punto de partida los chats existentes y busca mensajes nuevos de chats individuales sin silenciar. Si Facebook muestra un aviso en el visor, respóndelo o ciérralo para seguir.
3. En **Respuestas**, revisa, edita o descarta lo que escribió el bot. En **Conversaciones** el canal sigue apareciendo como **Messenger**. Con **Probar el bot** puedes escribir un ejemplo y ver la respuesta en Vendebot.

La atención y el envío automático empiezan apagados. El **Modo en seco** empieza encendido y bloquea el envío de mensajes desde el plugin y desde Conversaciones. Si lo apagas, cada respuesta requiere tu aprobación hasta que enciendas **Envío automático**.

Activa **Este bot vende por Marketplace** para enseñarle al bot elegido cómo atender a sus compradores. La identificación automática de sus conversaciones en la misma bandeja de Messenger está pendiente de calibración.

## Marketplace

En **Publicaciones**, guarda tus artículos con título, precio, descripción, categoría, estado y direcciones HTTPS de fotos. Crea programaciones cada cierto número de horas o días. Puedes pausarlas, reanudarlas y consultar la próxima fecha.

La aprobación viene encendida. Cuando llega la hora, Vendebot prepara el formulario en seco y deja una copia por aprobar. **Probar sin publicar** también prepara el formulario en seco. Puedes descartar la copia o elegir **Aprobar y publicar**. Desactivar la aprobación habilita la publicación automática para las próximas programaciones. Deben pasar al menos seis horas entre publicaciones del plugin, incluso si son de artículos distintos. Facebook puede restringir las cuentas que repiten publicaciones.

Mantén Vendebot abierto en una pestaña visible. Una sola pestaña toma el turno del negocio mediante Web Locks, que coordinan pestañas del mismo origen y navegador. Mientras el navegador está ocupado en Marketplace, Messenger espera. Al terminar cada intento, Vendebot pide al Navegador volver a la bandeja. Si el equipo pierde la confirmación de una publicación, revisa Facebook antes de resolver la copia pendiente.

## Programa y desarrollo

La interfaz y el programa reutilizan `../botzcore-vendebot-navegador-plugin`. El binario `engine` de Facebook usa una carpeta propia y expone las órdenes `ms.state`, `ms.chats`, `ms.read`, `ms.send` y `mp.publish`. Facebook guarda su perfil y sus datos bajo su propio id de plugin.

| Orden | Qué hace |
|---|---|
| `bunx svelte-check --tsconfig ./tsconfig.json` | Revisa tipos y componentes Svelte. |
| `bunx vite build --bypass-lock` | Compila `src/ui.ts` a `built/ui.js`. |
| `bun test tests/facebook.test.ts` | Ejecuta las pruebas simuladas. |
| `cargo check --manifest-path engine/Cargo.toml` | Verifica el lanzador de Rust y su dependencia local. |
| `cargo test --manifest-path engine/Cargo.toml` | Compila y ejecuta el objetivo de pruebas del lanzador. |
| `bun run dev` | Compila y sirve el plugin para desarrollo en `http://localhost:47229`. |
| `bun run pack` | Empaqueta el plugin en `dist/`. |

El alcance de la verificación y la calibración pendiente están en [NOTAS-CODEX.md](NOTAS-CODEX.md).
