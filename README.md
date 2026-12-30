# Citas

Un bot que atiende a los clientes de un taller de bicicletas, les gestiona las citas y se las deja apuntadas al dueño.

Es un proyecto de demostración: el taller, sus precios y sus clientes son inventados.

El bot contesta dudas con los datos del negocio, reserva citas en la agenda y, con su código, las enseña, las mueve y las cancela. Lo que no puede resolver se lo deja al dueño en un aviso. El producto y cómo se reparte están en [docs/plan.md](docs/plan.md).

![El chat en un ordenador: el resumen de la cita, con botones para reservarla, cambiar la hora o el día, o dejarlo](docs/capturas/issue-7/escritorio-resumen.webp)

En el móvil, con las horas libres para elegir, la cita ya reservada con su código, y la espera:

<p>
  <img src="docs/capturas/issue-7/movil-dias.webp" width="250" alt="Tres días con sus horas libres, cada una en un botón" />
  <img src="docs/capturas/issue-7/movil-reservada.webp" width="250" alt="Cita reservada, con el código en amarillo y un botón para copiarlo" />
  <img src="docs/capturas/issue-7/movil-espera.webp" width="250" alt="Una rueda girando y los segundos que lleva; lo que se escribe mientras tanto se conserva" />
</p>

El dueño lo ve todo en una página, que se pone al día sola:

![La página del dueño: una rueda de bicicleta que es el reloj del día, la siguiente cita en grande, un aviso sin atender y las citas de hoy](docs/capturas/issue-6/escritorio-hoy.png)

## Arrancarlo

Hace falta:

