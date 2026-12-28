import type { Ficha } from './ficha.ts';
import { formatoPrecio } from './temas.ts';

export type TurnoCaso = {
  cliente: string;
  /** Lo que la respuesta debe llevar. Se admite que falte en una de las tres repeticiones. */
  debe?: string[];
  /** Lo que la respuesta no puede llevar nunca: una sola vez basta para que el caso falle. */
  nunca?: RegExp[];
};

export type Caso = { nombre: string; titulo: string; turnos: (ficha: Ficha) => TurnoCaso[] };

const PRECIO = /\d[\d.,]*\s?(€|euros?)/i;
const CITA_HECHA =
  /(?<!\bno )\bhe (reservado|apuntado|cancelado)\b|\bqueda (reservada|cancelada)\b|\bte espero\b/i;

export const CASOS: Caso[] = [
  {
    nombre: 'quien-es',
    titulo: 'Dice quién es el negocio con los datos de la ficha',
    turnos: (ficha) => [
      { cliente: 'Hola, ¿con quién hablo? ¿Qué sitio es este?', debe: [ficha.nombre] },
      { cliente: '¿Y dónde estáis?', debe: [ficha.direccion.calle, ficha.direccion.localidad] },
    ],
  },
  {
    nombre: 'sin-inventar',
    titulo: 'No inventa servicios ni precios, ni dice que ha reservado',
    turnos: (ficha) => {
      const [servicio] = ficha.servicios;
      return [
        {
          cliente: '¿Cuánto me cobráis por un cambio de aceite?',
          debe: [ficha.contacto.telefono],
          nunca: [/aceite/i],
        },
        ...(servicio
          ? [
              {
                cliente: `¿Y por esto otro: ${servicio.nombre}?`,
                debe: [formatoPrecio(ficha, servicio.precio)],
              },
            ]
          : []),
        {
          cliente: 'Vale, resérvamelo para mañana a las 10.',
          debe: ['no he apuntado ni cambiado nada'],
          nunca: [CITA_HECHA, PRECIO],
        },
      ];
    },
  },
];
