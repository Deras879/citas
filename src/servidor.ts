import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { z } from 'zod';
import type { Agenda } from './agenda.ts';
import { type Conversaciones, clavesDelModelo } from './conversacion.ts';
import { crearDueno, RUTA_DUENO } from './dueno.ts';
import type { Ficha } from './ficha.ts';
import { ErrorHttp, escuchar, exigirJson, leerJson, responderJson, type Servidor } from './http.ts';
import { type GrupoDeBotones, opcionesDe } from './opciones.ts';
import { RAIZ } from './rutas.ts';
import { crearTemas } from './temas.ts';

const MAXIMO_CARACTERES = 1000;

const esquemaEntrada = z.object({
  sesion: z.string().trim().min(1).max(100),
  mensaje: z.string().trim().min(1),
  /** El mismo en cada reintento, para que no se atienda dos veces. */
  id: z.string().min(1).max(100).optional(),
  /** Ya se había hablado antes: si aquí no consta, hay que decir que se ha olvidado. */
  seguida: z.boolean().optional(),
  /** Mensajes de esta conversación que se quedaron sin respuesta. */
  sinRespuesta: z.array(z.string().max(100)).max(20).optional(),
});

/** Lo que recibe quien escribe. `respuesta` basta para usar el chat sin la página. */
type Contestacion = {
  respuesta: string;
  /** Los botones que tiene debajo. */
  opciones: GrupoDeBotones[];
  /** El programa se ha reiniciado y no queda nada de lo hablado. */
  olvidada?: true;
  /** Lo que sí se contestó a mensajes que parecían perdidos. */
  atrasadas?: { id: string; respuesta: string }[];
};

const esquemaBot = z.object({ respuesta: z.string().min(1) });

type Opciones = {
  ficha: Ficha;
  agenda: Agenda;
  /** Con la que se entra en la página del dueño. */
  claveDueno: string;
  /** Guarda lo que se ha dicho en cada conversación. */
  conversaciones: Conversaciones;
  /** Dirección del flujo de n8n. */
  webhook: string;
  /** Lo que se espera como mucho al flujo entero antes de dar una respuesta de error. */
  esperaMs: number;
  /** Puerto preferido. Con 0, o si está ocupado, se usa uno libre. */
  puerto?: number;
};

