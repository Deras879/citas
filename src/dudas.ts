import { leer, normalizar, palabrasDe } from './lectura.ts';

/**
 * Busca en un mensaje lo que el bot no sabe contestar ni puede apuntar: «¿tiene garantía?»,
 * «necesito que me la traigáis a casa». El modelo no siempre lo marca, y callarlo parece un sí.
 */

export const PREGUNTA =
  /[?¿]|^(?:(?:y|pero|si|vale|ok|perfecto|genial|bueno|oye|hola|de acuerdo|una cosa)[,.! ]+)*(?:cuanto|cuanta|cuantos|que|cual|donde|como|cuando|a que hora|teneis|haceis|aceptais|admitis|puedo|se puede|hay que|tengo que|dime|cuentame|explicame|quiero saber|queria saber|me dices|me decis)\b/;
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
    'has|han?|he|hemos|eres|soy|llamo|nada|algo|oyes|estaba|viaj\\p{L}*|medic[oa]|dentista|boda|reunion|clases?|examen|compromisos?',
    'posib\\p{L}*|aten\\p{L}*|atiend\\p{L}*|trabaj\\p{L}*|recib\\p{L}*|gust\\p{L}*|encant\\p{L}*|pref\\p{L}*|interes\\p{L}*|acerc\\p{L}*|plazas?|agenda|ocupad[oa]s?|llen[oa]s?|cuadr\\p{L}*|sirv\\p{L}*|servir\\p{L}*|opcion(?:es)?|quiza|saber|personas',
    'hij[oa]s?|herman[oa]|padre|madre|marido|mujer|amig[oa]|pareja|novi[oa]|vecin[oa]|prim[oa]|persona|gente',
  ].join('|')})$`,
  'u',
);

/**
 * Preguntas sobre la propia reserva, que contesta el resumen o el paso que viene detrás. Con
 * palabras de cita también se pregunta otra cosa («¿puedo ir con mi hijo?»), así que cuenta la frase.
 */
const LA_CONTESTA_EL_PASO =
  /^(?:(?:y|pero|a|o|entonces|pues) )*(?:|si|no|seguro|como|que|cual|eh|perdon|verdad|entonces|vale|de verdad|que tal|todo bien|te va bien|os va bien|es correcto|ya|ahora que|que hago(?: ahora)?|(?:que )?tengo que hacer(?: algo)?(?: mas| ahora)?|(?:que|cual) (?:nombre|telefono|servicio)(?: \p{L}+){0,2}|de que (?:dia|hora) \p{L}+|esta (?:todo|bien|listo|ya)(?: \p{L}+)?|ya esta(?: \p{L}+)?|falta algo|que (?:mas )?(?:falta|necesit\p{L}*)(?: (?:mas|de mi|saber))?|(?:a|en) (?:que )?nombre de quien(?: esta| es)?|(?:que|a que) (?:dia|hora) (?:es|era|seria|tengo|has puesto|hemos dicho)|cuando (?:es|era|seria|tengo que ir|puede ser|puedo (?:ir|venir)|teneis|hay)|para cuando(?: \p{L}+)?|(?:lo |la |me )*(?:puede|podria) ser|(?:lo |la )?(?:puedo|podemos) cambiar)$|\b(?:reserv|apunt|confirm|repit|repet)\p{L}*\b(?!.*\b(?:cancel|anul))|\b(?:hay|teneis|tienes|tienen|queda|quedan|tendri\p{L}*)\b(?! que\b).*\b(?:huecos?|horas?|libres?|citas?|sitio|algo|disponib\p{L}*)\b|\bque (?:mas )?(?:horas?|dias?|servicios?|datos?)\b|\botr[oa]s? (?:hora|dia|cita|fecha)|\bpuedo pedir\b|\bpara (?:mi|una?|otra) (?:hij|herman|padre|madre|marido|mujer|amig|pareja|novi|vecin|prim|persona)/u;

type Opciones = {
  hoy: string;
  /** Lo que la ficha sí contesta, para quitarlo antes de mirar qué queda. */
  sabidas: RegExp[];
  /** Precio, duración y lo que incluye: también está en la ficha. */
  precio: RegExp;
  /** Comienzos de las palabras de los servicios y de a qué se aplican. */
  propias: { servicios: Set<string>; soloPara: Set<string> };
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
    const suya = propias.servicios.has(raiz) || propias.soloPara.has(palabra.slice(0, 4));
    return !suya && !(incluye && descritas.has(raiz));
  });
}

const VEHICULOS =
  /\b(?:motos?|coches?|patinetes?|ciclomotor(?:es)?|scooters?|furgonetas?|camion(?:es)?|quads?|tractor(?:es)?)\b/;
/** «Tengo una boda» o «tengo un problema» no dicen para qué es el servicio. */
const NO_ES_PARA_QUIEN =
  /^(?:medic|dentis|clas|exam|reuni|boda|viaj|trabaj|curro|turno|guard|compro|juic|fisio|parti|fune|entie|lio|visit|comid|cena|cump|probl|ruid|aver|dud|preg|pris|rato|poco|par|cosa|perso|clien|espos|sueg|cunad|abuel|niet|sobrin|companer|jef|nin|chic|peque|coleg|soci|yern|nuer|tio|tia|nombr|movil)/;
/** Dice que es para algo que no es lo que atiende el negocio: «tengo una moto». */
export function esParaOtraCosa(texto: string, opciones: Opciones): boolean {
  const normal = normalizar(texto);
  const suyos = (palabra: string) => opciones.propias.soloPara.has(palabra.slice(0, 4));
  if ((normal.match(new RegExp(VEHICULOS, 'g')) ?? []).some((palabra) => !suyos(palabra)))
    return true;
  const { resto } = leer(normal, { hoy: opciones.hoy });
  return [...resto.matchAll(/\b(?:tengo|es|para|traigo) (?:una?|mi) (\p{L}{3,})/gu)].some((m) => {
    const palabra = m[1] ?? '';
    if (NO_ES_PARA_QUIEN.test(palabra) || opciones.descritas.has(palabra.slice(0, 5))) return false;
    return loDesconocido(palabra, opciones).length > 0;
  });
}

/** Si la pregunta no trae ningún dato ni es de las que contesta el paso siguiente. */
function sinRespuesta(pregunta: string, { hoy, sabidas, precio, propias }: Opciones): boolean {
  const una = pregunta
    .replace(/^(?:(?:si|vale|ok|perfecto|genial|bueno|y|pero|oye)[,. ]+)+/, '')
    .replace(/[^\p{L}\p{N}:,. ]/gu, '')
    .trim();
  if (LA_CONTESTA_EL_PASO.test(una)) return false;
  if ([...sabidas, precio].some((sabida) => new RegExp(sabida.source, 'u').test(una))) return false;
  const leido = leer(una, { hoy });
  const { fechas, horas, rango, periodo, elige, telefono, rechaza, rechazaDias } = leido;
  if (fechas.length + horas.length + rechaza.length + rechazaDias.length) return false;
  if (rango || periodo || elige || telefono || leido.fechaRara) return false;
  // Nombrar un servicio es pedirlo o preguntar por él, y eso tiene su texto.
  return !palabrasDe(una).some((palabra) => propias.servicios.has(palabra.slice(0, 5)));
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
    if (sueltas.some((una) => nuevo(una) || sinRespuesta(una, opciones))) return 'pregunta';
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
