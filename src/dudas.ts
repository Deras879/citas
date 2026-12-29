import { leer, normalizar, palabrasDe } from './lectura.ts';

/**
 * Busca en un mensaje lo que el bot no sabe contestar ni puede apuntar: «¿tiene garantía?»,
 * «necesito que me la traigáis a casa». El modelo no siempre lo marca, y callarlo parece un sí.
 */

export const PREGUNTA =
  /[?¿]|^(?:(?:y|pero|si|vale|ok|perfecto|genial|bueno|oye|hola|de acuerdo|una cosa)[,.! ]+)*(?:cuanto|cuanta|cuantos|que|cual|donde|como|cuando|a que hora|teneis|haceis|aceptais|admitis|puedo|se puede|hay que|tengo que)\b/;
/** Pide que hagan algo: «quiero que me recojáis la bici», «si puede ser que me dejéis otra». */
const ENCARGO =
  /\b(?:necesit\p{L}+|quiero|quisiera|querria|queria|me gustaria|me vendria bien|si puede ser|si pudiera ser|a ver si)\b.*\b(?:que (?:me |nos |la |lo |os |se )*\p{L}+|(?:me|nos) \p{L}+(?:ais|eis|an|en))\b|\ba domicilio\b|\b(?:necesito|quiero|querria|quisiera|queria) (?:una? |la |el )?(?:factura|ticket|recibo|presupuesto|descuento|comprar\p{L}*)\b|\b(?:me |nos )(?:la |lo )?(?:recog|recoj|traeis|traigais|vend)\p{L}*/u;

/** Con lo que se pide o se pregunta por una cita. Lo que no está aquí es otra cosa. */
const DE_CITAS = new RegExp(
  `^(?:${[
    'que|cual(?:es)?|cuando|cuant[oa]s?|donde|como|quien(?:es)?|eh|perdon',
    'pued\\p{L}*|pod\\p{L}*|ser|seria|sea|son|era|esta(?:is|n|s|ria)?|estoy|hay|habria|ten\\p{L}*|tien\\p{L}*',
    'quier\\p{L}*|quer\\p{L}*|quisier\\p{L}*|necesit\\p{L}*|gustaria|hace[a-z]*|haz\\p{L}*|hag\\p{L}*|hecho|falta',
    'pon\\p{L}*|dar\\p{L}*|dame|das|dais|deis|coge\\p{L}*|coj\\p{L}*|ped\\p{L}*|pid\\p{L}*|busc\\p{L}*',
    'reserv\\p{L}*|apunt\\p{L}*|agend\\p{L}*|confirm\\p{L}*|cambi\\p{L}*|mov\\p{L}*|muev\\p{L}*|repit\\p{L}*|repet\\p{L}*',
    'pas(?:o|as|a|ar\\p{L}*|ais|eis)|ven(?:go|ir|is|gan?)?|vien\\p{L}*|vay\\p{L}*|vais|voy|vamos|van|iria|llev\\p{L}*|trae\\p{L}*|traigo',
    'arregl\\p{L}*|repar\\p{L}*|qued\\p{L}*|mir[ae]\\p{L}*|ver|vemos|tal|correct[oa]s?|urgente|entiend\\p{L}*|parece|digo|dices|decir|dime|ensen\\p{L}*',
    'horas?|dias?|citas?|huecos?|turnos?|sitio|fechas?|semanas?|mes(?:es)?|manana|tardes?|noches?|hoy|momento|rato|pronto|temprano',
    'servicios?|precios?|coste|nombres?|telefonos?|movil|numero|datos?|codigos?|localizador|resumen|libres?|disponib\\p{L}*',
    'cuest\\p{L}*|cost\\p{L}*|vale[n]?|cobr\\p{L}*|tard\\p{L}*|dura[n]?|sale[n]?|incluy\\p{L}*|total|euros?|minutos?',
    'muy|mas|menos|bien|mal|mejor|tambien|ademas|aun|todavia|luego|despues|antes|ahora|entonces|solo|siempre|igual|claro|seguro|verdad|cerca|cosa',
    'para|por|pero|con|sin|sobre|hasta|desde|entre|este|ese|esa|eso|esto|aqui|ahi|alli|mism[oa]|tod[oa]s?|algun[oa]?s?|ningun[oa]?|otr[oa]s?',
    'primer[oa]?|segund[oa]|tercer[oa]?|ultim[oa]|proxim[oa]|siguiente|gracias|hola|buen[oa]s?|perfecto|genial|oye|favor|porfa|acuerdo|vez',
    'mis?|tus?|sus?|nos|los|las|les|una?|un[oa]s|del|ya|si|no|vuestr[oa]s?',
    'hij[oa]s?|herman[oa]|padre|madre|marido|mujer|amig[oa]|pareja|novi[oa]|vecin[oa]|prim[oa]|persona|gente',
  ].join('|')})$`,
  'u',
);

type Opciones = {
  hoy: string;
  /** Lo que la ficha sí contesta, para quitarlo antes de mirar qué queda. */
  sabidas: RegExp[];
  /** Comienzos de las palabras de los servicios y de a qué se aplican. */
  propias: Set<string>;
  /** Los de sus descripciones, que contestan «¿incluye la cámara?». */
  descritas: Set<string>;
};

/** Las palabras que no hablan de la cita ni de lo que dice la ficha. */
export function loDesconocido(texto: string, opciones: Opciones): string[] {
  const { hoy, sabidas, propias, descritas } = opciones;
  let queda = normalizar(texto).replace(/\b((?:hay|teneis|tienes|tienen|habria) )algo\b/g, '$1');
  for (const sabida of sabidas) queda = queda.replace(new RegExp(sabida, 'gu'), ' ');
  const incluye = /\b(?:incluy|entra)\p{L}*/u.test(queda);
  return palabrasDe(leer(queda, { hoy }).resto).filter((palabra) => {
    if (palabra.length < 3 || /^\d+$/.test(palabra) || DE_CITAS.test(palabra)) return false;
    const raiz = palabra.slice(0, 5);
    const suya = propias.has(raiz) || propias.has(palabra.slice(0, 4));
    return !suya && !(incluye && descritas.has(raiz));
  });
}

/** Si pregunta o encarga algo que ni la ficha ni la agenda contestan. */
export function quedaUnaDuda(mensaje: string, opciones: Opciones): 'pregunta' | 'encargo' | null {
  const texto = normalizar(mensaje);
  const nuevo = (parte: string) => loDesconocido(parte, opciones).length > 0;
  if (PREGUNTA.test(texto)) {
    const preguntas = texto.includes('?')
      ? [...texto.matchAll(/([^?¿]*)\?/g)].map((m) => m[1] ?? '')
      : [texto.replace(/^.*¿/, '')];
    // Sin «¿», la pregunta empieza después de la última coma o punto.
    const sueltas = preguntas.map((entera) =>
      texto.includes('¿') ? entera : (entera.split(/[,.;!] ?/).at(-1) ?? ''),
    );
    if (sueltas.some(nuevo)) return 'pregunta';
  }
  const frases = texto.replace(/¿[^?]*\?/g, '.').split(/[.;!?]\s*|, (?=y |si |a ver)/);
  return frases.some((frase) => {
    // «Un pinchazo el viernes y necesito que…»: solo cuenta desde el encargo.
    const desde = frase.search(ENCARGO);
    return desde >= 0 && nuevo(frase.slice(desde));
  })
    ? 'encargo'
    : null;
}
