import { createHash, randomInt } from 'node:crypto';
import { Rechazo } from './rechazo.ts';

/** Sin las letras y números que se confunden al leerlos o dictarlos: 0 y O, 1, I y L, U y V. */
const LETRAS = '23456789ABCDEFGHJKMNPQRSTWXYZ';
const LARGO = 10;

type Limite = { maximo: number; duranteMs: number };
/** Códigos equivocados que se admiten antes de dejar de mirar ninguno durante un rato. */
const POR_CONVERSACION: Limite = { maximo: 5, duranteMs: 15 * 60_000 };
/** Quien prueba al azar puede abrir mil conversaciones: este límite las suma todas. */
const ENTRE_TODAS: Limite = { maximo: 30, duranteMs: 60_000 };

/** Diez letras al azar son unos 48 bits: unos 400 billones de códigos. */
export function crearCodigo(): string {
  const letras = Array.from({ length: LARGO }, () => LETRAS[randomInt(LETRAS.length)]).join('');
  return `${letras.slice(0, 5)}-${letras.slice(5)}`;
}

/** Da igual cómo se escriba el código: en minúsculas, con espacios o sin guion. */
export function huellaDe(codigo: string): string {
  const limpio = codigo.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return createHash('sha256').update(limpio).digest('hex');
}

/**
 * Cuenta los códigos equivocados. Pasado el límite no se mira ninguno, tampoco los buenos:
 * si los buenos entraran, quien prueba al azar seguiría sabiendo cuándo acierta.
 */
export function crearFreno(ahora: () => number) {
  const porConversacion = new Map<string, number[]>();
  let entreTodas: number[] = [];

  const recientes = (fallos: number[], { duranteMs }: Limite) =>
    fallos.filter((cuando) => cuando > ahora() - duranteMs);

  function exigirMargen(fallos: number[], limite: Limite): void {
    const contados = recientes(fallos, limite);
    const primero = contados[0];
    if (primero === undefined || contados.length < limite.maximo) return;
    const segundos = Math.ceil((primero + limite.duranteMs - ahora()) / 1000);
    const minutos = Math.ceil(segundos / 60);
    throw new Rechazo(
      'demasiados_intentos',
      `Demasiados códigos equivocados. Se puede volver a probar en ${minutos === 1 ? 'un minuto' : `${minutos} minutos`}.`,
      segundos,
    );
  }

  return {
    comprobar(conversacion: string): void {
      exigirMargen(porConversacion.get(conversacion) ?? [], POR_CONVERSACION);
      exigirMargen(entreTodas, ENTRE_TODAS);
    },
    apuntarFallo(conversacion: string): void {
      entreTodas = [...recientes(entreTodas, ENTRE_TODAS), ahora()];
      porConversacion.set(conversacion, [...(porConversacion.get(conversacion) ?? []), ahora()]);
      for (const [una, fallos] of porConversacion) {
        const vigentes = recientes(fallos, POR_CONVERSACION);
        if (vigentes.length) porConversacion.set(una, vigentes);
        else porConversacion.delete(una);
      }
    },
  };
}

export type CodigosLeidos = {
  codigos: string[];
  /** Hay algo que quiere ser un código y no puede serlo: le falta una letra o lleva un cero. */
  mal: boolean;
  /** El mensaje con «(código)» donde estaban: ni se leen horas en ellos ni los ve el modelo. */
  limpio: string;
};