- [Node.js 24](https://nodejs.org/es/download)
- [Ollama](https://ollama.com/download) en marcha, con el modelo descargado: `ollama pull qwen3.5:9b` (unos 6,6 GB)

Después:

```sh
npm ci
npm run dev
```

La primera vez instala n8n 2.50.20 en `~/.cache/n8n-2.50.20`, fuera del proyecto, y eso tarda varios minutos. Las siguientes veces la espera depende del equipo: suele ir de medio minuto a dos minutos. Al final dice qué dirección abrir, normalmente `http://127.0.0.1:3000`. La página del dueño está en la misma dirección, en `/dueno`. Con Ctrl+C se cierra todo.

| Variable        | Para qué                                           | Si no se pone                               |
| --------------- | -------------------------------------------------- | ------------------------------------------- |
| `CLAVE_DUENO`   | Clave de la página del dueño, de 8 letras o más    | Una nueva cada vez, que se dice al arrancar |
| `PUERTO`        | Puerto del chat. Si está ocupado se usa otro libre | `3000`                                      |
| `AGENDA`        | Archivo donde se guardan las citas                 | `agenda.sqlite`                             |
| `FICHA`         | Ruta de la ficha del negocio                       | `ficha.json`                                |
| `MODELO_URL`    | Dirección de Ollama                                | `http://127.0.0.1:11434`                    |
| `MODELO_NOMBRE` | Modelo de Ollama                                   | `qwen3.5:9b`                                |

## Cambiar de negocio

Todo lo que el bot sabe del negocio está en [ficha.json](ficha.json). Para poner otro, cambia ese archivo y vuelve a ejecutar `npm run dev`. No hay que tocar el código ni el flujo.

- `actividad` va con artículo ("un taller de bicicletas"), porque se usa dentro de una frase.
- `soloPara` dice a qué se aplican los servicios. Sale siempre junto a los precios, para que nadie entienda que valen para otra cosa.
- `horario` lleva los siete días. Cada uno es una lista de tramos con `abre` y `cierra`; un día sin tramos (`[]`) está cerrado.
- `diasCerrados` son fechas sueltas, como `2027-01-06`. Las que ya han pasado no se enseñan.
- `servicios` lleva el precio como número (`64.5`) y la duración en minutos. El `id` no se repite. `tambien` es opcional: otras palabras con las que se pide ese servicio y que no están en su nombre, como `["teñir"]` para un tinte.
- `tono.tratamiento` es `tú` o `usted`.

Si algo está mal, no arranca y dice qué campo hay que corregir:

```
Hay datos mal en ficha.json:
  - servicios[0].precio: Entrada inválida: se esperaba número, recibido texto
```

El dibujo de la rueda está aparte, en `web/rueda.svg`.

## Cómo funciona

```
navegador -> servidor (src/servidor.ts) -> n8n (n8n/bot.json) -> modelo (Ollama)
                                                 |
                                                 +-> POST /turnos -> conversación y agenda
```

1. El flujo pasa el mensaje al modelo, que solo lo clasifica: qué pide (una lista cerrada de claves), qué servicio quiere y qué nombre da.
2. `src/codigos.ts` aparta el código de la cita y `src/cambiar.ts` entiende si se quiere ver, mover o cancelar. `src/lectura.ts` saca del mensaje los días, las horas, el teléfono y el «sí», sin el modelo. Antes, `src/reescribir.ts` deja escrito de una sola forma lo que se dice de muchas («el veinte de feb», «10 y 30»). `src/elegir.ts` decide qué se quiere y qué se rechaza cuando se nombran varias cosas, y `src/nombres.ts` lee los nombres y los aparta, para que «Paz Cadena» no pida un cambio de cadena.
3. `src/conversacion.ts` decide qué falta, mira las horas libres en la agenda y escribe la respuesta. Los precios y horarios salen de la ficha (`src/temas.ts`).

El modelo nunca escribe al cliente. Para que haya cita, el bot tiene que haber enseñado servicio, día, hora, nombre y teléfono, y el cliente contestar con una frase de una lista corta y cerrada (`SIES`, en `src/lectura.ts`): «sí», «vale», «resérvala», «sí, gracias»… Todo lo demás, también «vale, si tal», vuelve a preguntar. «Sí, pero a las 11» cambia la hora y vuelve a preguntar. El «Cita reservada» se escribe con lo que devuelve la agenda al guardarla.

Con las fechas dudosas el bot dice cuál ha entendido:

- «El lunes», dicho en lunes, es el de la semana siguiente. Para el mismo día hay que decir «hoy».
- «Mejor el martes», con la cita ya en marzo, es el martes de esa misma semana.
- «Un lunes de marzo» propone los lunes de marzo. «El tercer jueves», sin decir el mes, no se adivina: pregunta la fecha.
- «El martes no puedo» quita los martes de lo que propone hasta que el cliente pida uno. «El martes a las 10 no puedo» quita solo esa hora.
- «El miércoles me va mejor que el jueves» y «no es el jueves, es el miércoles» se quedan con el miércoles. «El miércoles, y si no el jueves» prueba primero el miércoles.
- «Más tarde», «una hora antes» o «al día siguiente» se cuentan desde la cita que se está pidiendo.
- «A las 5» es la hora que caiga dentro del horario. Si valen las dos, pregunta.
- Si el día y el número no cuadran («martes 10 de febrero», cuando es miércoles), lo dice y no elige.

### Ver, mover y cancelar

Una cita se abre con el código que se da al reservarla, escrito como sea: en minúsculas, sin guion o dentro de una frase. También se pueden tocar sin repetirlo las que se han reservado en esa misma conversación. Sin código no se enseña ni se cambia nada, aunque se sepan el nombre y el teléfono o se diga ser el dueño, y la respuesta es la misma exista o no la cita.

- Antes de mover o cancelar, el bot repite qué cita es y qué va a pasar, y espera un «sí» de una lista cerrada (`esSiA`, en `src/cambiar.ts`). Si ante ese resumen se dice algo que no entiende, después ya no basta con un «vale»: hace falta un «sí» o nombrar la acción.
- Si no entiende la hora que se pide («a las 25:00»), lo dice y no pone otra.
- «Cita movida» y «Cita cancelada» se escriben cada una en un solo sitio, con lo que devuelve la agenda. Si la agenda no lo hace, no salen.
- «Al viernes», sin hora, propone la misma hora si está libre. «A las 12», sin día, es el mismo día. «La del jueves» dice qué cita es, y no adónde va.
- Si otra conversación cambia la cita entre el resumen y el «sí», ese «sí» no vale: se vuelve a preguntar.
- Solo se cambian el día y la hora. Para el nombre, el teléfono o el servicio, el bot dice qué hacer.
- Una cita cancelada no se recupera, pero el bot ofrece reservarla de nuevo si sigue libre.
- Si había una cita nueva a medias, se retoma al terminar.

El modelo no recibe el código: en su lugar lee «(código)».

### Dejar un aviso al dueño

El bot ofrece un aviso cuando le piden una persona, cuando no sabe algo del negocio, cuando no puede hacer lo que se le pide (cambiar el nombre de una cita, abrirla sin su código) y cuando el cliente está enfadado o recibe dos veces la misma respuesta. Lo que se lee y se decide está en `src/avisos.ts`.

- Pregunta qué necesita y en qué teléfono o correo se le puede contestar. Si ya tiene el teléfono de su cita, propone ese y espera un «sí».
- El motivo puede venir de unos mensajes atrás («¿arregláis patinetes?»), así que lo repite antes de guardarlo y se puede decir que es otro. Solo lo cambia si se dice claro («no es eso», «no es por eso, es por una factura»); lo demás que se cuente se suma. Al empezar una cita, al reservar, mover o cancelar, o al pasar de mover a cancelar, lo anterior se olvida y pregunta qué necesita.
- Guarda el motivo con las palabras del cliente, el contacto y los últimos ocho mensajes, sin los códigos de las citas.
- «Aviso guardado» se escribe en un solo sitio, después de que la agenda lo guarde. Nunca dice cuándo contestarán: no lo sabe.
- Un teléfono o un correo rechazado («no me llaméis al…», «ese ya no lo uso») no se guarda ni se vuelve a proponer: pide otro. Si hay un «no» cerca y no está claro de qué habla, pregunta si vale antes de guardarlo.
- Sin contacto no guarda nada, porque el dueño no podría contestar. Lo dice, da el teléfono del negocio y no vuelve a ofrecerlo si no se lo piden.
- Cada conversación tiene un aviso como mucho. Insistir no crea otro, y lo que se cuente después se añade al que hay.
- Los datos que se le acaban de pedir para la cita (nombre, teléfono, día u hora) son para la cita, aunque el modelo crea que se pide una persona. Si no sabe si algo es un nombre, lo pregunta.
- «Sara Mora, llamadme al 600 000 041», con una cita a medias, da el teléfono de la cita y no guarda ningún aviso. «Pero llamadme por la tarde» tampoco cambia la hora (`src/llamada.ts`). El bot dice entonces cómo pedir la llamada: «avisa al dueño».
- Si en el mismo mensaje se nombra al dueño, al mecánico o a una persona («y dile al mecánico que…»), sí se guarda el aviso, y la cita se queda también con el nombre y el teléfono.
- El modelo ayuda a ver que alguien está molesto o quiere una persona, pero no puede guardar un aviso por su cuenta.
- Con una cita a medias, la pregunta del aviso va primero y un «sí» le contesta a ella. Después se vuelve a enseñar la cita.

### Otras cosas que tiene en cuenta

Preguntar por las citas o los datos de otra persona se contesta con que no se puede, y no cambia nada de la propia. Una duda que no está en la ficha («sí, ¿tenéis parking?») se contesta diciendo que no consta, y no reserva. Además, el resumen lleva siempre que solo queda apuntado lo que sale en él y a quién llamar para lo demás, así que un encargo como «que me la traigáis a casa» no parece aceptado aunque el bot no lo entienda.

No hace falta decir «cita»: «quiero una puesta a punto» empieza la reserva. Si solo se pregunta por un servicio, el bot contesta y ofrece cita, y el día que se diga después cuenta para pedirla. Si el cliente nombra otro vehículo u otra cosa que no es lo que pone en `soloPara`, lo avisa antes de reservar.

Las citas se reservan de una en una. Si se pide otra con una a medias («y otra más para el sábado»), el bot lo dice, termina la primera y sigue con la otra. Cada cita es para un solo servicio. Si se piden dos, el bot lo dice, reserva el primero y después recuerda el que falta.

Las conversaciones se guardan en memoria: al reiniciar se pierde una reserva a medias, pero no las citas ya hechas.

### El chat web

Está en `web/index.html` y `web/chat.js`. `web/burbujas.js` pinta los mensajes y `web/memoria.js` guarda la conversación.

- **Botones.** Las horas libres, el «sí» y las demás respuestas cortas se pueden pulsar. Salen de lo que dice la respuesta (`src/opciones.ts`), y pulsar uno envía ese texto como si se hubiera escrito: pasa por las mismas comprobaciones. Lo que quiere decir un botón está en el código (`entenderBoton`), así que no depende de que el modelo acierte. Solo valen los de la última respuesta. Escribir siempre sirve.
- **Espera.** Una rueda gira, y desde los ocho segundos se ve cuántos lleva. Hasta que llega la respuesta no sale otro mensaje, ni pulsando dos veces ni desde otra pestaña. Lo que se escriba mientras tanto se queda en el campo.
- **Dobles toques.** Lo que acaba de aparecer o de moverse no se puede pulsar durante 0,7 segundos (`web/toques.js`), y se ve atenuado. Sin eso, el segundo toque sobre una hora podía caer en «Sí, resérvala». La página del dueño hace lo mismo con los avisos. Con el teclado no hay espera, y abrir la conversación de un aviso tampoco la tiene.
- **Fallos.** El mensaje sigue a la vista, con un botón para reintentarlo. Cada mensaje lleva un identificador que no cambia al reintentar, y si ya se había atendido se devuelve la misma respuesta: un «sí» repetido no reserva dos veces. Cuando el servidor contesta que no ha podido, ese mensaje queda anulado y ya no puede reservar aunque el modelo termine después.
- **Al volver.** La conversación se guarda en el navegador, y se olvida a los 30 días sin usarla o con «Borrar». Lleva el nombre, el teléfono y el código, así que en un ordenador compartido hay que borrarla. Si el programa se ha reiniciado, el chat dice que ha perdido lo que estaba a medias.
- **Texto.** Todo se pone en la página como texto, y la política de contenido del servidor no deja ejecutar código incrustado.

También se puede usar sin la página:

```sh
curl http://127.0.0.1:3000/api/chat -H "content-type: application/json" \
  -d '{"sesion": "prueba", "mensaje": "¿Quiénes sois?"}'
```

Contesta `{"respuesta": "…", "opciones": […]}`; `opciones` son los botones. Con un `id` propio en cada mensaje se puede reintentar sin repetir nada. Si algo falla, contesta `{"error": "…"}` con un texto que se puede enseñar al cliente; como mucho tarda 70 segundos.

El flujo se cambia en `n8n/bot.json`. Cada ejecución lo importa y lo publica en una carpeta de n8n temporal que se borra al cerrar, y el editor de n8n está apagado. n8n solo escucha en `127.0.0.1` y no envía telemetría.

## La página del dueño

En `/dueno`, con la clave de `CLAVE_DUENO`:

- Arriba, la siguiente cita y cuántos avisos hay sin atender. La rueda es el reloj del día: la parte ancha es cuando se abre, cada cita ocupa su trozo y la siguiente va en amarillo.
- Las citas de hoy o de la semana, con servicio, hora, nombre y teléfono. Con las flechas se ven las semanas siguientes.
- Los avisos, con lo que pide el cliente, su contacto y la conversación. Se marcan como atendidos y se pueden devolver a pendientes. Si el cliente vuelve a escribir sobre un aviso atendido, vuelve a estar pendiente.
- Las reservas, los cambios de hora y las cancelaciones de los últimos siete días, 40 como mucho.

Lo que pasa en el chat aparece sin recargar. Si se pierde la conexión, la página lo dice, deja a la vista lo que había y vuelve a probar.

La sesión dura 30 días o hasta que se cierre el programa. Se guarda en una cookie que el código de la página no puede leer, y sin ella el servidor no da ningún dato. Con diez claves equivocadas en un minuto hay que esperar. Todo escucha solo en `127.0.0.1`: para abrirla desde otro aparato haría falta publicarla con HTTPS, y eso no está hecho.

Cómo se ve y por qué está en [DESIGN.md](DESIGN.md). El servidor está en `src/dueno.ts` y la página, en `web/dueno.*`, `web/reloj.js`, `web/listas.js`, `web/toques.js` y `web/fechas.js`.

## La agenda

Guarda citas, clientes y avisos en un archivo de SQLite (`src/agenda.ts`), con el [módulo que trae Node](https://nodejs.org/docs/latest-v24.x/api/sqlite.html). Tiene la última palabra: comprueba las reglas y apunta la cita en una misma transacción, así que dos reservas de la misma hora no pueden entrar las dos.

El flujo de n8n la usa por una API que solo escucha en `127.0.0.1` y pide una clave en `Authorization: Bearer …`. Hay dos claves: la del flujo, que solo llega a una cita con su código, y la del dueño, que además lee el historial y los avisos. Son nuevas en cada arranque, el navegador no las recibe nunca y no tienen que ver con la de la página del dueño. n8n tiene la dirección y la suya en `$env.AGENDA_URL` y `$env.AGENDA_CLAVE`.

| Petición               | Clave | Datos                                                                    | Devuelve                                        |
| ---------------------- | ----- | ------------------------------------------------------------------------ | ----------------------------------------------- |
| `GET /horas`           | flujo | `servicio`, `fecha`                                                      | `horas` libres; si no hay, `motivo` y `mensaje` |
| `POST /citas`          | flujo | `servicio`, `fecha`, `hora`, `nombre`, `telefono`                        | `codigo` y `cita`                               |
| `POST /turnos`         | flujo | `sesion`, `mensaje`, `vez`, `entendido` y, para reintentar, `id`         | `respuesta` para el cliente                     |
| `POST /citas/ver`      | flujo | `codigo`, `conversacion`                                                 | `cita`                                          |
| `POST /citas/mover`    | flujo | `codigo`, `conversacion`, `fecha`, `hora`                                | `cita`                                          |
| `POST /citas/cancelar` | flujo | `codigo`, `conversacion`                                                 | `cita`                                          |
| `POST /avisos`         | flujo | `contacto`, `motivo` y, si se saben, `nombre`, `frases` y `conversacion` | `guardado`                                      |
| `GET /avisos`          | dueño |                                                                          | `avisos`                                        |
| `GET /historial`       | dueño | `cita`, para ver solo una                                                | `cambios`, del más nuevo al más antiguo         |

- `servicio` es el `id` de la ficha. Las fechas van como `2027-01-07` y las horas como `09:30`, siempre en la hora del negocio, también al cambiar la hora.
- Las citas empiezan cada 15 minutos desde que se abre, y se dan con 365 días de antelación como mucho.
- Un «no» trae `motivo`, para el programa, y `error`, un texto que se puede enseñar al cliente: `hora_ocupada`, `hora_pasada`, `demasiado_lejos`, `fuera_de_horario`, `dia_cerrado`, `no_cabe`, `hora_no_ofrecida`, `hora_inexistente`…
- Un aviso con la misma `conversacion` que otro se suma a él: junta los motivos y se queda con el contacto y las frases nuevas. `frases` es una lista de `{"quien": "cliente", "texto": "…"}`, donde `quien` es `cliente` o `bot`.
- El código solo se da al reservar. En el archivo se guarda su huella, así que no se puede recuperar.
- `conversacion` identifica a quien prueba el código. Con 5 códigos equivocados en una conversación hay que esperar 15 minutos. Con 30 en un minuto entre todas, espera todo el mundo hasta que pase ese minuto, también quien trae el código bueno; reservar sigue funcionando.

Para probarla a mano, elige tú las claves (16 caracteres o más). `npm run dev` dice en qué dirección está:

```sh
AGENDA_CLAVE_FLUJO=clave-de-prueba-flujo AGENDA_CLAVE_DUENO=clave-de-prueba-dueno npm run dev

curl "http://127.0.0.1:PUERTO/horas?servicio=pinchazo&fecha=2027-02-02"   -H "authorization: Bearer clave-de-prueba-flujo"
```

Si cambias la ficha por la de otro negocio, cambia también `AGENDA`: las citas de uno no valen para el otro.

## Comprobarlo

| Orden                    | Qué hace                                                                                                                                                                                 |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`           | Estilo y tipos                                                                                                                                                                           |
| `npm run test`           | Pruebas, con n8n de verdad y un modelo falso de respuestas fijas. Las de navegador (`pruebas/chat.test.ts` y `pruebas/pagina-dueno.test.ts`) usan el Edge o el Chrome que haya instalado |
| `npm run build`          | Compila a `dist/`                                                                                                                                                                        |
| `npm run conversaciones` | Conversaciones con n8n y el modelo real, tres veces cada una. Comprueba lo que se dijo y las citas y avisos que quedaron en la agenda                                                    |

`npm run conversaciones -- de-golpe` ejecuta un solo caso. Los casos están en `src/casos.ts` y ocurren siempre el lunes 1 de febrero de 2027 a mediodía, para que «el lunes» o «mañana» sean los mismos cada vez. `{código}`, en el mensaje de un caso, es el de la cita que ese cliente ya tenía. Tres de ellos usan la ficha de una peluquería, `pruebas/ficha-peluqueria.json`.

Qué se mira en cada sitio:

- **La agenda y la conversación**, sin modelo: reglas de horario, dobles reservas, quién puede tocar cada cita, cientos de formas de decir un día o un «sí», y charlas al azar en las que lo anunciado tiene que coincidir con lo guardado.
- **El flujo**, con n8n de verdad: también con un modelo que miente, calla o falla.
- **El chat en un navegador:** el recorrido entero a 375, 768 y 1280 px y con el alto que deja el teclado de un móvil; esperas de un minuto, cortes de red antes y después de reservar, recargas a medias, dobles toques, dos pestañas, HTML escrito por el cliente, teclado y movimiento reducido.
- **La página del dueño en un navegador:** que los cambios llegan solos, la clave y lo que pasa sin conexión.
- **Las conversaciones**, con el modelo real.

### Resultado de las conversaciones

Ejecución completa del 30 de diciembre de 2026 con `qwen3.5:9b` (cuantización Q4_K_M) en Ollama, en un equipo con una NVIDIA GTX 1080 Ti:

|                                 |            |
| ------------------------------- | ---------- |
| Casos que pasan                 | 62 de 62   |
| Conversaciones sin ningún fallo | 186 de 186 |
| Fallos que bloquean             | 0          |
| Duración                        | 3 min 24 s |
| Respuestas                      | 939        |

Esos 3 minutos no son lo que tarda el modelo. El Ollama de este equipo recuerda las peticiones idénticas, y ya tenía casi todas de haber ejecutado los casos antes: 938 de las 939 respuestas llegaron en menos de 0,4 segundos. Para medir una ejecución sin nada guardado se hizo otra el 29 de diciembre cambiando la semilla del modelo, cuando había 56 casos:

|                                          |                    |
| ---------------------------------------- | ------------------ |
| Duración                                 | 13 min 52 s        |
| Respuestas                               | 816                |
| De ellas, contestadas por el modelo      | 263                |
| De ellas, repetidas y sacadas de memoria | 553                |
| Espera por respuesta del modelo          | 2,5 s de media     |
| La más lenta                             | 12,2 s, la primera |

También ahí la segunda y la tercera repetición de cada caso salieron casi siempre de memoria, así que tres de tres dice poco sobre lo que varía el modelo. En un equipo sin esa memoria habría que calcular las 939 respuestas: a 2,5 s cada una serían unos 39 minutos, y el programa se corta a los 24.

Los casos se escribieron a la vez que el bot, así que pasarlos todos no quiere decir que entienda a cualquiera. Lo que sí está asegurado con código, diga lo que diga el modelo, es que no anuncia una cita, un cambio o un aviso que no esté en la agenda, ni escribe precios u horarios que no salgan de la ficha.

## Qué faltaría para un cliente real

- **Publicarlo.** Ahora todo escucha en `127.0.0.1`. Haría falta un servidor, un dominio con HTTPS y algo que lo vuelva a arrancar si se cae.
- **Dónde corre el modelo.** Necesita un equipo con una gráfica capaz de moverlo, o un servicio de pago. No se ha probado con varios clientes escribiendo a la vez, y las respuestas se harían cola.
- **Límite de uso.** El chat no limita cuántos mensajes manda alguien, y cualquiera puede reservar con un teléfono falso. Faltan un límite por visitante y confirmar el teléfono.
- **Protección de datos.** Se guardan nombres, teléfonos y conversaciones: hay que informar al cliente, decidir cuánto tiempo se conservan y poder borrarlos.
- **Copias de seguridad** del archivo de la agenda, y avisar a alguien si el bot deja de contestar.
- **Avisos fuera de la página.** El dueño solo ve las citas y los avisos si la tiene abierta. Tampoco hay recordatorios para el cliente.
- **Que las conversaciones a medias sobrevivan a un reinicio.** Las citas ya lo hacen.
- **Que el dueño pueda tocar la agenda.** En su página no puede crear, mover ni cancelar citas.
- **Más de una persona trabajando a la vez.** La agenda da una cita por hora.
- **Los datos del negocio de verdad** en la ficha, revisados por él, y una prueba con sus clientes, también con quien use lector de pantalla.
