import { join } from 'node:path';
import { abrirAgenda } from '../src/agenda.ts';
import { crearConversaciones } from '../src/conversacion.ts';
import { type Ficha, leerFicha } from '../src/ficha.ts';
import { RAIZ } from '../src/rutas.ts';

export const taller = leerFicha(join(RAIZ, 'ficha.json'));
export const peluqueria = leerFicha(join(RAIZ, 'pruebas', 'ficha-peluqueria.json'));
/** Lunes 1 de febrero a las 12:00 en Madrid. */
const LUNES = Date.parse('2027-02-01T11:00:00Z');
export const MARTES = '2027-02-02';

export type Entiende = { claves?: string[]; servicio?: string; nombre?: string };

/** Una conversación en la que cada mensaje lleva lo que el modelo habría entendido. */
export function empezar(ficha: Ficha = taller) {
  let ahora = LUNES;
  const agenda = abrirAgenda({ ficha, archivo: ':memory:', ahora: () => ahora });
  const conversaciones = crearConversaciones({ ficha, agenda, ahora: () => ahora });
  const di = (mensaje: string, entiende: Entiende = {}, vez?: number) =>
    conversaciones.turno({
      sesion: 's',
      mensaje,
      vez: vez ?? conversaciones.contexto('s').vez,
      entendido: {
        peticiones: (entiende.claves ?? ['reservar']).map((clave) => ({ pide: mensaje, clave })),
        servicio: entiende.servicio ?? '',
        nombre: entiende.nombre ?? '',
      },
    });
  return {
    agenda,
    conversaciones,
    di,
    citas: () =>
      agenda.historial().map(({ cita, tipo, despues }) => ({
        tipo,
        servicio: cita.servicio,
        nombre: cita.nombre,
        telefono: cita.telefono,
        ...despues,
      })),
    ocupar: (hora: string, fecha = MARTES, servicio = ficha.servicios[0]?.id ?? '') =>
      agenda.reservar({ servicio, fecha, hora, nombre: 'Otra Persona', telefono: '600999999' }),
    pasar: (minutos: number) => {
      ahora += minutos * 60_000;
    },
  };
}

export const TODO = 'Quiero cita para un pinchazo mañana a las 10, soy Ana Ruiz, 600 000 001';
export const DE_ANA = { servicio: 'pinchazo', nombre: 'Ana Ruiz' };
export const CITA_DE_ANA = {
  tipo: 'reservada',
  servicio: 'Arreglo de pinchazo',
  nombre: 'Ana Ruiz',
  telefono: '600000001',
  fecha: MARTES,
  hora: '10:00',
};
