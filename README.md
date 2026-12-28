# Citas

Un bot que atiende a los clientes de un taller de bicicletas, les gestiona las citas y se las deja apuntadas al dueño.

Es un proyecto de demostración: el taller, sus precios y sus clientes son inventados.

De momento el bot contesta quién es el negocio, su horario, su dirección y sus precios. Las citas aún no están hechas. El producto y cómo se reparte están en [docs/plan.md](docs/plan.md).

![El chat en un ordenador, con el horario del taller](docs/capturas/issue-1/escritorio.png)

## Arrancarlo

Hace falta:

- [Node.js 24](https://nodejs.org/es/download)
- [Ollama](https://ollama.com/download) en marcha, con el modelo descargado: `ollama pull qwen3.5:9b` (unos 6,6 GB)

Después:

```sh
npm ci
npm run dev
```

La primera vez instala n8n 2.50.20 en `~/.cache/n8n-2.50.20`, fuera del proyecto, y eso tarda varios minutos. Las siguientes veces la espera depende del equipo: suele ir de medio minuto a dos minutos. Al final dice qué dirección abrir, normalmente `http://127.0.0.1:3000`. Con Ctrl+C se cierra todo.

| Variable        | Para qué                                           | Si no se pone            |
| --------------- | -------------------------------------------------- | ------------------------ |
| `PUERTO`        | Puerto del chat. Si está ocupado se usa otro libre | `3000`                   |
| `FICHA`         | Ruta de la ficha del negocio                       | `ficha.json`             |
| `MODELO_URL`    | Dirección de Ollama                                | `http://127.0.0.1:11434` |
| `MODELO_NOMBRE` | Modelo de Ollama                                   | `qwen3.5:9b`             |

## Cambiar de negocio

Todo lo que el bot sabe del negocio está en [ficha.json](ficha.json). Para poner otro, cambia ese archivo y vuelve a ejecutar `npm run dev`. No hay que tocar el código ni el flujo.

- `actividad` va con artículo ("un taller de bicicletas"), porque se usa dentro de una frase.
- `soloPara` dice a qué se aplican los servicios. Sale siempre junto a los precios, para que nadie entienda que valen para otra cosa.
- `horario` lleva los siete días. Cada uno es una lista de tramos con `abre` y `cierra`; un día sin tramos (`[]`) está cerrado.
- `diasCerrados` son fechas sueltas, como `2027-01-06`. Las que ya han pasado no se enseñan.
- `servicios` lleva el precio como número (`64.5`) y la duración en minutos. El `id` no se repite.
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
```

El servidor pasa a n8n el mensaje y la lista de cosas que el bot sabe contestar, cada una con su texto ya escrito a partir de la ficha (`src/temas.ts`). El flujo pide al modelo que elija cuáles responden al mensaje y devuelve esos textos. El modelo nunca escribe al cliente, así que no puede inventarse un precio ni decir que hay una cita.

El chat se puede usar sin la página:

```sh
curl http://127.0.0.1:3000/api/chat -H "content-type: application/json" \
  -d '{"sesion": "prueba", "mensaje": "¿Quiénes sois?"}'
```

Contesta `{"respuesta": "…"}`. Si algo falla, contesta `{"error": "…"}` con un texto que se puede enseñar al cliente; como mucho tarda 70 segundos.

El flujo se cambia en `n8n/bot.json`. Cada ejecución lo importa y lo publica en una carpeta de n8n temporal que se borra al cerrar, y el editor de n8n está apagado. n8n solo escucha en `127.0.0.1` y no envía telemetría.

## Comprobarlo

| Orden                    | Qué hace                                                                                      |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| `npm run lint`           | Estilo y tipos                                                                                |
| `npm run test`           | Pruebas, con n8n de verdad y un modelo falso de respuestas fijas                              |
| `npm run build`          | Compila a `dist/`                                                                             |
| `npm run conversaciones` | Conversaciones con n8n y el modelo real, tres veces cada una. Enseña lo que se dijo y si pasa |

`npm run conversaciones -- quien-es` ejecuta un solo caso. Los casos están en `src/casos.ts`.
