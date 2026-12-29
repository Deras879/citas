import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

const MAXIMO_BYTES = 16_384;

export type Servidor = { url: string; cerrar: () => Promise<void> };

/** Un fallo que se cuenta a quien hizo la petición, con su código HTTP. */
export class ErrorHttp extends Error {
  estado: number;
  constructor(estado: number, mensaje: string) {
    super(mensaje);
    this.estado = estado;
  }
}

export async function leerJson(peticion: IncomingMessage): Promise<unknown> {
  const trozos: Buffer[] = [];
  let bytes = 0;
  for await (const trozo of peticion as AsyncIterable<Buffer>) {
    bytes += trozo.length;
    if (bytes > MAXIMO_BYTES) throw new ErrorHttp(413, 'El mensaje es demasiado largo.');
    trozos.push(trozo);
  }
  try {
    return JSON.parse(Buffer.concat(trozos).toString('utf8'));
  } catch {
    throw new ErrorHttp(400, 'El cuerpo de la petición no es un JSON válido.');
  }
}

/** Exigir JSON impide que otra web abierta en el navegador escriba aquí sin permiso. */
export function exigirJson(peticion: IncomingMessage): void {
  if (/^application[/]json\b/i.test(peticion.headers['content-type'] ?? '')) return;
  throw new ErrorHttp(415, 'El mensaje se envía como application/json.');
}

export function responderJson(respuesta: ServerResponse, estado: number, datos: object): void {
  if (respuesta.headersSent || respuesta.destroyed) return;
  respuesta.writeHead(estado, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  respuesta.end(JSON.stringify(datos));
}

/** Escucha solo en este equipo. Con el puerto 0, o si el pedido está ocupado, usa uno libre. */
export async function escuchar(servidor: Server, puerto = 0): Promise<Servidor> {
  const enPuerto = (cual: number) =>
    new Promise<void>((listo, fallo) => {
      servidor.once('error', fallo);
      servidor.listen(cual, '127.0.0.1', () => {
        servidor.off('error', fallo);
        listo();
      });
    });
  await enPuerto(puerto).catch((error: NodeJS.ErrnoException) => {
    if (puerto === 0 || !['EADDRINUSE', 'EACCES'].includes(error.code ?? '')) throw error;
    return enPuerto(0);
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
