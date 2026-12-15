# Notas de Facebook 0.1.0

## Cambios

- El plugin usa el id `facebook`, el nombre y el icono de Facebook y el puerto de desarrollo 47229. El canal de las conversaciones conserva la etiqueta y el icono de Messenger. Facebook tiene sus propios datos y su propio perfil. Los perfiles y los datos de los plugins de prueba siguen en sus respectivos plugins.
- La pestaña **Publicaciones** conserva el visor al lado o debajo, según el ancho de la página. Guarda artículos con sus fotos por URL y programaciones en horas o días. La aprobación viene encendida. **Probar sin publicar** y la preparación programada por defecto usan `dry: true`. El intervalo mínimo es de seis horas, incluso entre artículos distintos. Se avisa de que repetir publicaciones puede provocar restricciones de Facebook.
- La atención, los envíos, las publicaciones y el regreso a Messenger entran en el mismo turno de Web Locks por perfil y en la misma cola de la pestaña. El adaptador pide `mp.publish` en la máquina y el perfil que comprobó y, tanto al confirmar como al recibir un error, comprueba la pestaña activa y pide volver a `https://www.facebook.com/messages/`. Si la pestaña cambió, la persona tomó el control o falló el regreso, se muestra el problema y el botón **Volver a Messenger** permite intentarlo de nuevo.
- `kit.kept` guarda el plan en partes de hasta 16.000 caracteres. Antes de autorizar una publicación real, se confirma el guardado de una reserva. Si el resultado queda incierto, la reserva bloquea otros intentos y requiere revisión. Resolverla desde **Descartar** pausa su programación.
- **Este bot vende por Marketplace** viene apagado y se aplica al bot seleccionado. El plugin enseña respuestas cortas, confirma precio y disponibilidad solo con datos, pregunta por la ciudad o el barrio y propone el siguiente paso sin presionar. Si un hilo llega marcado por el Navegador, las reglas se ponen para esa respuesta y luego se quitan, salvo que la persona las haya activado en Ajustes.

## Archivos

- Identidad y herramientas de desarrollo: `plugin.json`, `package.json`, `bun.lock`, `icon.svg`, `scripts/dev.ts`, `vite.config.ts` y `README.md`.
- Lanzador de Rust: `engine/Cargo.toml`, `engine/Cargo.lock` y `engine/src/main.rs`. La biblioteca del Navegador se sigue usando desde su carpeta vecina.
- Página e integración: `src/ui.ts`, `src/relay.svelte.ts`, `src/Facebook.svelte`, `src/facebook.css` y `src/facebook.ts`. Los tres últimos reemplazan a `src/Messenger.svelte`, `src/messenger.css` y `src/messenger.ts`.
- Publicaciones y enseñanza: `src/Publications.svelte`, `src/publications.svelte.ts`, `src/marketplace.ts`, `src/scheduling.ts`, `src/kept.ts` y `src/marketplace-advice.ts`.
- Verificación y notas: `tests/facebook.test.ts` y `NOTAS-CODEX.md`.

## Verificación

- `bunx svelte-check --tsconfig ./tsconfig.json` terminó con 0 errores y 0 advertencias. `bunx vite build --bypass-lock` generó `built/ui.js`.
- `bun test tests/facebook.test.ts` pasó 7 pruebas simuladas. Cubren el contrato de `mp.publish`, el regreso tras éxito o error, el guardado confirmado, la aprobación en seco por defecto, el mínimo de seis horas, los resultados inciertos y el alcance de las reglas del bot.
- Con dos instancias simuladas del módulo compilado y el mismo perfil se comprobó que ambas piden el mismo bloqueo, que la segunda no puede enviar, y que la primera espera el regreso a Messenger antes de listar chats o enviar. La prueba usó un programa simulado y objetos mínimos de DOM. La página y el visor quedan sin prueba visual.
- `cargo check --manifest-path engine/Cargo.toml` y `cargo test --manifest-path engine/Cargo.toml` terminaron correctamente sin conexión. El objetivo del lanzador contiene 0 pruebas de Rust.
- No se arrancaron servidores, no se abrieron navegadores y no se usó la red. No se inició sesión, se leyó un chat real, se envió un mensaje ni se publicó un artículo. Tampoco se empaquetó ni se publicó el plugin.

## Estado al 15 de diciembre de 2026 (después de las notas de Codex)

Probado contra la cuenta real de Base Camas, en local:

- **Calibrado:** la lista de chats y la carpeta «Marketplace» (el Navegador entrega `folder: 'Marketplace'`, y Plus la
  muestra con su propia etiqueta e icono gracias a `kind`, contrato `speaks 8`); lo nuevo en un chat abierto (`tail` y
  `mine`); leer el chat abierto (por la etiqueta de cada mensaje); el aviso del PIN (`notice`); escribir en la caja
  (se pega y se compara por letras y números) y enviar con Enter. Un mensaje de texto real salió bien.
- **Foto:** `parted()` separa las fotos de la respuesta y se mandan con `ms.send` + `image`. Probado en seco (se
  adjunta y se quita). Falta la prueba real: la pestaña de Vendebot del usuario seguía con la versión anterior.
- **Pendiente:** el formulario de Marketplace (`mp.publish`) sin calibrar; atender con la pestaña de Vendebot en
  segundo plano (hoy el relevo se pausa si la pestaña no se ve); grupos, silenciados y la página en inglés.
- La sesión de Facebook vive en el perfil del Navegador de cada equipo: en otro PC hay que iniciar sesión otra vez.

## Sin calibrar y pendiente (notas originales de Codex)

- **Carpeta de conversaciones de Marketplace sin calibrar.** En `facebook.com/messages/`, la lista «Chats» muestra una fila sin enlace que podría ser la carpeta «Marketplace». Falta confirmar cómo identificarla y abrirla, cómo vuelven a verse los chats generales, qué rutas y etiquetas usan sus hilos, y cómo se distinguen los chats de compradores con nombres repetidos. También falta validar allí las señales de no leídos, el panel abierto y la confirmación de envío en los idiomas previstos. La inspección y los selectores corresponden al adaptador de Messenger del Navegador. `src/facebook.ts` solo contempla una marca explícita `marketplace: true` en `ms.chats` o `ms.read`, que el motor actual todavía no entrega. Sin esa marca, la enseñanza depende del ajuste manual. No se trajo la bandeja `mp.*` de conversaciones.
- **Formulario de Marketplace sin calibrar en esta integración.** `src/marketplace.ts` comprueba las órdenes y respuestas del programa. El adaptador contiguo del Navegador conserva los selectores de Facebook. Queda por confirmar en una prueba asistida la navegación al formulario y de regreso, los campos y textos de categoría y estado, la carga de fotos, la confirmación de publicación y el estado de la bandeja al volver. Se comprobó por lectura que la copia local del Navegador implementa `mp.publish`. Hace falta un binario construido con esa versión o una compatible en el equipo que lo vaya a usar.
- **Atención de Messenger parcialmente calibrada en el código de referencia.** Queda por verificar de extremo a extremo el visor, el inicio de sesión, los avisos, el botón de envío, los grupos, los silenciados y el flujo de aprobación. Los Web Locks coordinan pestañas del mismo origen y perfil de navegador. La coordinación entre dispositivos queda fuera de ese mecanismo.
