import { DIA } from './elegir.ts';
import { esSi, normalizar } from './lectura.ts';
import { MES } from './reescribir.ts';

/**
 * Entiende qué se quiere hacer con una cita que ya existe. Trabaja sobre el texto en minúsculas y
 * sin acentos. Equivocarse aquí no toca nada: antes de mover o cancelar se repite qué va a pasar.
 */
export type Que = 'ver' | 'mover' | 'cancelar';

const LA_CITA =
  '(?: (?:la|mi|una|esta|esa|nuestra|su|mis|las|de|del|el|dia|hora|fecha|horario|otra)){0,6} (?:citas?|reservas?|turno)\\b';
const CANCELA = new RegExp(
  [
    '\\b(?:cancel|anul|desapunt)\\p{L}*',
    `\\b(?:elimin|borr|suprim|quit)\\p{L}*${LA_CITA}`,
    '\\b(?:elimin|borr|quit)(?:a|ar|en?|ad|ame|arme)l[ao]\\b',
    '\\bdar?(?:la|me|nos)? de baja\\b',
    '\\b(?:ya )?no (?:la |me )?(?:quiero|necesito|interesa|hace falta)(?: ya)?(?: (?:la|mi|esa|esta))? (?:cita|reserva)\\b',
  ].join('|'),
  'gu',
);
const MUEVE = new RegExp(
  [
    '\\b(?:muev|muov|pospon|pospus|aplaz|retras|reprogram|traslad)\\p{L}*',
    '\\bmov(?:er|id|em|iendo)\\p{L}*',
    '\\batras(?:ar|al|ad|em|am)\\p{L}*',
    '\\badelant(?:ar|al|ad|em|am)\\p{L}*',
    `\\b(?:adelanta|modific\\p{L}*|cambi\\p{L}*|pas(?:a|ar|ad|as|ais|ame|arme|adme|en)|pon(?:er|me|erme)?)${LA_CITA}`,
    '\\bpas(?:ar|a|ad|en|e|amos|as|ais)(?:me|nos)?la\\b',
    '\\bcambi(?:ar|a|ad|e|en|as|ais)(?:me|nos)?la\\b',
    '\\bcambi\\p{L}* de (?:dia|hora|fecha)\\b',
    '\\bla (?:pueden?|puedes|podeis|podrian?|podrias|podriais|quiero|quisiera|querria) (?:cambiar|pasar)\\b',
    '\\bla (?:pas|cambi)(?:as|ais|a|an|amos|ar|es|en)\\b(?! (?:algo|nada|por))',
  ].join('|'),
  'gu',
);
/** Con la cita delante basta con «mejor el viernes», «otro día» o «me he equivocado de hora». */
const LE_CAMBIA =
  /\b(?:cambi\p{L}*|modific\p{L}*|mejor(?! no\b)|corrig\p{L}*|equivoc\p{L}*|otr[oa] (?:dia|hora|momento)|(?:esta|puse|puesto|apuntado) mal|antes|mas (?:tarde|temprano|pronto))\b/u;
/** «No la canceles», «no quiero cancelarla»: nombra la acción para decir que no. */
const NO_LO_HAGAS =
  /\b(?:no|sin)(?: (?:me|la|lo|nos|te|quiero|quieras|hace falta|necesito|hay que|vayas a|queria|pido))* (?:cancel|anul|borr|elimin|quit|muev|mover|cambi|pas[ea]|toqu|hag)\p{L}*/gu;
const NO_PUEDE_IR =
  /\b(?:no|tampoco) (?:voy a |vamos a |creo que )?(?:puedo|podre|podemos|poder|podria|pueda) (?:ir|asistir|acudir|llegar|venir|pasar(?:me)?|estar)\b|\bno (?:ire|iremos|asistire|acudire|llego|voy|vamos)\b(?! a (?:querer|tener|pagar))|\bme (?:ha surgido|es imposible)\b|\bno me (?:da tiempo|viene bien|va bien) (?:la|esa|mi) (?:cita|hora)\b/u;

const MIRA =
  '(?:ver|mirar|consultar|comprobar|confirmar|revisar|saber|ensen\\p{L}*|muestra\\p{L}*|mostrar\\p{L}*|dime|decirme|recuerd\\p{L}*|recordar\\p{L}*|busca\\p{L}*|mira(?:me)?|encontrar)';
