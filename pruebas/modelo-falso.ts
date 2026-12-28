import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

type Mensaje = { role: string; content: string };
export type Peticion = { model: string; messages: Mensaje[] };

/** Qué hace el modelo falso con un mensaje: clasificarlo, o fallar de una manera concreta. */
type Reaccion = string[] | 'callar' | 'fallar' | 'desvariar';

const REACCIONES: Record<string, Reaccion> = {
  hola: ['saludo'],
  '¿quiénes sois?': ['quienes_somos'],
  '¿a qué hora abrís?': ['horario'],
  'hola, ¿dónde estáis?': ['saludo', 'direccion'],
  '¿arregláis patinetes y a qué hora abrís?': ['sin_dato', 'horario'],
  'resérvame mañana a las 10': ['cita'],
  '¿cuánto cuestan los frenos y un pinchazo?': ['servicio_frenos', 'servicio_pinchazo'],
  '¿ya está?': ['saludo'],
  'vale, cancelada entonces': ['despedida'],
  '¿tenéis parking?': ['sin_dato'],
  '¿se puede aparcar?': ['direccion'],
  'me pasáis la puesta a punto al jueves, ¿cuánto es?': ['servicio_puesta-a-punto'],
  'perfecto, gracias': ['despedida'],
  'apúntame el jueves, ¿a qué hora abrís?': ['horario'],
  'clave inventada': ['cambio_de_aceite'],
  'no contestes': 'callar',
  'da un error': 'fallar',
  'di cualquier cosa': 'desvariar',
};

export type ModeloFalso = {
  url: string;
  nombre: string;
  /** Lo que le ha llegado, para comprobar que el mensaje pasó de verdad por él. */
  peticiones: Peticion[];
  cerrar: () => Promise<void>;
};

/** Imita la parte de Ollama que usa el bot, con respuestas fijas según el último mensaje. */
export async function abrirModeloFalso(): Promise<ModeloFalso> {
  const nombre = 'modelo-falso:latest';
  const peticiones: Peticion[] = [];
  const servidor = createServer(async (peticion, respuesta) => {
    let cuerpo = '';
    for await (const trozo of peticion) cuerpo += trozo;
    const contestar = (datos: object) => {
      respuesta.writeHead(200, { 'content-type': 'application/json' });
      respuesta.end(JSON.stringify(datos));
    };
    if (peticion.url === '/api/tags') return contestar({ models: [{ name: nombre }] });
    if (peticion.url === '/mudo') return;
    if (peticion.url === '/api/generate') return contestar({ done: true });
    if (peticion.url !== '/api/chat') return respuesta.writeHead(404).end();

    const datos = JSON.parse(cuerpo) as Peticion;
    peticiones.push(datos);
    const ultimo = datos.messages.at(-1)?.content ?? '';
    const reaccion = REACCIONES[ultimo.toLowerCase()] ?? ['sin_dato'];
    if (reaccion === 'callar') return;
    if (reaccion === 'fallar') return respuesta.writeHead(500).end('{"error":"sin memoria"}');
    const content =
      reaccion === 'desvariar'
        ? 'La puesta a punto cuesta 3 euros'
        : JSON.stringify({ peticiones: reaccion.map((clave) => ({ pide: ultimo, clave })) });
    contestar({ message: { role: 'assistant', content }, done: true });
  });
  await new Promise<void>((listo) => servidor.listen(0, '127.0.0.1', listo));
  return {
    url: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`,
    nombre,
    peticiones,
    cerrar: () =>
      new Promise((listo) => {
        servidor.close(() => listo());
        servidor.closeAllConnections();
      }),
  };
}