const ES_CODIGO = new RegExp(`^[${LETRAS}]{${LARGO}}$`);
const TRAS_CODIGO =
  /\bc[oó]digo(?: de (?:la |mi )?(?:cita|reserva))?(?: (?:es|era|n[uú]mero))?(?: el)?\s*[:=]?\s*["«(]?$/iu;
const compacto = (texto: string) => texto.toUpperCase().replace(/[^A-Z0-9]/g, '');
const conGuion = (junto: string) => `${junto.slice(0, 5)}-${junto.slice(5)}`;
const mezcla = (texto: string) => /\d/.test(texto) && /[A-Z]/i.test(texto);

/** Lo que se puede leer en voz alta: «representa» no es un código y «wwjjeaffne» sí. */
const SE_PRONUNCIA =
  /^(?:(?:[BCDFGPT]R|CH|[BCDFGHJKMNPQRSTWXYZ])?[AE]{1,2}(?:NS|[NSRDZBCGMPXT])?)+$/;
const CORRIENTES = /^(?:TARDE|ANTES|ENTRE|DESDE|MESES|PARTE|GENTE|TENER|TRAER|HACER|PASAR|SEMAN)$/;
const esPalabra = (letras: string) => SE_PRONUNCIA.test(letras) || CORRIENTES.test(letras);

/** El primero que hay: con su guion, todo junto o, si no, en dos grupos separados. */
function buscarCodigo(
  mensaje: string,
  loEspera: boolean,
): { tal: string; inicio: number } | undefined {
  const LETRA = '[\\p{L}\\p{N}]';
  const GRUPO = '[a-z0-9]{5}';
  const cuantas = (texto: string, clase: RegExp) =>
    texto.split(/\s+/).filter((mitad) => clase.test(mitad)).length;
  for (const une of ['\\s*[-–—_.]\\s*', '', '\\s+']) {
    // Con lo de detrás sin gastar: en «mueve ABCDE FGHJK», «mueve» también tiene cinco letras.
    const patron = new RegExp(`(?<!${LETRA})(?=(${GRUPO}${une}${GRUPO})(?!${LETRA}))`, 'giu');
    const valen = [...mensaje.matchAll(patron)]
      .map((m) => ({ tal: m[1] ?? '', inicio: m.index }))
      .filter(({ tal, inicio }) => {
        const junto = compacto(tal);
        // Sin ninguna letra es un teléfono.
        if (!ES_CODIGO.test(junto) || !/[A-Z]/.test(junto)) return false;
        const solo = !/[\p{L}\p{N}]/u.test(mensaje.replace(tal, ''));
        return (
          mezcla(junto) ||
          /[-–—_]/.test(tal) ||
          TRAS_CODIGO.test(mensaje.slice(0, inicio)) ||
          (tal === tal.toUpperCase() && mensaje !== mensaje.toUpperCase()) ||
          (loEspera && solo) ||
          // Al azar salen pocas vocales; en una palabra de verdad, una de cada dos letras.
          (junto.match(/[AE]/g)?.length ?? 0) < 3 ||
          (/\s/.test(tal)
            ? tal.split(/\s+/).some((mitad) => !esPalabra(compacto(mitad))) &&
              !tal.split(/\s+/).some((mitad) => CORRIENTES.test(compacto(mitad)))
            : !esPalabra(junto))
        );
      });
    // Entre dos que se pisan, la de más cifras y mayúsculas: «tarde» no es medio código.
    const peso = ({ tal }: { tal: string }) => cuantas(tal, /\d/) * 2 + cuantas(tal, /^[A-Z0-9]+$/);
    const mejor = valen.reduce<(typeof valen)[number] | undefined>(
      (una, otra) => (!una || peso(otra) > peso(una) ? otra : una),
      undefined,
    );
    if (mejor) return mejor;
  }
  return undefined;
}

/**
 * Los códigos que hay en un mensaje. `loEspera` si se le acaba de pedir: entonces vale también una
 * palabra suelta en minúsculas, que en otro momento sería eso, una palabra.
 */
export function leerCodigos(mensaje: string, loEspera = false): CodigosLeidos {
  const codigos: string[] = [];
  let mal = false;
  let limpio = mensaje;
  for (let hallado = buscarCodigo(limpio, loEspera); hallado; ) {
    codigos.push(conGuion(compacto(hallado.tal)));
    const fin = hallado.inicio + hallado.tal.length;
    limpio = `${limpio.slice(0, hallado.inicio)}(código)${limpio.slice(fin)}`;
    hallado = buscarCodigo(limpio, loEspera);
  }

  // Dictado a trozos: «K7P 2M9 XQRT» o letra a letra, sin nada más detrás de «el código es».
  if (!codigos.length) {
    const resto = mensaje.replace(/^.*\bc[oó]digo(?!\p{L})(?:\s+(?:es|era)\b)?/isu, '');
    const junto = compacto(resto);
    const aTrozos = resto
      .trim()
      .split(/[\s.,:-]+/)
      .every((trozo) => trozo.length <= 5);
    if (ES_CODIGO.test(junto) && aTrozos && (mezcla(junto) || resto !== mensaje)) {
      codigos.push(conGuion(junto));
      limpio = `${mensaje.slice(0, mensaje.length - resto.length)} (código)`.trim();
    }
  }

  // «Es ABCDE-FGHJ0»: con esa forma es un código aunque no lo diga.
  const conForma = (limpio.match(/\b[a-z0-9]{4,6}[-–][a-z0-9]{4,6}\b/gi) ?? []).some(mezcla);
  if (!codigos.length && (loEspera || conForma || /\bc[oó]digo(?!\p{L})/iu.test(mensaje))) {
    limpio = limpio.replace(
      /(?<![\p{L}\p{N}/:+])[a-z0-9]{2,14}(?:[-–—_][a-z0-9]{2,12})?(?![\p{L}\p{N}/:])/giu,
      (todo, inicio: number) => {
        const junto = compacto(todo);
        const trasCodigo = TRAS_CODIGO.test(limpio.slice(0, inicio));
        const loParece =
          (mezcla(junto) && junto.length > 4) ||
          (/[-–—_]/.test(todo) && todo === todo.toUpperCase() && junto.length > 6) ||
          (trasCodigo && todo === todo.toUpperCase() && junto.length > 3);
        // «10h30» es una hora.
        if (!loParece || /^\d{1,2}[A-Z]{1,5}(\d{2})?$/.test(junto)) return todo;
        mal = true;
        return '(código)';
      },
    );
  }
  return { codigos: [...new Set(codigos)], mal, limpio };
}