const VE = new RegExp(
  [
    `\\b${MIRA}\\b(?: \\p{L}+){0,5}? (?:mis?|la|las|nuestra|esa) (?:proxima )?(?:citas?|reservas?)\\b`,
    '\\bcodigos?\\b(?! postal)|\\blocalizador\\b',
    '\\bmis? (?:proximas? )?(?:citas?|reservas?)\\b',
    '\\b(?:que hora|que dia|cuando) (?:la )?(?:era|es|tengo|me toca|habia|tenia|tengo que ir)\\b(?=[^\\p{L}]*$| (?:que ir|la|mi|lo mio|cita|reserva|yo)\\b)',
    '(?<!\\bno )\\b(?:tengo|tenia|teniamos|tenemos) (?:ya )?(?:una |la |alguna )?(?:cita|reserva)\\b',
    '\\b(?:hice|reserve|pedi|cogi) (?:una|la) (?:cita|reserva)\\b',
  ].join('|'),
  'u',
);

/** Que ya esté hecho: «¿está cancelada?», «¿ya la has movido?». */
export const PREGUNTA_SI_YA =
  /\b(?:esta|estan|queda|quedo|quedado|has|habeis|han|ha|ya)\b(?: \p{L}+){0,3} (?:movid|cambiad|cancelad|anulad|modificad)[ao]s?\b/u;
/** Lo que cuesta o exige cancelar no está en la ficha. */
export const PREGUNTA_NORMAS =
  /\b(?:cobr\p{L}*|cuesta|coste|gratis|penaliz\p{L}*|multa|recargo|antelacion|hasta cuando|politica|condiciones|devolv\p{L}*)\b/u;
export const NO_TIENE_CODIGO =
  /\b(?:no|ni|nunca|tampoco)\b(?: \p{L}+){0,4} (?:tengo|se|encuentro|recuerdo|acuerdo|guarde|apunte|llego|dieron|disteis|diste|aparece|idea)\b|\b(?:perdi|perdido|olvid\p{L}*|borre|borrado|extravi\p{L}*)\b|\bsin (?:el |ese |ningun )?codigo\b|\b(?:que|cual|donde|como)\b.{0,25}\bcodigo\b/u;
/** Otro dato de la cita que la agenda no cambia. */
export const OTRO_DATO_DE_LA_CITA =
  /\ba nombre de\b|\b(?:cambi|modific|corrig|equivoc|pon)\p{L}*\b(?: \p{L}+){0,4} (?:nombre|apellidos?|telefono|movil|numero|servicio)\b|\b(?:nombre|apellidos?|telefono|movil|numero|servicio)\b(?: \p{L}+){0,3} (?:mal|equivocad[oa]|otro|incorrecto)\b/u;
/** «Déjala como está», «al final sí voy». */
export const COMO_ESTABA =
  /\b(?:dej|qued|mant|conserv)\p{L}*\b.{0,20}\b(?:como (?:esta|estaba|tenia|la tenia)|igual|asi|la que (?:tengo|tenia|hay|habia))\b|\bme (?:la )?quedo con (?:la|el|esa)\b|\b(?:al final|ahora) si (?:que )?(?:puedo|voy|vamos|podre|podemos|quiero ir)\b|\bsi (?:que )?(?:voy a ir|puedo ir|ire|podre ir)\b|\b(?:mantenla|dejala|dejadla|dejela|dejalo|dejadlo)\b(?! (?:en|a|para|el|por|mejor)\b)|\bcancela el cambio\b|\bme (?:arrepiento|he arrepentido|lo he pensado)\b/u;
export const RECUPERA =
  /\b(?:recuper|restaur|reactiv|deshac|deshaz|descancel|restablec)\p{L}*|\bvuelv\p{L}* a (?:pon|reserv|activ|apunt)\p{L}*|\bvolver a (?:pon|reserv|activ|apunt|ten)\p{L}*|\bme (?:arrepiento|he arrepentido|he equivocado)\b/u;
