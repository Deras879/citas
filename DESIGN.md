# Identidad del taller

Vale para la página del dueño (`/dueno`) y para el chat (`/`). Los valores están en `web/taller.css`; si algo de aquí y ese archivo no coinciden, manda el archivo.

## La idea: la rueda es el reloj

El día se ve como una rueda de bicicleta con la esfera de un reloj. La cubierta es la jornada: ancha donde se abre, fina donde se cierra. Cada cita ocupa su trozo, así que lo blanco es trabajo y lo que queda en petróleo son huecos. La aguja marca la hora.

En el dibujo del taller (`web/rueda.svg`) la rueda ya llevaba un reflectante amarillo. Aquí ese reflectante es la siguiente cita. De ahí sale la regla de color: **el amarillo dice «te toca»**. Lo llevan la siguiente cita, los avisos sin atender, el foco del teclado y, en el chat, el código que el cliente tiene que guardar. Nada más. Lo recién llegado a una lista se tiñe de amarillo pálido un segundo y medio.

La misma rueda sale en todas partes:

| Dónde             | Qué hace                                                                             |
| ----------------- | ------------------------------------------------------------------------------------ |
| Entrada del dueño | Es el dibujo del taller. Gira mientras se comprueba la clave                         |
| Al entrar         | Rueda hasta su sitio y pasa a ser la del día                                         |
| Semana            | Cada día lleva la suya en pequeño: se ve cuál está lleno sin leer                    |
| Chat              | Llega rodando a la cabecera, gira mientras el bot piensa y da una vuelta al reservar |

Si una jornada dura más de doce horas, la esfera pasa sola a 24.

## Para quién

El dueño abre la página por la mañana, con las manos ocupadas y a un metro de la pantalla. Lo que necesita va en la franja oscura de arriba, que cabe entera en un móvil: a qué hora viene el siguiente, quién es, a qué viene y cuántos avisos hay. La hora es lo más grande de la página, con diferencia.

Quien usa el chat es un cliente: ve la misma franja, más baja, y el resto es la conversación.

## Color

| Nombre            | Valor     | Para qué                                                      |
| ----------------- | --------- | ------------------------------------------------------------- |
| `--cuadro-oscuro` | `#084c59` | La franja de arriba, en las dos páginas                       |
| `--cuadro`        | `#0b6272` | Botones, enlaces, citas por venir y lo que escribe el cliente |
| `--reflectante`   | `#f2b600` | Solo «te toca». Encima va siempre tinta, nunca blanco         |
| `--tinta`         | `#14323a` | Texto                                                         |
| `--tinta-suave`   | `#4d666c` | Texto secundario y citas pasadas                              |
| `--bruma`         | `#bcd5da` | Texto secundario sobre la franja                              |
| `--suelo`         | `#e4edee` | Fondo de la conversación y de los avisos                      |
| `--linea`         | `#cbd9dc` | Separación entre filas                                        |
| `--fallo`         | `#a3271b` | Errores y citas canceladas, siempre con texto o icono         |

El amarillo no se distingue sobre blanco, así que el foco lleva además un filo de tinta por dentro.

## Letra

[Barlow Semi Condensed](https://github.com/jpt/barlow), en 400 y 600. Viene de las matrículas y las señales de carretera, se lee de lejos y es estrecha, que con nombres largos hace falta. Está en `web/letra/` con su licencia, para que se vea igual en todos los aparatos y sin pedir nada a internet.

Las horas y los teléfonos llevan cifras del mismo ancho (`tabular-nums`). No hay textos en mayúsculas.

## Forma

- Las citas y los cambios son filas con una línea entre ellas. Solo van en caja los avisos, porque cada uno es una tarea que se quita de en medio.
- Todo lo que se pulsa tiene relleno, borde o subrayado, y al menos 40 px de alto. Una etiqueta («Siguiente», «Ahora») no lleva borde.
- Esquinas: 16 px en cajas, 8 px en botones y campos.
- En el chat, los botones van dentro de la respuesta a la que contestan. Los días llevan sus horas en columnas; el «sí» a reservar o a mover va relleno y los demás, con borde. El «sí» a cancelar también va con borde, porque no se puede deshacer. Al llegar otra respuesta, los de la anterior se quedan como texto.
- Los datos de una cita se leen en dos columnas: qué es, en suave, y su valor, en 600.
- Con el teclado del móvil abierto, el chat reduce la cabecera y deja a la vista la pregunta, sus botones y el campo.
- Dos columnas desde 1100 px. Por debajo van seguidas: citas, avisos y cambios.

## Movimiento

Todo usa la misma curva, `cubic-bezier(0.16, 1, 0.3, 1)`: sale deprisa y se asienta.

| Momento                   | Qué pasa                                                           | Dura          |
| ------------------------- | ------------------------------------------------------------------ | ------------- |
| Entrar con la clave       | La rueda va a su sitio, se dibujan las citas y la hoja blanca sube | 0,9 s         |
| Recargar                  | Igual, sin la hoja; las filas llegan desde la izquierda            | 0,6 s         |
| Llega algo nuevo          | La fila entra, las demás le hacen sitio y se tiñe un momento       | 0,4 s         |
| Se va algo                | Sale hacia la derecha mientras las demás cierran el hueco          | 0,18 y 0,28 s |
| Hoy, semana y otra semana | El contenido entra por el lado hacia el que se va                  | 0,28 s        |
| Clave equivocada          | El campo se sacude. Lo escrito no se borra                         | 0,3 s         |
| Mensaje del chat          | Sube desde el lado de quien habla. El bot piensa: la rueda gira    | 0,26 s        |
| Cita reservada            | La rueda de la cabecera da una vuelta                              | 0,9 s         |
| Mensaje sin respuesta     | El aviso se sacude una vez y se queda hasta reintentar             | 0,32 s        |
| Pasa un minuto            | Cambian los textos y la aguja. No se mueve nada más                |               |

Ninguna animación impide pulsar, con una excepción: los botones que acaban de quedar bajo el dedo (los de una respuesta nueva, los avisos que suben al irse otro) esperan 0,7 s, atenuados, para que un doble toque no confirme algo sin leer. Con movimiento reducido no hay ninguna: cada cosa sale ya en su sitio.

## Textos

- Se trata de tú al dueño. Al cliente, como diga la ficha.
- Un botón dice lo que hace («Marcar como atendido») y el resultado usa las mismas palabras («El aviso de Ana está atendido»).
- Un error dice qué ha pasado y qué se puede hacer.
- Una espera larga dice cuánto lleva y qué pasará si no sale bien.
- Si no hay conexión se dice, y de qué hora es lo que se está viendo.
