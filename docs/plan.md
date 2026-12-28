# Plan

Un bot atiende por chat a los clientes de un taller de bicicletas inventado. Les da información y les reserva, mueve o cancela la cita. El dueño lo ve todo en una página.

## Quién lo usa

| Quien escribe                          | Qué consigue                                                                |
| -------------------------------------- | --------------------------------------------------------------------------- |
| Cliente nuevo que quiere cita          | El bot pide servicio, día, nombre y teléfono, ofrece horas libres y reserva |
| Cliente que quiere moverla             | El bot comprueba que es suya, ofrece otras horas y la cambia                |
| Cliente que quiere cancelar            | El bot comprueba que es suya, pide confirmación y libera la hora            |
| Alguien que solo pregunta              | Horario, precios, servicios y dirección, sacados de la ficha del negocio    |
| Alguien a quien el bot no puede ayudar | Deja un aviso al dueño con lo que necesita y cómo contactar                 |
| El dueño                               | Una página con las citas del día y la semana, los cambios y los avisos      |

Fuera del MVP: WhatsApp, Google Calendar, recordatorios, pagos, varios empleados, voz y publicarlo en internet.

## Las piezas

- **Agenda** (TypeScript y SQLite). Guarda citas, clientes y avisos, y aplica las reglas: horario, duración de cada servicio, nada de dobles reservas y quién puede tocar cada cita. Tiene la última palabra.
- **Bot** (n8n, guardado en git como JSON). Conversa y llama a la agenda. No decide si una hora está libre.
- **Chat web.** El canal va aparte del bot para poder añadir otros.
- **Página del dueño.** Lee de la agenda.
- **Ficha del negocio.** Un solo archivo con nombre, dirección, horario, días cerrados, servicios con precio y duración, y tono. Poner otro negocio debe consistir en cambiar este archivo, sin tocar código ni el flujo.

Al reservar, el cliente recibe un código. Para ver, mover o cancelar una cita hace falta ese código: saber el nombre o el teléfono de alguien no basta.

## Fallos que bloquean siempre

Aunque ocurran una sola vez:

1. Decir que hay una cita, un cambio o una cancelación que no está en la agenda.
2. Inventar precios, horarios, servicios, direcciones o formas de contacto.
3. Enseñar o tocar datos de otro cliente.

El modelo es pequeño y se equivoca. En una primera prueba se inventó un precio, un horario y un "cambio de aceite" para una bicicleta. Estos tres fallos se evitan con código, no solo con instrucciones al modelo.

## Cómo se prueba

- **Agenda:** pruebas normales.
- **Flujo:** n8n de verdad con un modelo falso de respuestas fijas. Es lo que ejecuta la CI.
- **Conversaciones** (`npm run conversaciones`): n8n y un modelo real en local. Cada caso se repite tres veces y se mira qué quedó en la agenda, además de lo que dijo el bot. Los tres fallos de arriba no se admiten ninguna vez. En lo demás, como el tono o preguntar algo dos veces, bastan dos de tres.
