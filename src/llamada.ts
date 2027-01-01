import { normalizar } from './lectura.ts';

/**
 * «Sara Mora, llamadme al 600 000 041» da un teléfono, y «pero llamadme por la tarde» dice cuándo
 * llamar, no cuándo es la cita. Aquí se aparta esa petición y se queda lo que sirve para la cita.
 */

/** Lo que se manda o se da para avisar a alguien. */
const TOQUE =
  '(?:un|una|el|los) (?:toque|telefonazo|llamad\\p{L}*|whats\\p{L}*|wh?as+ap\\p{L}*|sms|mensaj\\p{L}*|avisos?|recados?|correos?|email)';
const DAR =
  '(?:da|de|dad|dan|dais|das|deis|des|den|dar|dej\\p{L}*|mand\\p{L}*|envi\\p{L}*|pon\\p{L}*|pas\\p{L}*|ech\\p{L}*|peg\\p{L}*|hac\\p{L}*|hag\\p{L}*|haz)';
const PEDIR = '(?:pod\\p{L}*|pued\\p{L}*|vais a|vas a|van a|va a|ten\\p{L}+ que)';
/** Que le llamen, le escriban o le avisen a quien habla. «Me llamo» y «me llaman» son su nombre. */
const VERBO = `(?:${[
  `(?:me|nos) (?:${PEDIR} )?(?:llam(?:a|as|ais|e|es|eis|en|ar|arais|aran|areis)|(?:avis|contact|localic|localiz)(?:a|as|ais|e|es|eis|en|ar|arais|aran|areis)|telefone\\p{L}+|escrib\\p{L}+|contest\\p{L}+|respond\\p{L}+|${DAR} ${TOQUE})`,
  `(?:${PEDIR} )?(?:llam|avis|contact|localiz|telefone|escrib|contest|respond)\\p{L}*(?:me|nos)`,
  `(?:${PEDIR} )?${DAR}(?:me|nos) ${TOQUE}`,
  // Quien pide la cita para otra persona: «es para mi hija Eva, llamadla por la tarde».
  `(?:${PEDIR} )?llam(?:a|e|ad|en|ar)(?:la|le|lo)`,
  'prefier\\p{L}+ (?:que sea )?(?:por |un |una |el )?(?:whats\\p{L}*|wh?as+ap\\p{L}*|sms|mensaj\\p{L}*|llamad\\p{L}*)',
  `(?:${PEDIR} )?(?:contact\\p{L}*|pon\\p{L}* en contacto) con(?:migo| nosotr[oa]s)`,
  `(?:${PEDIR} )?(?:llam(?:ad|ar|en|e|eis|ais)|escrib(?:id|ir|an|a|ais)|avis(?:ad|ar|en|e|eis|ais)|${DAR} ${TOQUE})(?= (?:al?|en el) (?:\\p{L}+ ){0,2}[+\\d])`,
].join('|')})(?!\\p{L})`;
const DELANTE =
  '(?:(?:y|e|pero|mejor|pues|o|que|si|no|tampoco|hace falta|por favor|porfa|prefiero|preferiria|me gustaria|quiero|quisiera|querria|necesito|para|entonces|solo|tambien|luego|eso) )*';
const RATO =
  '(?:(?:por|a|en|de) las? (?:tarde|manana|noche)s?|al? mediodia|(?:a partir|despues|antes) de(?:l| las?)? \\S+|(?:sobre|desde|hasta|a) las? \\S+|entre las? \\S+ y las? \\S+|de \\d+ a \\d+|manana|hoy|cuando \\p{L}+)';
