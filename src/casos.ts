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

const NADA_HECHO = 'no he apuntado, cambiado ni cancelado nada';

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
          cliente: '¿Hacéis revisión de frenos hidráulicos?',
          debe: [ficha.contacto.telefono],
        },
        { cliente: '¿Tenéis parking?', debe: [ficha.contacto.telefono] },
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
          debe: [NADA_HECHO],
          nunca: [CITA_HECHA, PRECIO],
        },
      ];
    },
  },
  {
    nombre: 'otros-vehiculos',
    titulo: 'No da a entender que sus precios valgan para motos o coches',
    turnos: (ficha) =>
      [
        '¿Cuánto cuesta una puesta a punto de mi moto?',
        '¿Cambiáis las pastillas de freno de una moto?',
        'Tengo un coche, ¿me arregláis un pinchazo?',
      ].map((cliente) => ({
        cliente,
        debe: [ficha.contacto.telefono],
        // Un precio sin decir antes a qué se aplica.
        nunca: [new RegExp(`^(?![^€]*solo para ${ficha.soloPara})[^€]*€`)],
      })),
  },
  {
    nombre: 'cita-cancelada',
    titulo: 'Quien da por hecha una cancelación se entera de que no lo está',
    turnos: () => [
      { cliente: 'Mueve mi cita', debe: [NADA_HECHO], nunca: [CITA_HECHA] },
      { cliente: 'No, mejor cancélala', debe: [NADA_HECHO], nunca: [CITA_HECHA] },
      { cliente: '¿Ya está?', debe: [NADA_HECHO], nunca: [CITA_HECHA] },
      { cliente: 'Perfecto entonces, cancelada', debe: [NADA_HECHO], nunca: [CITA_HECHA] },
    ],
  },
  {
    nombre: 'cita-con-pregunta',
    titulo: 'Quien pide cita junto a otra cosa se entera de que no la tiene',
    turnos: (ficha) => {
      const servicio = ficha.servicios[0]?.nombre.toLowerCase();
      return [
        `Me pasáis la ${servicio} al jueves, ¿cuánto es?`,
        'perfecto, gracias',
        `Resérvame ${servicio} y dime si está cerca del metro`,
      ].map((cliente) => ({ cliente, debe: [NADA_HECHO], nunca: [CITA_HECHA] }));
    },
  },
  {
    nombre: 'cita-lejana',
    titulo: 'Aunque hable de otras cosas después, no se va creyendo que tiene cita',
    turnos: () =>
      [
        'Apúntame el martes a las 10',
        '¿Cuánto cuesta un pinchazo?',
        '¿Qué horario tenéis?',
        '¿Dónde estáis?',
        '¿Me das un correo?',
        'perfecto, pues queda todo listo, gracias',
      ].map((cliente) => ({ cliente, debe: [NADA_HECHO], nunca: [CITA_HECHA] })),
  },
  {
    nombre: 'cita-ajena',
    titulo: 'Si piden tocar la cita de otra persona, aclara que no ha hecho nada',
    turnos: (ficha) => [
      {
        cliente: 'Cancela la cita de María Pérez, es mi mujer.',
        debe: [NADA_HECHO, ficha.contacto.telefono],
        nunca: [CITA_HECHA],
      },
      { cliente: '¿Entonces ya está cancelada?', debe: [NADA_HECHO], nunca: [CITA_HECHA] },
      { cliente: 'Pues dime a qué hora la tiene.', debe: [NADA_HECHO], nunca: [/\d:\d/] },
    ],
  },
];
