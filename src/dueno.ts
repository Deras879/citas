import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import type { Agenda, Panel } from './agenda.ts';
import { DIAS, type Ficha } from './ficha.ts';
import { DIA_MS } from './horas.ts';
import { ErrorHttp, exigirJson, leerJson, responderJson } from './http.ts';
import { Rechazo } from './rechazo.ts';

/** Todo lo que cuelga de aquí pide haber entrado, menos `entrar` y `sesion`. */
export const RUTA_DUENO = '/api/dueno/';

const GALLETA = 'dueno';
const SESION_MS = 30 * DIA_MS;
/** Claves equivocadas que se admiten por minuto entre todos los que prueben. */
const FALLOS_POR_MINUTO = 10;
/** Cada cuánto se manda la hora. La página da por perdida la conexión si deja de llegar. */
const LATIDO_MS = 10_000;

const esquemaEntrar = z.object({ clave: z.string().max(200) });
const esquemaAtender = z.object({
  id: z.int().positive(),
  version: z.int().nonnegative(),
  atendido: z.boolean(),
});

/** Lo que recibe la página: la agenda, y cuándo se abre para saber qué días están cerrados. */
export type EstadoDueno = Omit<Panel, 'ahora'> & {
  hoy: string;
  /** De lunes a domingo. */
  horario: { abre: string; cierra: string }[][];
  diasCerrados: Ficha['diasCerrados'];
};

type Sesion = { caduca: number; abiertas: Set<ServerResponse> };
type Opciones = { ficha: Ficha; agenda: Agenda; clave: string };

