import type { Ficha } from './ficha.ts';

/**
 * Los botones que el chat web pone bajo una respuesta. Salen de lo que la respuesta dice: solo se
 * ofrece lo que se está leyendo, y pulsar uno es escribir ese mensaje. Pasa por el mismo sitio que
 * lo escrito a mano y la agenda lo vuelve a comprobar todo.
 */

export type Boton = {
  /** Lo que se lee en el botón. */
  letrero: string;
  /** Lo que se envía al pulsarlo. */
  dice: string;
  /** Lo que casi siempre se quiere contestar: va relleno. Cancelar nunca lo lleva. */
  principal?: true;
};

export type GrupoDeBotones = {
  /** La línea de la respuesta a la que sustituyen. Sin ella, van al final. */
  linea?: string;
  titulo?: string;
  botones: Boton[];
};

const HORA = /\b\d{2}:\d{2}\b/g;
const minuscula = (texto: string) => texto.charAt(0).toLowerCase() + texto.slice(1);
const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);
const boton = (texto: string): Boton => ({ letrero: texto, dice: texto });
const alFinal = (...textos: string[]): GrupoDeBotones[] => [{ botones: textos.map(boton) }];
const siO = (si: string, ...textos: string[]): GrupoDeBotones[] => [
  { botones: [{ ...boton(si), principal: true }, ...textos.map(boton)] },
];

/** Un grupo por cada línea de una lista que encaje. */
function porLineas(
  respuesta: string,
  patron: RegExp,
  hacer: (partes: string[]) => Omit<GrupoDeBotones, 'linea'> | undefined,
): GrupoDeBotones[] {
  return respuesta.split('\n').flatMap((linea) => {
    const grupo = hacer(linea.match(patron)?.slice(1) ?? []);
    return grupo ? [{ linea, ...grupo }] : [];
  });
}

/** Lo que mandan los botones de la bienvenida, que se pueden pulsar en cualquier momento. */
const DE_LA_BIENVENIDA: Record<string, string> = {
  'Quiero una cita': 'reservar',
  '¿Qué servicios y precios hay?': 'servicios',
  '¿Cuál es el horario?': 'horario',
  'Quiero mover mi cita': 'cita_existente',
  'Quiero cancelar mi cita': 'cita_existente',
  'Avisa al dueño': 'persona',
};
/** Los demás solo hablan de la cita. El primero que encaja dice de qué. */
const DE_LA_CITA: [patron: RegExp, clave: string][] = [
  [/^Sí\b/, 'confirmar'],
  [/^No, déj[ae]l/, 'dejarlo'],
  [/código|^Quiero (?:moverla|cancelarla)|^La de /, 'cita_existente'],
  [/^/, 'reservar'],
];

export const esDeLaBienvenida = (mensaje: string) => mensaje.trim() in DE_LA_BIENVENIDA;

/**
 * Lo que quiere decir un botón nuestro, sin preguntárselo al modelo: el texto lo hemos escrito aquí
 * y ya se sabe. Vale para los de la bienvenida y para los de la última respuesta. Nada, si el
 * mensaje lo ha escrito el cliente a su manera.
 */
export function entenderBoton(mensaje: string, anterior: string, ficha: Ficha) {
  const dice = mensaje.trim();
  let clave = DE_LA_BIENVENIDA[dice];
  const ofrecidos = opcionesDe(anterior, ficha).flatMap(({ botones }) => botones);
  if (!clave && ofrecidos.some((uno) => uno.dice === dice)) {
    clave = DE_LA_CITA.find(([patron]) => patron.test(dice))?.[1];
  }
  if (!clave) return undefined;
  return {
    peticiones: [{ pide: dice, clave }],
    servicio: ficha.servicios.find(({ nombre }) => nombre === dice)?.id ?? '',
    nombre: dice.match(/^A nombre de (.+)$/)?.[1] ?? '',
  };
}