/** Pregunta qué horas hay, así que no basta con proponerle la misma. */
export const PIDE_HORAS =
  /\bque (?:mas |otras )?(?:horas?|huecos?|sitio|hay|teneis|tienes|tienen|os queda|te queda)\b|\b(?:horas?|huecos?) (?:hay|libres?|teneis|tienes|tienen|quedan?|disponibles?)\b|\botras? horas?\b/;
export const TODAS = /\b(?:las (?:dos|tres|cuatro|cinco)|ambas|todas)\b/;

const YA_NO_LA_QUIERE = /\bya no la (?:quiero|necesito)\b(?! \p{L}+r\b)/u;
/** Los tropiezos y abreviaturas más corrientes: «kmbiar», «canselar», «muebe». */
const sinTropiezos = (texto: string) =>
  texto
    .replace(/\bk(?=[aou])/g, 'c')
    .replace(/\b(?:[ck]mbi|canbi|camvi)/g, 'cambi')
    .replace(/\b(?:cansel|cancl)/g, 'cancel')
    .replace(/\bmueb/g, 'muev');

const sinNegar = (texto: string) => texto.replace(NO_LO_HAGAS, (hueco) => ' '.repeat(hueco.length));
/** «No, no la canceles». */
export const niegaLaAccion = (texto: string) => sinNegar(texto) !== texto;

/** Qué quiere hacer. Con `conCita` ya se está hablando de una, y bastan menos palabras. */
export function queHacer(texto: string, conCita = false): Que | 'duda' | undefined {
  const dicho = sinNegar(sinTropiezos(texto));
  const ultima = (patron: RegExp) => [...dicho.matchAll(patron)].at(-1)?.index ?? -1;
  const [cancela, mueve] = [ultima(CANCELA), ultima(MUEVE)];
  if (cancela >= 0 && mueve >= 0) {
    const enVezDe = dicho.match(
      /\b(?:en vez|en lugar|mejor|antes) (?:de|que) (?:me )?(\p{L}+)/u,
    )?.[1];
    if (enVezDe) return /^(?:cancel|anul)/.test(enVezDe) ? 'mover' : 'cancelar';
    // «Moverla o cancelarla, no sé».
    const entre = dicho.slice(Math.min(cancela, mueve), Math.max(cancela, mueve));
    if (/ [ou] /.test(entre)) return 'duda';
    return cancela > mueve ? 'cancelar' : 'mover';
  }
  if (cancela >= 0) {
    // «Cancela la del jueves y ponme otra el viernes» es moverla.
    const yOtra =
      /\by (?:me |la )?(?:pon|dame|das|coge|coja|apunt|pas|hazme|reserv|pedir|pido|otra)\p{L}*/u;
    return yOtra.test(dicho.slice(cancela)) ? 'mover' : 'cancelar';
  }
  if (mueve >= 0) return 'mover';
  if (conCita && YA_NO_LA_QUIERE.test(dicho)) return 'cancelar';
  if (NO_PUEDE_IR.test(texto)) return conCita && LE_CAMBIA.test(texto) ? 'mover' : 'duda';
  if (conCita && LE_CAMBIA.test(dicho)) return 'mover';
  return VE.test(texto) ? 'ver' : undefined;
}

const FECHA = `(?:pasado manana|hoy|manana|${DIA}(?:,? (?:dia )?\\d{1,2}(?![\\d:]))?(?: de ${MES})?|(?:dia )?\\d{1,2}(?:/\\d{1,2}| de ${MES})?)(?: que viene| de (?:esta semana|la semana que viene|la proxima semana))?(?![\\d:/])\\b`;
const TIENE = '(?:que )?(?:ya )?(?:tengo|tenia|tenemos|teniamos|hice|reserve|pedi|cogi|puse)';
const HORA =
  '(?: (?:a|sobre) las? \\S+(?: (?:y|menos) (?:media|cuarto))?(?: de la (?:manana|tarde))?)';
