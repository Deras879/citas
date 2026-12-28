import type { Ficha } from './ficha.ts';
import { arrancarN8n, type Modelo, type N8n } from './n8n.ts';
import { alCerrar } from './procesos.ts';
import { abrirServidor } from './servidor.ts';

/** Margen sobre la espera del modelo, para que sea n8n quien avise primero de su fallo. */
const MARGEN_MS = 10_000;

export type Bot = { url: string; n8n: N8n; parar: () => Promise<void> };

type Opciones = {
  ficha: Ficha;
  modelo: Modelo;
  puerto?: number;
  avisar?: (texto: string) => void;
  precargar?: string[];
};

/** Enciende n8n con el flujo publicado y el servidor del chat delante. */
export async function arrancarBot(opciones: Opciones): Promise<Bot> {
  const { ficha, modelo, puerto = 0, avisar, precargar } = opciones;
  const n8n = await arrancarN8n({ modelo, avisar, precargar });
  const servidor = await abrirServidor({
    ficha,
    webhook: n8n.webhook,
    esperaMs: modelo.esperaMs + MARGEN_MS,
    puerto,
  });
  const cerrarServidor = alCerrar(servidor.cerrar);
  return {
    url: servidor.url,
    n8n,
    parar: async () => {
      await cerrarServidor();
      await n8n.parar();
    },
  };
}