export function opcionesDe(respuesta: string, ficha: Ficha): GrupoDeBotones[] {
  const usted = ficha.tono.tratamiento === 'usted';
  const segun = (deTu: string, deUsted: string) => (usted ? deUsted : deTu);
  // Lo que se pregunta va siempre en el último párrafo.
  const final = respuesta.split('\n\n').at(-1) ?? '';

  if (final.startsWith('¿La reservo?')) {
    return siO(
      segun('Sí, resérvala', 'Sí, resérvela'),
      'Otra hora',
      'Otro día',
      segun('No, déjalo', 'No, déjelo'),
    );
  }
  if (final.includes('¿La muevo?')) {
    return siO(
      segun('Sí, muévela', 'Sí, muévala'),
      'Otra hora',
      'Otro día',
      segun('No, déjala como está', 'No, déjela como está'),
    );
  }
  if (final.startsWith('¿La cancelo?')) {
    return alFinal(
      segun('Sí, cancélala', 'Sí, cancélela'),
      segun('No, déjala como está', 'No, déjela como está'),
    );
  }
  if (/moverla o cancelarla\?$|moverla a otro día u otra hora, o cancelarla\?$/.test(final)) {
    return alFinal('Quiero moverla', 'Quiero cancelarla');
  }
  if (/¿Qué cambias?: el servicio, el día/.test(final)) {
    return alFinal('La hora', 'El día', 'El servicio', 'El nombre', 'El teléfono');
  }
  if (/¿Cuál quieres? (?:mover|cancelar)/.test(final)) {
    return porLineas(final, /^- (.+)$/, ([cita]) =>
      cita ? { botones: [{ letrero: cita, dice: `La de ${minuscula(cita)}` }] } : undefined,
    );
  }
  if (/¿Puede contestar(?:te|le) en el /.test(final)) return alFinal('Sí', 'No, en otro');

  if (/¿Qué día (?:y a qué hora )?(?:te|le) viene bien\?/.test(final)) {
    return porLineas(respuesta, /^- ([^:]+): (\d{2}:\d{2}\b.*)$/, ([titulo, horas]) =>
      titulo && horas
        ? {
            titulo,
            botones: (horas.match(HORA) ?? []).map((hora) => ({
              letrero: hora,
              dice: `El ${minuscula(titulo)} a las ${hora}`,
            })),
          }
        : undefined,
    );
  }
  const dias = final.match(/¿(el .+), y a qué hora\?/)?.[1];
  if (dias) {
    const cuales = dias.split(/, | o (?=el )/);
    return alFinal(...cuales.map(mayuscula));
  }
  const horas = final.match(/(?:libre a las|queda libre:) ((?:\d{2}:\d{2}|, | y )+)/)?.[1];
  if (horas && /¿A qué hora|¿Cuál prefiere/.test(final)) {
    const botones = (horas.match(HORA) ?? []).map((hora) => ({
      letrero: hora,
      dice: `A las ${hora}`,
    }));
    return [{ botones }];
  }

  if (final.startsWith('¿Qué servicio')) {
    return porLineas(final, /^- (.+)$/, ([texto]) => {
      const servicio = ficha.servicios.find(({ nombre }) => texto?.startsWith(`${nombre}: `));
      return servicio && texto
        ? { botones: [{ letrero: texto, dice: servicio.nombre }] }
        : undefined;
    });
  }
  if (final.startsWith('Me falta saber qué servicio')) {
    return alFinal(...ficha.servicios.map(({ nombre }) => nombre));
  }

  if (final.includes('«quiero otra cita»')) {
    return alFinal('Quiero otra cita', 'Quiero mover mi cita', 'Quiero cancelar mi cita');
  }
  const nombre = respuesta.match(/«(a nombre de [^»]+)»\.$/m)?.[1];
  if (nombre) return alFinal(mayuscula(nombre));
  // Quien ha pulsado «Mover mi cita» sin tener ninguna necesita por dónde salir.
  if (/necesito su código, las diez/.test(respuesta)) {
    return alFinal('No tengo el código', 'Quiero una cita nueva');
  }
  if (/^Sin el código no puedo/m.test(respuesta)) {
    return alFinal('Avisa al dueño', 'Quiero una cita nueva');
  }
  if (/«avisa al dueño»|: (?:dime|dígame) un teléfono o un correo/.test(respuesta)) {
    return alFinal('Avisa al dueño');
  }
  if (/Si quieres? (?:cita, (?:dime|dígame) qué día|una, (?:dime|dígame) para qué)/.test(final)) {
    return alFinal('Quiero una cita');
  }
  if (respuesta.startsWith('Estos son nuestros servicios')) return alFinal('Quiero una cita');
  if (final.endsWith('también pedirme una cita, moverla o cancelarla.')) {
    return alFinal('Quiero una cita', 'Quiero mover mi cita', 'Quiero cancelar mi cita');
  }
  return [];
}