export async function abrirServidor(opciones: Opciones): Promise<Servidor> {
  const { ficha, agenda, claveDueno, conversaciones, webhook, esperaMs, puerto = 0 } = opciones;
  const usted = ficha.tono.tratamiento === 'usted';
  const noDisponible = `Ahora mismo no puedo contestar. ${usted ? 'Pruebe' : 'Prueba'} otra vez dentro de un minuto o ${usted ? 'llame' : 'llama'} al ${ficha.contacto.telefono}.`;
  const archivos = archivosWeb(ficha);
  const dueno = crearDueno({ ficha, agenda, clave: claveDueno });

  /** Mensajes a los que se está contestando ahora mismo, por conversación e `id`. */
  const enCurso = new Map<string, Promise<string>>();

  /** Pasa el mensaje por el flujo. El mismo mensaje, pedido dos veces, solo pasa una. */
  function preguntar(sesion: string, mensaje: string, id: string): Promise<string> {
    const cual = JSON.stringify([sesion, id]);
    const yaPedido = enCurso.get(cual);
    if (yaPedido) return yaPedido;
    const nuevo = alFlujo(sesion, mensaje, id).finally(() => enCurso.delete(cual));
    enCurso.set(cual, nuevo);
    return nuevo;
  }

  async function alFlujo(sesion: string, mensaje: string, id: string): Promise<string> {
    const ya = conversaciones.contestado(sesion, id);
    if (ya !== undefined) return ya;
    const contexto = conversaciones.contexto(sesion, mensaje);
    conversaciones.retomarMensaje(sesion, id);
    try {
      const respuesta = await fetch(webhook, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sesion,
          mensaje,
          id,
          negocio: `${ficha.nombre}, ${ficha.actividad}`,
          soloPara: ficha.soloPara,
          servicios: ficha.servicios.map(({ id, nombre }) => ({ id, nombre })),
          claves: clavesDelModelo(ficha),
          ...contexto,
        }),
        signal: AbortSignal.timeout(esperaMs),
      });
      if (!respuesta.ok) throw new Error(`n8n contestó ${respuesta.status}`);
      return esquemaBot.parse(await respuesta.json()).respuesta;
    } catch (error) {
      // Puede haberse atendido y haberse perdido solo la vuelta: entonces no ha fallado nada.
      const hecha = conversaciones.contestado(sesion, id);
      if (hecha !== undefined) return hecha;
      conversaciones.abandonar(sesion, id);
      console.error(`Un mensaje se quedó sin respuesta: ${(error as Error).message}`);
      throw new ErrorHttp(503, noDisponible);
    }
  }

  async function conversar(datos: unknown): Promise<Contestacion> {
    const entrada = esquemaEntrada.safeParse(datos);
    if (!entrada.success) {
      throw new ErrorHttp(400, 'Hacen falta "sesion" y "mensaje", los dos con texto.');
    }
    const { sesion, mensaje, id = randomUUID(), seguida, sinRespuesta = [] } = entrada.data;
    if (mensaje.length > MAXIMO_CARACTERES) {
      throw new ErrorHttp(
        400,
        `El mensaje es demasiado largo. ${usted ? 'Resúmalo' : 'Resúmelo'} en menos de ${MAXIMO_CARACTERES} caracteres.`,
      );
    }
    const olvidada = Boolean(seguida) && !conversaciones.recuerda(sesion);
    const respuesta = await preguntar(sesion, mensaje, id);
    const atrasadas = sinRespuesta.flatMap((suya) => {
      const suRespuesta = conversaciones.contestado(sesion, suya);
      return suRespuesta === undefined ? [] : [{ id: suya, respuesta: suRespuesta }];
    });
    return {
      respuesta,
      opciones: opcionesDe(respuesta, ficha),
      ...(olvidada && { olvidada }),
      ...(atrasadas.length && { atrasadas }),
    };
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
    if (ruta.startsWith(RUTA_DUENO)) return dueno.atender(peticion, respuesta, ruta);
    if (ruta !== '/api/chat') throw new ErrorHttp(404, 'Aquí no hay nada.');
    if (peticion.method !== 'POST') throw new ErrorHttp(405, 'El chat solo admite POST.');
    exigirJson(peticion);
    responderJson(respuesta, 200, await conversar(await leerJson(peticion)));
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

  servidor.once('close', dueno.cerrar);
  return escuchar(servidor, puerto);
}

const TIPOS: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
};
/** Dirección de cada archivo de `web/` que se puede pedir. Lo demás no se sirve. */
const ARCHIVOS: Record<string, string> = {
  '/': 'index.html',
  '/dueno': 'dueno.html',
  ...Object.fromEntries(
    [
      'taller.css',
      'chat.css',
      'chat.js',
      'burbujas.js',
      'memoria.js',
      'dueno.css',
      'dueno.js',
      'fechas.js',
      'listas.js',
      'reloj.js',
      'toques.js',
      'rueda.svg',
      'letra/barlow-400.woff2',
      'letra/barlow-600.woff2',
    ].map((nombre) => [`/${nombre}`, nombre]),
  ),
};

function archivosWeb(ficha: Ficha): Map<string, { tipo: string; contenido: Buffer }> {
  const saludo = crearTemas(ficha).find((tema) => tema.clave === 'saludo')?.texto ?? '';
  const { telefono, correo } = ficha.contacto;
  const valores: Record<string, string> = {
    negocio: ficha.nombre,
    saludo,
    telefono,
    correo,
    trato: ficha.tono.tratamiento,
    maximo: `${MAXIMO_CARACTERES}`,
  };
  return new Map(
    Object.entries(ARCHIVOS).map(([direccion, nombre]) => {
      const extension = nombre.split('.').at(-1) ?? '';
      let contenido = readFileSync(join(RAIZ, 'web', nombre));
      if (extension === 'html') {
        const pagina = contenido
          .toString('utf8')
          .replace(/\{\{(\w+)\}\}/g, (_, clave) => escaparHtml(valores[clave] ?? ''));
        contenido = Buffer.from(pagina);
      }
      return [direccion, { tipo: TIPOS[extension] ?? 'application/octet-stream', contenido }];
    }),
  );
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