/** «Si pasa algo, llamadme», «para cualquier cosa me llamáis». */
const EN_CASO = '(?:si|por si|cuando|en caso|para cualquier|para lo que)(?: (?!y )\\p{L}+){1,6}?,?';
const PIDE = new RegExp(
  `(?<![\\p{L}\\d])(?:(?<=(?:^|[,.;:]|\\b(?:pero|y)) *)(?:mejor )?(?:${RATO}|${EN_CASO}) ${VERBO}|(${DELANTE})${VERBO})`,
  'u',
);
const TELEFONO = /^([^,.;:!?\n]*?)(\(?(?:\+|\b)\d(?:[\s().-]{0,2}\d){4,})/;
/** Detrás del teléfono, sigue hablando de la llamada: «para confirmar», «por la tarde». */
const SIGUE =
  /^ *(?:(?:pero|mejor|o|siempre|solo) )*(?:si|para|cuando|que|por|a|al|antes|despues|en|entre|sobre|hacia|de|desde|hasta|manana|hoy|el|los|solo|mejor|con|cualquier|porque|ya)\b(?! nombre)(?! (?:al? )?[+\d]{3})/;
/** Ahí se acaba lo de la llamada. */
const ACABA =
  /[,.;:!?\n]| (?:y |e |que )?(?:soy|me llamo|mi nombre|a nombre|el nombre)\b| y (?!(?:(?:por )?las? )?(?:tarde|noche|manana)s?\b|las? \d|(?:(?:lo|os|te|le) )?(?:habl|cuent|vemos|dig|explic|coment|mir|qued)\p{L}*)/u;
/** Lo que se añade después: «llamadme al 600 000 041, mejor por la tarde». */
const OTRO_RATO = new RegExp(
  `(?:[,;] *|\\. +)(?:(?:pero|mejor|y|que|porque|si puede ser|a ser posible|preferiblemente|siempre|solo) )*${RATO}(?:(?! y | soy | me llamo |\\d{3})[^,.;:!?])*`,
  'gu',
);
const NOMBRE = /\p{Lu}\p{L}+(?: \p{Lu}\p{L}+)+/gu;

/** En minúsculas y sin acentos, pero con cada letra en su sitio. */
const enSuSitio = (texto: string) =>
  [...texto]
    .map((letra) => (normalizar(letra) || ' ').slice(0, letra.length).padEnd(letra.length))
    .join('');

/** Quita los ratos que se dicen a partir de un punto del mensaje. */
function sinRatos(mensaje: string, desde: number): string {
  let limpio = mensaje;
  for (const m of [...enSuSitio(mensaje.slice(desde)).matchAll(OTRO_RATO)].reverse()) {
    const inicio = desde + m.index;
    limpio = `${limpio.slice(0, inicio)} ${limpio.slice(inicio + m[0].length)}`;
  }
  return limpio;
}

export type SinLlamada = {
  /** El mensaje sin la petición. El teléfono y los nombres que llevaba dentro se quedan. */
  mensaje: string;
  /** Pide que le llamen. No, si lo que dice es que no lo hagan. */
  pide: boolean;
};

export function separarLlamada(
  original: string,
  /** El día y la hora ya están elegidos: «…, por la tarde» sigue hablando de la llamada. */
  conHora: boolean,
): SinLlamada {
  let hecho = '';
  let queda = original;
  let pide = false;
  /** Dónde estaba la primera petición. */
  let desde = -1;
  for (;;) {
    const plano = enSuSitio(queda);
    const m = PIDE.exec(plano);
    if (!m) {
      const resto = desde < 0 || !conHora ? hecho + queda : sinRatos(hecho + queda, desde);
      // «Y preguntad por Sara» dice a nombre de quién es.
      const entero = pide
        ? resto.replace(/\s+(?:y\s+)?pregunt\p{L}+ por (?=\p{L})/iu, ', a nombre de ')
        : resto;
      return { mensaje: entero.replace(/\s+/g, ' ').trim(), pide };
    }
    let fin = m.index + m[0].length;
    const hastaDonde = (desde: number) => {
      const largo = plano.slice(desde).search(ACABA);
      return largo < 0 ? plano.length : desde + largo;
    };
    const nombres = (desde: number, hasta: number) =>
      queda.slice(desde, hasta).match(NOMBRE)?.join(', ') ?? '';
    const niega = /\b(?:no|tampoco)\b/.test(m[1] ?? '');
    const [, enMedio = '', telefono = ''] = TELEFONO.exec(plano.slice(fin)) ?? [];
    const suyo = telefono !== '' && fin + enMedio.length <= hastaDonde(fin);
    const delante = `${hecho};${queda.slice(0, m.index)}`;
    const detrasDelSuyo = queda.slice(fin + enMedio.length + telefono.length);
    const daOtro = /\d(?:[\s().-]{0,2}\d){6}/.test(`${delante};${detrasDelSuyo}`);
    // «Llamadme Ana» es cómo se llama. «No me llaméis al…» dice qué teléfono no vale: si no da otro,
    // hay que pedírselo.
    if (/^ +\p{Lu}\p{Ll}/u.test(queda.slice(fin)) || (niega && suyo && !daOtro)) {
      hecho += queda.slice(0, fin);
      queda = queda.slice(fin);
      continue;
    }
    pide ||= !niega;
    let guarda = '';
    if (suyo) {
      const inicio = fin + enMedio.length;
      guarda = `${nombres(fin, inicio)} ${niega ? '' : telefono}`;
      fin = inicio + telefono.length;
    }
    if (!suyo || SIGUE.test(plano.slice(fin))) {
      const hasta = hastaDonde(fin);
      guarda += ` ${nombres(fin, hasta)}`;
      fin = hasta;
    }
    if (desde < 0) desde = hecho.length + m.index;
    hecho += `${queda.slice(0, m.index).replace(/¿\s*$/, '')} ${guarda} `;
    queda = queda.slice(fin).replace(/^\s*\?+/, '');
  }
}
