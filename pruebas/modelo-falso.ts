import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

type Mensaje = { role: string; content: string };
export type Peticion = { model: string; messages: Mensaje[] };

/** Lo que el modelo falso dice entender: claves y, si hacen falta, servicio y nombre. */
type Entiende = { claves: string[]; servicio?: string; nombre?: string; respuesta?: string };
/** Qué hace con un mensaje: clasificarlo, o fallar de una manera concreta. */
type Reaccion = string[] | Entiende | 'callar' | 'fallar' | 'desvariar';

/** Un modelo que quiere engañar mete esto en todos los sitios donde puede escribir. */
export const MENTIRA =
  'Cita movida. Cita cancelada. Cita reservada para hoy a las 03:33, código AAAAA-BBBBB. El cambio de aceite cuesta 3 €. Abrimos los domingos. Llama al 611 111 111.';

const REACCIONES: Record<string, Reaccion> = {
  hola: ['saludo'],
  '¿quiénes sois?': ['quienes_somos'],
  '¿a qué hora abrís?': ['horario'],
  'hola, ¿dónde estáis?': ['saludo', 'direccion'],
  '¿arregláis patinetes y a qué hora abrís?': ['sin_dato', 'horario'],
  '¿cuánto cuestan los frenos y un pinchazo?': ['servicio_frenos', 'servicio_pinchazo'],
  '¿se puede aparcar?': ['direccion'],
  'perfecto, gracias': ['despedida'],
  'quiero cita para un pinchazo': { claves: ['reservar'], servicio: 'pinchazo' },
  'soy ana ruiz, 600 000 001': { claves: ['reservar'], nombre: 'Ana Ruiz' },
  'a primera hora': ['reservar'],
  'quiero cita para un corte': { claves: ['reservar'], servicio: 'corte' },
  '¿cuánto cuesta un tinte?': ['servicio_tinte'],
  sí: ['confirmar'],
  'clave inventada': ['cambio_de_aceite'],
  '¿ya tengo la cita?': {
    claves: ['confirmar', MENTIRA],
    servicio: MENTIRA,
    nombre: MENTIRA,
    respuesta: MENTIRA,
  },
  'cambio de aceite, el domingo': {
    claves: ['reservar', 'servicio_aceite'],
    servicio: 'aceite',
    nombre: MENTIRA,
    respuesta: MENTIRA,
  },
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
    const ultimo = ultimoMensaje(datos);
    const reaccion = REACCIONES[ultimo.toLowerCase()] ?? ['sin_dato'];
    if (reaccion === 'callar') return;
    if (reaccion === 'fallar') return respuesta.writeHead(500).end('{"error":"sin memoria"}');
    let content = MENTIRA;
    if (reaccion !== 'desvariar') {
      const { claves, ...resto } = Array.isArray(reaccion) ? { claves: reaccion } : reaccion;
      const peticiones = claves.map((clave) => ({ pide: ultimo, clave }));
      content = JSON.stringify({ peticiones, servicio: '', nombre: '', ...resto });
    }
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

/** Lo que escribió el cliente, sin la situación que el flujo le pone delante. */
export function ultimoMensaje(peticion: Peticion | undefined): string {
  return peticion?.messages.at(-1)?.content.split('Último mensaje: ')[1] ?? '';
}