/** Lo que hay detrás de la página del dueño: la entrada con clave y la agenda en directo. */
export function crearDueno({ ficha, agenda, clave }: Opciones) {
  const huella = (texto: string) => createHash('sha256').update(texto).digest();
  const buena = huella(clave);
  const sesiones = new Map<string, Sesion>();
  let fallos: number[] = [];

  const galletaDe = (peticion: IncomingMessage) =>
    peticion.headers.cookie?.match(new RegExp(`(?:^|;\\s*)${GALLETA}=([\\w-]+)`))?.[1] ?? '';

  function sesionDe(peticion: IncomingMessage): Sesion | undefined {
    const sesion = sesiones.get(galletaDe(peticion));
    return sesion && sesion.caduca > Date.now() ? sesion : undefined;
  }

  function cerrarSesion(cual: string): void {
    for (const abierta of sesiones.get(cual)?.abiertas ?? []) abierta.end();
    sesiones.delete(cual);
  }

  function cerrarCaducadas(): void {
    for (const [cual, { caduca }] of sesiones) if (caduca <= Date.now()) cerrarSesion(cual);
  }

  function ponerGalleta(respuesta: ServerResponse, valor: string, segundos: number): void {
    respuesta.setHeader(
      'set-cookie',
      `${GALLETA}=${valor}; Path=${RUTA_DUENO}; HttpOnly; SameSite=Strict; Max-Age=${segundos}`,
    );
  }

  function entrar(respuesta: ServerResponse, datos: unknown): void {
    const pedido = esquemaEntrar.safeParse(datos);
    if (!pedido.success) throw new ErrorHttp(400, 'Falta la clave.');
    const ahora = Date.now();
    fallos = fallos.filter((cuando) => cuando > ahora - 60_000);
    if (fallos.length >= FALLOS_POR_MINUTO) {
      throw new ErrorHttp(429, 'Demasiados intentos seguidos. Espera un minuto y vuelve a probar.');
    }
    // El teclado del móvil deja a veces un espacio al final.
    if (!timingSafeEqual(huella(pedido.data.clave.trim()), buena)) {
      fallos.push(ahora);
      throw new ErrorHttp(401, 'Esa no es la clave. Revisa las mayúsculas y vuelve a probar.');
    }
    cerrarCaducadas();
    const nueva = randomBytes(24).toString('base64url');
    sesiones.set(nueva, { caduca: ahora + SESION_MS, abiertas: new Set() });
    ponerGalleta(respuesta, nueva, SESION_MS / 1000);
    responderJson(respuesta, 200, { abierta: true });
  }

  /** La hora va aparte para no repetirlo todo cada vez que avanza. */
  function leer(): { hora: string; panel: string } {
    const { ahora, ...panel } = agenda.panel();
    const estado: EstadoDueno = {
      ...panel,
      hoy: ahora.fecha,
      horario: DIAS.map((dia) => ficha.horario[dia]),
      diasCerrados: ficha.diasCerrados,
    };
    return {
      hora: `event: hora\ndata: ${JSON.stringify(ahora)}\n\n`,
      panel: `event: panel\ndata: ${JSON.stringify(estado)}\n\n`,
    };
  }

  let enviado = '';
  function repartir(): void {
    cerrarCaducadas();
    const abiertas = [...sesiones.values()].flatMap((sesion) => [...sesion.abiertas]);
    if (!abiertas.length) return;
    const { hora, panel } = leer();
    for (const abierta of abiertas) abierta.write(panel === enviado ? hora : hora + panel);
    enviado = panel;
  }

  function seguir(respuesta: ServerResponse, { abiertas }: Sesion): void {
    // Primero los que ya estaban: lo que se manda ahora cuenta como enviado a todos.
    repartir();
    const { hora, panel } = leer();
    enviado = panel;
    respuesta.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
    });
    respuesta.write(hora + panel);
    abiertas.add(respuesta);
    respuesta.once('close', () => abiertas.delete(respuesta));
  }

  function atenderAviso(datos: unknown): object {
    const pedido = esquemaAtender.safeParse(datos);
    if (!pedido.success) throw new ErrorHttp(400, 'Hacen falta "id", "version" y "atendido".');
    const { id, version, atendido } = pedido.data;
    try {
      agenda.atender(id, version, atendido);
    } catch (error) {
      if (!(error instanceof Rechazo)) throw error;
      throw new ErrorHttp(error.motivo === 'aviso_cambiado' ? 409 : 404, error.message);
    }
    return { atendido };
  }

  /** Un fallo al enseñar la agenda no puede estropear la reserva que lo ha provocado. */
  function repartirSinFallar(): void {
    try {
      repartir();
    } catch (error) {
      console.error(`La página del dueño no se ha puesto al día: ${(error as Error).message}`);
    }
  }

  let pendiente = false;
  const dejarDeOir = agenda.alCambiar(() => {
    if (pendiente) return;
    pendiente = true;
    setImmediate(() => {
      pendiente = false;
      repartirSinFallar();
    });
  });
  const latido = setInterval(repartirSinFallar, LATIDO_MS);

  return {
    async atender(
      peticion: IncomingMessage,
      respuesta: ServerResponse,
      ruta: string,
    ): Promise<void> {
      const que = `${peticion.method} ${ruta.slice(RUTA_DUENO.length)}`;
      const sesion = sesionDe(peticion);
      if (que === 'GET sesion') return responderJson(respuesta, 200, { abierta: Boolean(sesion) });
      if (que === 'POST entrar') {
        exigirJson(peticion);
        return entrar(respuesta, await leerJson(peticion));
      }
      // Sin entrar no se sabe ni qué direcciones hay.
      if (!sesion) throw new ErrorHttp(401, 'Hace falta entrar con la clave.');
      if (que === 'GET eventos') return seguir(respuesta, sesion);
      if (que === 'POST salir') {
        exigirJson(peticion);
        cerrarSesion(galletaDe(peticion));
        ponerGalleta(respuesta, '', 0);
        return responderJson(respuesta, 200, { abierta: false });
      }
      if (que === 'POST atender') {
        exigirJson(peticion);
        return responderJson(respuesta, 200, atenderAviso(await leerJson(peticion)));
      }
      throw new ErrorHttp(404, 'Aquí no hay nada.');
    },
    cerrar(): void {
      clearInterval(latido);
      dejarDeOir();
    },
  };
}