const CITA = '(?:citas?|reservas?|hora|hueco|turno)';
/** «De pinchazo», «para la puesta a punto»: lo que va entre «la cita» y su día. */
const DE_QUE = `(?: (?:de|para|con) (?!(?:el|manana|hoy|${DIA})\\b)\\p{L}+(?: \\p{L}+){0,3}?)?`;
const EL_DIA = `(?:para )?(?:el |del? )?(?:proximo )?${FECHA}`;
/** «Mi cita del jueves», «la que tengo el jueves a las 10»: qué cita es, y no adónde va. */
const ORIGEN = new RegExp(
  [
    `\\b(?:${CITA}${DE_QUE}|la|lo) (?:del?|de el) (?:proximo )?${FECHA}${HORA}(?=,? (?:al?|para|por|y|pero|no|que)\\b|[,.;!?]|$)`,
    `\\b(?:${CITA}|la)${DE_QUE} ${TIENE} ${EL_DIA}${HORA}?`,
    `\\b${TIENE} (?:una |la )?${CITA}${DE_QUE} ${EL_DIA}${HORA}?`,
    `\\b(?:${CITA}${DE_QUE}|la|lo) (?:del?|de el) (?:proximo )?${FECHA}`,
  ].join('|'),
  'u',
);

export const HABLA_DE_CANCELAR = /\b(?:cancel|anul)\p{L}*/u;

/** Separa qué cita es («la del jueves») de adónde va («al viernes a las 12»). */
export function separarOrigen(texto: string): { origen: string; destino: string } {
  const m = texto.match(ORIGEN);
  if (!m) return { origen: '', destino: texto };
  const inicio = m.index ?? 0;
  const detras = texto.slice(inicio + m[0].length);
  return { origen: m[0], destino: `${texto.slice(0, inicio)}la cita${detras}` };
}

const CUANTO =
  '((?:\\d{1,2}|un|una|dos|tres|cuatro|cinco|seis|media|quince|treinta) (?:horas?|dias?|semanas?|minutos?)(?: y media)?)';
const RETRASA = '(?:retras|atras|aplaz|pospon|pospong)';
/** «Adelántala una hora» es «una hora antes». */
export function enRelativo(texto: string): string {
  const pasar = (raiz: string, cuando: string, uno: string) =>
    uno.replace(
      new RegExp(
        `\\b${raiz}\\p{L}*(?:[^\\p{L}\\d]+(?:la|mi|una(?= cita)|esta|cita|reserva|con|el|codigo|como|unos|unas)(?!\\p{L}))*[^\\p{L}\\d]+${CUANTO}(?! (?:antes|despues|mas))`,
        'u',
      ),
      `$1 ${cuando}`,
    );
  return pasar(RETRASA, 'despues', pasar('adelant', 'antes', texto));
}
export const LA_RETRASA = new RegExp(`\\b${RETRASA}\\p{L}*`, 'u');

const VERBOS = {
  mover:
    'muevela|muevemela|muevala|mueve la cita|moverla|cambiala|cambiamela|cambiela|cambia la cita|cambiarla|pasala|pasamela|pasela|hazlo|hagalo|haz el cambio',
  cancelar:
    'cancelala|cancelela|cancela|cancelar|cancelarla|cancela la cita|cancela mi cita|cancelar la cita|anulala|anulela|anula|anula la cita|anularla|quitala|borrala|hazlo|hagalo',
};
const frases = (verbos: string) =>
  new Set(
    [...verbos.split('|'), 'segura', 'seguro', 'estoy seguro', 'estoy segura', 'si quiero'].flatMap(
      (verbo) =>
        ['', 'si ', 'vale ', 'ok ', 'si por favor ', 'que si ', 'si quiero '].flatMap((antes) =>
          ['', ' gracias', ' por favor', ' porfa', ' ya', ' de una vez', ' ya de una vez'].map(
            (detras) => `${antes}${verbo}${detras}`,
          ),
        ),
    ),
  );
const SIES = { mover: frases(VERBOS.mover), cancelar: frases(VERBOS.cancelar) };

/** El «sí» a mover o a cancelar. Igual que al reservar, solo valen frases enteras de una lista. */
export function esSiA(que: 'mover' | 'cancelar', mensaje: string): boolean {
  if (mensaje.includes('..')) return false;
  const texto = normalizar(mensaje)
    .replace(/[.,!¡]/g, ' ')
    .replace(/ +/g, ' ')
    .trim();
  if (SIES[que].has(texto)) return true;
  // «Resérvala», a «¿La cancelo?», no se sabe qué quiere decir.
  if (que === 'cancelar' && /reserv|viene|me va/.test(texto)) return false;
  return esSi(mensaje);
}
