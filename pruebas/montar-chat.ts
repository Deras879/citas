import { createServer } from 'node:http';
import { abrirAgenda } from '../src/agenda.ts';
import { crearConversaciones, type Entendido, esquemaTurno } from '../src/conversacion.ts';
import type { Ficha } from '../src/ficha.ts';
import { escuchar } from '../src/http.ts';
import { abrirServidor } from '../src/servidor.ts';
import { taller } from './charla.ts';

/** Qué le pasa a un mensaje por el camino. */
export type Camino = {
  /** Lo que tarda el modelo. */
  tarda?: number;
  /** `antes`: no llega a la agenda. `despues`: la agenda lo atiende, pero la respuesta se pierde. */
  falla?: 'antes' | 'despues';
};

const CLAVES: [RegExp, string][] = [
  [/servicios y precios/i, 'servicios'],
  [/horario/i, 'horario'],
  [/^hola$/i, 'saludo'],
  [/avisa/i, 'persona'],
  [/(?:mover|cancelar) mi cita/i, 'cita_existente'],
  [/parking|</i, 'sin_dato'],
  [/^sí/i, 'confirmar'],
];

/** Lo que entendería un modelo que acierta, con lo justo para estas pruebas. */
export function entender(mensaje: string): Entendido {
  const clave = CLAVES.find(([patron]) => patron.test(mensaje))?.[1] ?? 'reservar';
  const nombre = mensaje.match(/soy (\p{Lu}\p{L}+(?: \p{Lu}\p{L}+)*)/u)?.[1] ?? '';
  return { peticiones: [{ pide: mensaje, clave }], servicio: '', nombre };
}

/**
 * El chat de verdad, con su servidor, su conversación y su agenda. En lugar de n8n y el modelo hay
 * un flujo de mentira al que se le dice cuánto tarda y cuándo falla.
 */
export async function montarChat(opciones: { ficha?: Ficha; esperaMs?: number } = {}) {
  const { ficha = taller, esperaMs = 5000 } = opciones;
  /** Lunes 1 de febrero de 2027 a las 12:00 en Madrid. */
  const ahora = () => Date.parse('2027-02-01T11:00:00Z');
  const agenda = abrirAgenda({ ficha, archivo: ':memory:', ahora });
  let conversaciones = crearConversaciones({ ficha, agenda, ahora });
  const camino: Camino = {};
  const recibidos: string[] = [];
  const flujo = await escuchar(
    createServer(async (peticion, respuesta) => {
      let cuerpo = '';
      for await (const trozo of peticion) cuerpo += trozo;
      const datos = JSON.parse(cuerpo);
      recibidos.push(datos.mensaje);
      const { tarda = 0, falla } = camino;
      await new Promise((listo) => setTimeout(listo, tarda));
      const contestar = (estado: number, que: object) => {
        respuesta.writeHead(estado, { 'content-type': 'application/json' });
        respuesta.end(JSON.stringify(que));
      };
      if (falla === 'antes') return contestar(502, { error: 'sin respuesta' });
      try {
        const turno = esquemaTurno.parse({ ...datos, entendido: entender(datos.mensaje) });
        const texto = conversaciones.turno(turno);
        if (falla === 'despues') return respuesta.destroy();
        contestar(200, { respuesta: texto });
      } catch {
        contestar(502, { error: 'sin respuesta' });
      }
    }),
  );
  const servidor = await abrirServidor({
    ficha,
    agenda,
    claveDueno: 'clave de prueba',
    // Se pregunta siempre a la que hay en ese momento: `olvidar` hace de reinicio.
    conversaciones: {
      contexto: (...datos) => conversaciones.contexto(...datos),
      turno: (...datos) => conversaciones.turno(...datos),
      contestado: (...datos) => conversaciones.contestado(...datos),
      recuerda: (...datos) => conversaciones.recuerda(...datos),
      abandonar: (...datos) => conversaciones.abandonar(...datos),
      retomarMensaje: (...datos) => conversaciones.retomarMensaje(...datos),
    },
    webhook: flujo.url,
    esperaMs,
  });
  return {
    url: servidor.url,
    agenda,
    camino,
    /** Los mensajes que han pasado por el flujo. */
    recibidos,
    /** Todo lo que ha cambiado en la agenda, de lo primero a lo último. */
    cambios: () =>
      agenda
        .historial()
        .map(({ tipo, despues }) => [tipo, despues?.fecha, despues?.hora].filter(Boolean).join(' '))
        .reverse(),
    olvidar: () => {
      conversaciones = crearConversaciones({ ficha, agenda, ahora });
    },
    cerrar: async () => {
      await servidor.cerrar();
      await flujo.cerrar();
      agenda.cerrar();
    },
  };
}
