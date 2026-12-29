import { randomBytes, randomInt } from 'node:crypto';
import { abrirAgenda } from './agenda.ts';
import { abrirApiAgenda, type Claves } from './api-agenda.ts';
import { crearConversaciones } from './conversacion.ts';
import type { Ficha } from './ficha.ts';
import { arrancarN8n, type Modelo, type N8n } from './n8n.ts';
import { alCerrar } from './procesos.ts';
import { abrirServidor } from './servidor.ts';

/** Margen sobre la espera del modelo, para que sea n8n quien avise primero de su fallo. */
const MARGEN_MS = 10_000;

export type Bot = {
  url: string;
  /** Con la que se entra en `/dueno`. */
  claveDueno: string;
  /** Dirección de la API de la agenda, y las claves de esta ejecución. */
  agenda: { url: string; claves: Claves };
  n8n: N8n;
  parar: () => Promise<void>;
};

type Opciones = {
  ficha: Ficha;
  modelo: Modelo;
  /** Archivo de la agenda, o `:memory:` para que no quede nada al cerrar. */
  archivoAgenda: string;
  /** Con la que se entra en la página del dueño. Si no se da, se inventa una. */
  claveDueno?: string;
  /** Si no se dan, se inventan unas que solo valen mientras esté en marcha. */
  claves?: Partial<Claves>;
  /** Las conversaciones de prueba lo cambian para que «el lunes» sea siempre el mismo. */
  ahora?: () => number;
  puerto?: number;
  avisar?: (texto: string) => void;
  precargar?: string[];
};

/** Enciende la agenda, n8n con el flujo publicado y el servidor del chat delante. */
export async function arrancarBot(opciones: Opciones): Promise<Bot> {
  const { ficha, modelo, archivoAgenda, ahora, puerto = 0, avisar, precargar } = opciones;
  const claves = {
    flujo: opciones.claves?.flujo ?? randomBytes(24).toString('hex'),
    dueno: opciones.claves?.dueno ?? randomBytes(24).toString('hex'),
  };
  const claveDueno = opciones.claveDueno ?? inventarClave();
  const agenda = abrirAgenda({ ficha, archivo: archivoAgenda, ahora });
  const cerrarBase = alCerrar(async () => agenda.cerrar());
  const conversaciones = crearConversaciones({ ficha, agenda, ahora });
  const api = await abrirApiAgenda(agenda, claves, conversaciones);
  const cerrarApi = alCerrar(api.cerrar);
  const n8n = await arrancarN8n({
    modelo,
    agenda: { url: api.url, clave: claves.flujo },
    avisar,
    precargar,
  });
  const servidor = await abrirServidor({
    ficha,
    agenda,
    claveDueno,
    conversaciones,
    webhook: n8n.webhook,
    esperaMs: modelo.esperaMs + MARGEN_MS,
    puerto,
  });
  const cerrarServidor = alCerrar(servidor.cerrar);
  return {
    url: servidor.url,
    claveDueno,
    agenda: { url: api.url, claves },
    n8n,
    parar: async () => {
      await cerrarServidor();
      await n8n.parar();
      await cerrarApi();
      await cerrarBase();
    },
  };
}

/** Se copia a mano de una pantalla a otra: sin letras que se confundan. */
function inventarClave(): string {
  const letras = 'abcdefghjkmnpqrstuvwxyz23456789';
  const grupo = () => Array.from({ length: 4 }, () => letras[randomInt(letras.length)]).join('');
  return [grupo(), grupo(), grupo()].join('-');
}
