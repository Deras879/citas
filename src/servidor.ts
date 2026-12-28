import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { z } from 'zod';
import type { Ficha } from './ficha.ts';
import { ErrorHttp, escuchar, leerJson, responderJson, type Servidor } from './http.ts';
import { RAIZ } from './rutas.ts';
import { AVISO_CITAS, crearTemas } from './temas.ts';

const MAXIMO_CARACTERES = 1000;
/** Mensajes anteriores que se recuerdan de cada sesión, y sesiones que se recuerdan a la vez. */
const MENSAJES_RECORDADOS = 4;
const SESIONES_RECORDADAS = 500;

const esquemaEntrada = z.object({
  sesion: z.string().trim().min(1).max(100),
  mensaje: z.string().trim().min(1),
});

const esquemaBot = z.object({
  respuesta: z.string().min(1),
  peticiones: z.array(z.object({ pide: z.string(), clave: z.string() })),
});

type Turno = { mensaje: string; peticiones: { pide: string; clave: string }[] };

type Sesion = {
  /** Lo último que se dijo, para que el modelo entienda el mensaje siguiente. */
  historial: Turno[];
  /** Si alguna vez se habló de una cita. No se pierde al recortar el historial. */
  huboCita: boolean;
};

type Opciones = {
  ficha: Ficha;
  /** Dirección del flujo de n8n. */
  webhook: string;
  /** Lo que se espera como mucho al flujo entero antes de dar una respuesta de error. */
  esperaMs: number;
  /** Puerto preferido. Con 0, o si está ocupado, se usa uno libre. */
  puerto?: number;
};

export async function abrirServidor(opciones: Opciones): Promise<Servidor> {
  const { ficha, webhook, esperaMs, puerto = 0 } = opciones;
  const sesiones = new Map<string, Sesion>();
  const usted = ficha.tono.tratamiento === 'usted';
  const noDisponible = `Ahora mismo no puedo contestar. ${usted ? 'Pruebe' : 'Prueba'} otra vez dentro de un minuto o ${usted ? 'llame' : 'llama'} al ${ficha.contacto.telefono}.`;
  const archivos = archivosWeb(ficha);

  async function conversar(datos: unknown): Promise<string> {
    const entrada = esquemaEntrada.safeParse(datos);
    if (!entrada.success) {
      throw new ErrorHttp(400, 'Hacen falta "sesion" y "mensaje", los dos con texto.');
    }
    const { sesion, mensaje } = entrada.data;
    if (mensaje.length > MAXIMO_CARACTERES) {
      throw new ErrorHttp(
        400,
        `El mensaje es demasiado largo. ${usted ? 'Resúmalo' : 'Resúmelo'} en menos de ${MAXIMO_CARACTERES} caracteres.`,
      );
    }

    const { historial, huboCita } = sesiones.get(sesion) ?? { historial: [], huboCita: false };
    let bot: z.infer<typeof esquemaBot>;
    try {
      const respuesta = await fetch(webhook, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sesion,
          mensaje,
          historial,
          huboCita,
          negocio: `${ficha.nombre}, ${ficha.actividad}`,
          temas: crearTemas(ficha),
          avisoCitas: AVISO_CITAS,
        }),
        signal: AbortSignal.timeout(esperaMs),
      });
      if (!respuesta.ok) throw new Error(`n8n contestó ${respuesta.status}`);
      bot = esquemaBot.parse(await respuesta.json());
    } catch (error) {
      console.error(`Un mensaje se quedó sin respuesta: ${(error as Error).message}`);
      throw new ErrorHttp(503, noDisponible);
    }

    // Se quita y se vuelve a poner para que la primera del mapa sea la más olvidada.
    sesiones.delete(sesion);
    sesiones.set(sesion, {
      historial: [...historial, { mensaje, peticiones: bot.peticiones }].slice(
        -MENSAJES_RECORDADOS,
      ),
      huboCita: huboCita || bot.peticiones.some((peticion) => peticion.clave === 'cita'),
    });
    if (sesiones.size > SESIONES_RECORDADAS) {
      for (const masOlvidada of sesiones.keys()) {
        sesiones.delete(masOlvidada);
        break;
      }
    }
    return bot.respuesta;
  }

  async function atender(peticion: IncomingMessage, respuesta: ServerResponse): Promise<void> {
    const ruta = (peticion.url ?? '/').split('?')[0] ?? '/';
    const archivo = archivos.get(ruta);
    if (archivo) {
      if (peticion.method !== 'GET' && peticion.method !== 'HEAD') {
        throw new ErrorHttp(405, 'Esta dirección solo se puede leer.');
      }
      respuesta.writeHead(200, {
        'content-type': archivo.tipo,
        'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'self'; frame-ancestors 'none'",
      });
      respuesta.end(archivo.contenido);
      return;
    }
    if (ruta !== '/api/chat') throw new ErrorHttp(404, 'Aquí no hay nada.');
    if (peticion.method !== 'POST') throw new ErrorHttp(405, 'El chat solo admite POST.');
    // Exigir JSON impide que otra web abierta en el navegador escriba aquí sin permiso.
    if (!/^application[/]json\b/i.test(peticion.headers['content-type'] ?? '')) {
      throw new ErrorHttp(415, 'El mensaje se envía como application/json.');
    }
    responderJson(respuesta, 200, { respuesta: await conversar(await leerJson(peticion)) });
  }

  const servidor = createServer((peticion, respuesta) => {
    atender(peticion, respuesta).catch((error: unknown) => {
      if (error instanceof ErrorHttp) {
        responderJson(respuesta, error.estado, { error: error.message });
      } else {
        console.error(error);
        responderJson(respuesta, 500, { error: noDisponible });
      }
    });
  });

  return escuchar(servidor, puerto);
}

function archivosWeb(ficha: Ficha): Map<string, { tipo: string; contenido: string }> {
  const leer = (nombre: string) => readFileSync(join(RAIZ, 'web', nombre), 'utf8');
  const saludo = crearTemas(ficha).find((tema) => tema.clave === 'saludo')?.texto ?? '';
  const valores: Record<string, string> = { negocio: ficha.nombre, saludo };
  const pagina = leer('index.html').replace(/\{\{(\w+)\}\}/g, (_, clave) =>
    escaparHtml(valores[clave] ?? ''),
  );
  return new Map([
    ['/', { tipo: 'text/html; charset=utf-8', contenido: pagina }],
    ['/chat.css', { tipo: 'text/css; charset=utf-8', contenido: leer('chat.css') }],
    ['/chat.js', { tipo: 'text/javascript; charset=utf-8', contenido: leer('chat.js') }],
    ['/rueda.svg', { tipo: 'image/svg+xml', contenido: leer('rueda.svg') }],
  ]);
}

function escaparHtml(texto: string): string {
  const entidades: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };
  return texto.replace(/[&<>"']/g, (caracter) => entidades[caracter] ?? caracter);
}
