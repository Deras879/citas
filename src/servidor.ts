import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { z } from 'zod';
import type { Ficha } from './ficha.ts';
import { RAIZ } from './rutas.ts';
import { crearTemas } from './temas.ts';

const MAXIMO_CARACTERES = 1000;
const MAXIMO_BYTES = 16_384;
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

export type Servidor = { url: string; cerrar: () => Promise<void> };

type Opciones = {
  ficha: Ficha;
  /** Dirección del flujo de n8n. */
  webhook: string;
  /** Lo que se espera como mucho al flujo entero antes de dar una respuesta de error. */
  esperaMs: number;
  /** Puerto preferido. Con 0, o si está ocupado, se usa uno libre. */
  puerto?: number;
};

class ErrorHttp extends Error {
  estado: number;
  constructor(estado: number, mensaje: string) {
    super(mensaje);
    this.estado = estado;
  }
}

export async function abrirServidor(opciones: Opciones): Promise<Servidor> {
  const { ficha, webhook, esperaMs, puerto = 0 } = opciones;
  const sesiones = new Map<string, Turno[]>();
  const usted = ficha.tono.tratamiento === 'usted';
  const noDisponible = `Ahora mismo no puedo contestar. ${usted ? 'Pruebe' : 'Prueba'} otra vez dentro de un minuto o ${usted ? 'llame' : 'llama'} al ${ficha.contacto.telefono}.`;
  const archivos = archivosWeb(ficha);

  async function conversar(cuerpo: string): Promise<string> {
    let datos: unknown;
    try {
      datos = JSON.parse(cuerpo);
    } catch {
      throw new ErrorHttp(400, 'El cuerpo de la petición no es un JSON válido.');
    }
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

    const historial = sesiones.get(sesion) ?? [];
    let bot: z.infer<typeof esquemaBot>;
    try {
      const respuesta = await fetch(webhook, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sesion,
          mensaje,
          historial,
          negocio: `${ficha.nombre}, ${ficha.actividad}`,
          temas: crearTemas(ficha),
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
    sesiones.set(
      sesion,
      [...historial, { mensaje, peticiones: bot.peticiones }].slice(-MENSAJES_RECORDADOS),
    );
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
    responderJson(respuesta, 200, { respuesta: await conversar(await leerCuerpo(peticion)) });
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

  const escuchar = (enPuerto: number) =>
    new Promise<void>((listo, fallo) => {
      servidor.once('error', fallo);
      servidor.listen(enPuerto, '127.0.0.1', () => {
        servidor.off('error', fallo);
        listo();
      });
    });
  await escuchar(puerto).catch((error: NodeJS.ErrnoException) => {
    if (puerto === 0 || !['EADDRINUSE', 'EACCES'].includes(error.code ?? '')) throw error;
    return escuchar(0);
  });

  return {
    url: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`,
    cerrar: () =>
      new Promise((listo) => {
        servidor.close(() => listo());
        servidor.closeAllConnections();
      }),
  };
}

async function leerCuerpo(peticion: IncomingMessage): Promise<string> {
  const trozos: Buffer[] = [];
  let bytes = 0;
  for await (const trozo of peticion as AsyncIterable<Buffer>) {
    bytes += trozo.length;
    if (bytes > MAXIMO_BYTES) throw new ErrorHttp(413, 'El mensaje es demasiado largo.');
    trozos.push(trozo);
  }
  return Buffer.concat(trozos).toString('utf8');
}

function responderJson(respuesta: ServerResponse, estado: number, datos: object): void {
  if (respuesta.headersSent || respuesta.destroyed) return;
  respuesta.writeHead(estado, { 'content-type': 'application/json; charset=utf-8' });
  respuesta.end(JSON.stringify(datos));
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
