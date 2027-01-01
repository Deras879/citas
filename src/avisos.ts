import type { Agenda, Frase } from './agenda.ts';
import type { Ficha } from './ficha.ts';
import { esSi, leer, normalizar, palabrasDe } from './lectura.ts';
import { separarLlamada } from './llamada.ts';

/**
 * El aviso al dueño: cuándo se ofrece, qué hace falta para dejarlo y lo que se dice de él. El modelo
 * solo ayuda a ver que alguien está molesto o quiere hablar con una persona. Nunca guarda nada ni
 * escribe lo que lee el cliente.
 */

const QUIEN =
  '(?:personas?|human[oa]s?|alguien|duen[oa]s?|jef[ea]s?|encargad[oa]s?|responsables?|mecanic[oa]s?|operador(?:a|es)?|agente|gerente|propietari[oa]|equipo|emplead[oa]s?|trabajador(?:a|es)?|companer[oa]s?)';
const HASTA = (cuantas: number) => `(?: \\p{L}+){0,${cuantas}}`;
/** Pide con todas las letras que le atienda una persona, o que se le diga algo al dueño. */
const LO_PIDE = [
  `(?<!\\b(?:de|tras|al|he|has|ha|he podido) )\\b(?:hablar|contactar|tratar|conectar(?:me)?|comunicar(?:me)?|chatear)${HASTA(3)} con${HASTA(3)} ${QUIEN}`,
  `\\bque${HASTA(2)} hable${HASTA(2)} con${HASTA(2)} ${QUIEN}`,
  `\\b(?:pasa|pase|pasad|pasen|pasar|pon|ponga|poned|poner|comunica|comunique|deriva|derivar)(?:me|nos)(?:lo|la)? (?:con|a)${HASTA(2)} ${QUIEN}`,
  `\\b(?:me|nos) (?:pas\\p{L}+|pon\\p{L}+|deriv\\p{L}+) con${HASTA(2)} ${QUIEN}`,
  `\\b(?:me|nos) (?:atiend|llam|contest|respond|escrib|ayud|contact|hag)\\p{L}*${HASTA(2)} ${QUIEN}`,
  '\\b(?:me|nos) (?:pued|pod)\\p{L}* (?:llamar|telefonear)\\b',
  `\\b(?:atiend|atend)\\p{L}*(?:me|nos)?${HASTA(2)} ${QUIEN}`,
  `\\b${QUIEN}${HASTA(3)} (?:me|nos) (?:pued\\p{L}+|podri\\p{L}+|llam\\p{L}+|contest\\p{L}+|respond\\p{L}+|atiend\\p{L}+|atend\\p{L}+|ayud\\p{L}+|expli\\p{L}+)`,
  '\\b(?:quiero|necesito|prefiero|quisiera|querria|dame|dadme|busco)(?: a)? (?:un|una|al?|el|la) (?:persona|human[oa]|duen[oa]|encargad[oa]|responsable|operador[a]?|agente)\\b',
  '\\b(?:hay|esta) alguien(?: (?:ahi|aqui|al otro lado|human[oa]|real|de verdad|vivo|mas|disponible)|(?= ?[?.!]*$))',
  '\\b(?:persona|human[oa]) (?:de verdad|real|de carne)',
  '\\b(?:que|podeis|puedes|puede|pueden|podriais|podrias|podria|podrian)(?: \\p{L}+)? (?:me|nos) (?:llam(?:e|en|eis|es|ar|arais|aran)|contact(?:e|en|eis|ar)|telefone\\p{L}+|conteste[ni]?s?|respondan?|escriban?|devuelv\\p{L}+ la llamada)\\b(?! \\p{L}+ (?:es|y soy))',
  '\\b(?:podeis|puedes|puede|pueden|podriais|podrias|podria|podrian|quiero|necesito|deben|teneis que|tienen que) (?:llamar|contactar|telefonear|contestar|responder)(?:me|nos)\\b',
  '(?<!\\bno )\\b(?:llama|llame|llamen|llamad|llameis|contacta|contacten|contactad|telefonea)(?:me|nos)\\b',
  `\\b(?:dej|mand|pas|envi|escrib|pon|apunt|hac|haz|traslad)\\p{L}*${HASTA(4)} (?:avisos?|recados?|notas?|mensajes?|quejas?|reclamacion(?:es)?|sugerencias?)\\b`,
  `\\b(?:avisa|avisar|avisad|avise|avisele|avisale|avisarle|dile|digale|decirle|decidle|diselo|digaselo|decirselo|decidselo|pregunta|preguntar|preguntad|preguntale|preguntele|preguntarle|preguntaselo|cuenta|cuentale|contarle|contarselo|cuentaselo|pasale|pasaselo|pasarselo|comenta|comentale|comentarle|comentaselo|consulta|consultar|consultale|consultalo|consultarlo|informa|informar|trasladale|trasladaselo)${HASTA(4)} (?:al?|con el|con la)(?: (?:el|la|los|mi|vuestro|su))? (?:duen[oa]s?|jef[ea]s?|encargad[oa]s?|responsable|mecanic[oa]s?|gerente|taller|equipo|alguien|negocio)\\b`,
  '\\b(?:avisale|avisele|avisales|avisadle|avisalos|diselo|digaselo|decidselo|decirselo|preguntaselo|pasaselo|cuentaselo|comentaselo|trasladaselo|dile que|digale que|decidle que|que (?:lo )?avises|que le avises|que se lo digas|que se lo diga)\\b',
  `\\bno (?:quiero|me gusta|me apetece|pienso)(?: (?:hablar|seguir|tratar|chatear|hablando))*(?: con)?(?: (?:un|una|el|la|este|esta|ningun|ninguna))? (?:robots?|bots?|maquinas?|asistentes?|chatbots?|ia|contestador)\\b`,
];
const PIDE = new RegExp(LO_PIDE.join('|'), 'gu');
/** «No hace falta que me llamen», «no avises a nadie». */
const NO_LO_PIDE =
  /\b(?:no|nadie|tampoco)\b(?: \p{L}+){0,3} (?:que (?:me|nos) (?:llam|avis|escrib|contact|contest)|me (?:llam|contact)|(?:avis|dig|pregunt)(?:es|eis|en|as)|hablar con (?:nadie|ningun))\p{L}*/gu;
/** «Llámame Ana» es cómo se llama. */
const ES_SU_NOMBRE = /\b[Ll]l[aá]m(?:a|e|ad|en)me\s+\p{Lu}\p{Ll}/u;

const sinNegar = (texto: string) => texto.replace(NO_LO_PIDE, ' ');
export const pideAviso = (limpio: string) =>
  sinNegar(normalizar(limpio)).search(PIDE) >= 0 && !ES_SU_NOMBRE.test(limpio);

/** Se queja de que no se le entiende. */
const ATASCO =
  /\bno (?:me |lo |nos )?(?:estas |estais )?(?:enti?end\p{L}+|enter\p{L}+)|\bno (?:es|era) (?:eso )?lo que (?:te |os )?(?:he |quiero|quer|pregunt|pid|dig|dij)|\b(?:ya|que) (?:te|os|se) lo he dicho|\bte lo he dicho ya\b|\bcuantas veces\b|\b(?:otra vez|siempre) (?:con )?lo mismo\b|\b(?:que )?(?:no me|sin) (?:hac\p{L}+ caso|escuch\p{L}+|(?:estas )?ayud\p{L}+|contest\p{L}+ a lo|resuelv\p{L}+|solucion\p{L}+)|\bno (?:sirves|servis|vales|valeis)(?: para nada)?\b|\bno te enteras\b|\besto no (?:funciona|sirve|hay quien|tira)\b|\b(?:estoy|me tienes) dando vueltas\b/u;
const ENFADO =
  /\b(?:mierda|asco|vergonzos[oa]|sinverguenzas?|estafa\p{L}*|timo|timad\p{L}*|ladron\p{L}*|inutil(?:es)?|idiotas?|imbecil(?:es)?|estupid\p{L}*|gilipoll\p{L}*|cabron\p{L}*|cabread\p{L}*|joder|cojones|put[oa]s?|hart[oa]s?|enfadad\p{L}*|indignad\p{L}*|indignante|mosquead\p{L}*|lamentable|penos[oa]s?|inaceptable|intolerable|impresentables?|denunci\p{L}*|chapuz\p{L}*|desastre|tomadura de pelo|tomando el pelo|fatal servicio|servicio (?:pesimo|fatal|horrible|malisimo))\b|\b(?:que|una|de) verguenza\b|\b(?:nadie|no) (?:me |nos )?(?:coge\p{L}*|contesta\p{L}*|responde\p{L}*) (?:el telefono|al telefono|las llamadas|nadie)\b|\b(?:es|sois|estais) (?:un[oa]?s? )?(?:pesim|horribl|malisim)\p{L}*|\bestoy (?:muy |bastante |super )?(?:molest|descontent|decepcionad|cansad[oa] de)\p{L}*/u;
/** Se queja de algo que ya hizo el taller: «la rueda que me arreglasteis sigue perdiendo aire». */
const HICIERON =
  '(?:arregl|repar|cambi|cobr|dej|toc|devolv|vend|atend|pon|pus|hic|mont|revis|ajust)\\p{L}*(?:asteis|isteis|aron|ieron|aste|iste)|(?:me|nos|la|lo|le) (?:habeis|has|hayais) \\p{L}+|(?:habeis|has|han) (?:arreglad|reparad|cambiad|cobrad|montad|revisad)\\p{L}*';
const VA_MAL =
  '(?:sigue|siguen|vuelt[oa]|otra vez|de nuevo|peor|mal|de mas|el doble|rot[oa]s?|rayad\\p{L}*|estropead\\p{L}*|perdid[oa]|ruidos?|chirri\\p{L}*|pierde|suelt[oa]s?|floj[oa]s?|no (?:me )?(?:va|funciona|frena|cambia|entra|gira)|igual que antes|sin arreglar)';
const RECLAMA = new RegExp(
  `\\b(?:${HICIERON})\\b.*\\b${VA_MAL}\\b|\\b${VA_MAL}\\b.*\\b(?:${HICIERON})\\b`,
  'u',
);

/** Lo que dice suena a queja, sin contar con lo que crea el modelo. */
export const seQueja = (texto: string) =>
  ENFADO.test(texto) || ATASCO.test(texto) || RECLAMA.test(texto);
const EQUIPO = new RegExp(`\\b${QUIEN}\\b`, 'u');
/** Nombra al dueño, al mecánico o a una persona cualquiera. */
export const nombraAlEquipo = (mensaje: string) => EQUIPO.test(normalizar(mensaje));

/** No quiere dar un teléfono ni un correo, o no tiene. */
const NO_DA_CONTACTO =
  /\b(?:no|ni|tampoco|nunca|paso de|sin)\b(?: \p{L}+){0,5}? (?:telefonos?|movil|numeros?|correos?|email|mail|contacto|datos|doy|dare|dar\p{L}*|deis|dejar(?:lo|os|te|le)?|dejo)\b|\banonim\p{L}*|\bprefiero (?:no\b|que no)|\bno (?:quiero|hace falta|necesito) que (?:me|nos) (?:llam|escrib|contest|contact)\p{L}*/u;
/** «No me cogéis el teléfono», «no me dais una solución»: el que no da es el taller. */
const NO_LE_DAN =
  /\b(?:no|ni|nunca|nadie|tampoco) (?:(?:me|nos|se|lo|la|le) )*(?:cog(?:e|en|eis)|contest(?:a|an|ais)|respond(?:e|en|eis)|descolgais|descuelgan?|habeis|han?|dais|dan?|vais|van?|haceis|hacen|devolv\p{L}+|devuelv\p{L}+|atendeis|atienden?|ayud(?:a|an|ais)|solucion(?:a|an|ais)|teneis|tienen?)(?!\p{L})/u;
const noDaContacto = (texto: string) => NO_DA_CONTACTO.test(texto) && !NO_LE_DAN.test(texto);
/** Lo deja, sin decir nada más. En cualquier otra frase puede ser parte de lo que cuenta. */
const LO_DEJA = (() => {
  const nada =
    '(?:no|nada|dejal[oa]|dejadlo|dejelo|deja|olvidal[oa]|paso|(?:me )?da igual|es igual|mejor no|ya no|no importa|no hace falta|no quiero(?: nada)?|no me interesa|ya (?:os |le |les )?(?:llamo|llamare)(?: yo)?(?: (?:luego|manana|mas tarde))?|lo dejo|cancelal[oa]|no (?:le )?avises(?: a nadie)?|no digas nada)';
  const delante = '(?:(?:pues|bueno|vale|ok|no|mira|uf|bah|buf|ah|que|entonces|al final)[ ,.!]+)*';
  const detras =
    '(?:gracias|muchas gracias|por favor|anda|ya|igual|en paz|asi|entonces|mejor|hombre|tranquil[oa])';
  return new RegExp(`^${delante}${nada}(?:[ ,.!]+(?:${nada}|${detras}))*[ .!]*$`, 'u');
})();
/** Se despide. Vale con erratas: el modelo no siempre lo marca. */
const SE_DESPIDE =
  /^(?:(?:ok|vale|bueno|pues|nada|no|muchas|mil)[ ,.!]+)*(?:gra[csz]+ias?|adios|chao|hasta (?:luego|otra|pronto|manana))\b(?:[ ,.!]+(?:gracias|adios|hasta luego|a ti|por todo|igualmente))*[ .!]*$/;
const YA_LO_TIENE =
  /\b(?:el|al|a) (?:mismo|de siempre|mio|de (?:la|mi) (?:cita|reserva)|que (?:ya )?(?:tienes|teneis|tienen|os di|te di|di|he dado|deje))\b|\b(?:ya (?:lo|la|os lo|te lo) (?:tienes|teneis|tienen|di|he dado|deje)|ese mismo|ahi mismo)\b/;
const PARA_QUE =
  /\b(?:para|por) que\b.{0,30}\b(?:quier|necesit|sirve|pid|hace falta|vas a|vais a)\p{L}*|\bquien .{0,20}\b(?:ver|ve|vera|leer|lee|leera|tendra|tiene)\b|\bes (?:seguro|privado|confidencial)\b|\bque (?:vas|vais|haceis|haces) .{0,15}\bcon (?:mi|el|mis)\b/u;
const PREGUNTA_CUANDO =
  /\b(?:cuando|cuanto|que dia|a que hora|hoy|manana|tard\p{L}+|pronto|ya)\b.*\b(?:llam|contest|respond|escrib|dec|dig|dir|atend|leer?)\p{L}*|\b(?:llam|contest|respond|escrib|atend|leer?)\p{L}*\b.*\b(?:cuando|cuanto|hoy|manana|tard\p{L}+|pronto)\b/u;
const PREGUNTA_SI_YA =
  /\b(?:has|habeis|esta|se|le|ha|lo)\b.*\b(?:avisad|dich|guardad|llegad|enviad|mandad|pasad|apuntad|dejad|recibid)[oa]\b|\b(?:mi|el) (?:aviso|recado|mensaje)\b/u;
const YA_NO_HACE_FALTA =
  /\b(?:cancel|borr|quit|anul|olvid|retir|elimin)\p{L}*(?: \p{L}+){0,2} (?:aviso|recado|mensaje)\b|\bya no (?:hace falta|necesito|quiero) (?:que|el aviso|nada)\b|\bya no hace falta\b/u;
const ANADE =
  /^(?:(?:y|ah|oye|vale|ok|perdona|una cosa(?: mas)?|por cierto)[ ,.:]+)*(?:tambien|dile|digale|anade\p{L}*|agrega\p{L}*|pon(?:le|gale)? que|apunta que|se me (?:ha )?olvid\p{L}*|que (?:sepa|conste))\b/u;
/** Avisa de que se retrasa, y no pide otra hora. */
const LLEGA_TARDE =
  /\b(?:lleg(?:o|are|amos|aremos|ar|ando)|voy|vamos|ire|iremos)\b(?:(?! (?:la|esta|mas|el|de|por) ).){0,30}? (?:tarde|con retraso)\b|\bme (?:voy a retrasar|retrasare|retraso)\b/;
/** Pregunta cómo va un trabajo que ya está en el taller, que solo lo sabe quien lo hace. */
const COMO_VA =
  /\b(?:esta|estan|teneis|habeis|han|ya)\b(?: \p{L}+){0,4} (?:list|terminad|arreglad|reparad|acabad|preparad)[oa]s?\b|\b(?:recoger|ir a por|pasar a por|pasar por) (?:ya )?mi\b/u;
const ES_DE_OTRO = /\bsu (?:telefono|movil|numero|correo|email)\b/;

/**
 * Dice que el motivo que se le ha enseñado no es el suyo. Con esto se tira lo que ha contado, así que
 * solo vale si la frase entera lo dice o si a continuación cuenta cuál es: «no es eso, es por una
 * factura». «Eso no te lo doy» o «esto no funciona» hablan de otra cosa.
 */
const [NO_ES_ESO, ES_POR_OTRA_COSA] = (() => {
  const delante =
    '^(?:(?:no|nada|pues|uy|ah|perdona|perdon|espera|mira|bueno|vale|oye|en realidad)[ ,.]+)*';
  const sobre = '(?:(?:por|de|para|sobre) )?';
  const verbo = '(?:decirle|preguntarle|pedirle)';
  const otra = `(?:(?:es|era|va) ${sobre}otra cosa|(?:por|para) otra cosa|(?:quiero|queria) (?:${verbo} )?otra cosa)`;
  const eso = `(?:no (?:es|era|va) ${sobre}(?:eso|esto|ese motivo)|eso no (?:es|era)|no (?:quiero|queria) ${verbo} eso|no le digas eso)`;
  const cuenta =
    '(?:(?:sino|es|era|va) (?:por|para|sobre|de) |(?:lo que )?(?:quiero|queria|quisiera|necesito|me gustaria) )';
  return [
    new RegExp(
      `${delante}(?:${eso}|${otra})(?:[ ,.]+(?:${eso}|${otra}|gracias|perdona|perdon))*[ ,.!]*$`,
    ),
    new RegExp(`${delante}(?:${eso}[ ,.;:]+(?=${cuenta})|${otra} ?[,.;:] ?)`),
  ] as const;
})();
/** Dice cuándo o para qué quiere que le llamen, y no solo «cuando podáis». */
const CUANDO_LLAMAR =
  /\b(?:(?:cuando|si) (?!pod|pued|quer|quier|teng)|antes|despues|para|porque|hoy|manana|tardes?|mediodia|lunes|martes|miercoles|jueves|viernes|sabado|a las?|a partir)\b/;

/** Lo que no cuenta nada: con solo estas palabras no se sabe qué necesita. */
const VACIAS = new Set(
  'gustaria encantaria preferiria dejarle dejarlo decirle mandar mandarle poner enviar atienda atender contacte contacten contactar hablando chatear prefiero ahi alli atencion supuesto respuesta conteste contesten quiero quisiera querria queria necesito puedo puede pueden podria podeis puedes podriais favor porfa porfavor hola buenas buenos dias tardes noches gracias que con por para una uno unos los las del mas muy pero como esto eso ese esa este esta aqui ahora mismo ya luego urgente urgentemente rapido pronto telefono movil numero correo email mail contacto whatsapp soy llamo nombre persona personas humano humana alguien dueno duena jefe jefa encargado encargada real verdad vale bueno pues oye mira venga claro tio joder asunto tema cosa algo favorcito otra vez hablar llamar llame llamen llamad llamada dejar deja dejad dile diga aviso recado mensaje quien cuando donde mis sus tus les nos vosotros ustedes usted robot bot maquina hoy manana noche prisa hay si no me mi tu su se le lo la el de en al y o es un a te ser sea era han has hay'.split(
    ' ',
  ),
);

export type Contacto = {
  /** Lo da sin que nada en el mensaje lo ponga en duda: es el único que se guarda sin preguntar. */
  contacto?: string;
  /** Lo nombra junto a un «no» que puede ser de otra cosa: hace falta que diga que sí. */
  dudoso?: string;
  /** Dice que ahí no. */
  rechazados: string[];
  mal?: string;
};

const CORREO = /[\p{L}\d._%+-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)+/giu;
/** «Ana arroba correo punto com», como se dicta. */
const sinDictar = (mensaje: string) =>
  /\barroba\b|\(at\)|\[at\]/i.test(mensaje)
    ? mensaje
        .replace(/\s*(?:\barroba\b|\(at\)|\[at\])\s*/gi, '@')
        .replace(/(?<=@\S*)(?:\s+punto\s+)(\p{L}+)(?:\s+punto\s+(\p{L}+))?/giu, (_, a, b) =>
          b ? `.${a}.${b}` : `.${a}`,
        )
        .replace(/(\S+)\s+punto\s+(\S+@)/giu, '$1.$2')
    : mensaje;

type Propios = { telefono: string; correo: string };

const NIEGA =
  '(?:no|ni|nunca|jamas|tampoco|nada|menos|excepto|salvo|en vez de|en lugar de|dej\\p{L}* de|olvid\\p{L}*|borr\\p{L}*|quit\\p{L}*|evit\\p{L}*|tach\\p{L}*|descart\\p{L}*|antigu[oa]|viej[oa]|equivocad[oa]|erroneo|incorrecto|imposible|mal|de baja|de otr[oa]|perdi(?:do)?|robad[oa]|robaron|cambi(?:e|ado)|prohib\\p{L}*|era|paso de)(?!\\p{L})';
const CONTACTAR =
  '(?:llam|telefon|escrib|contact|avis|mand|envi|contest|respond|apunt|pon|guard|anot|us|utiliz|mir|cog|atiend|dig|hag|hac|vuelv|volv)\\p{L}*';
/** Con estas palabras y un «no» solo se habla del contacto: «al … ya no me llaméis, por favor». */
const DEL_CONTACTO = `(?:${CONTACTAR}|al?|el|la|los|las|en|de|del|con|por|que|me|nos|se|os|te|lo|le|mi|su|es|es[eao]|est[eao]|ahi|ahora|ya|mas|nunca|no|y|pero|pues|tampoco|favor|yo|sea|numero|tlf|movil|fijo|correo|email|mail|whatsapp|sms|trabajo|casa|mi[oa]|quiero|prefiero|falta|vale|valen|sirve|funciona|existe|activo|operativo|tengo|podeis|persona|gracias)(?!\\p{L})`;
const HAY_NO = new RegExp(`(?<!\\p{L})${NIEGA}`, 'u');
const NO_DELANTE = new RegExp(`(?<!\\p{L})${NIEGA}(?: ${DEL_CONTACTO})* ?$`, 'u');
const NO_DETRAS = new RegExp(`^ ?(?:${DEL_CONTACTO} )*${NIEGA}(?: ${DEL_CONTACTO})* ?$`, 'u');
const NO_CONTACTAR = new RegExp(`(?<!\\p{L})${NIEGA}.* ${CONTACTAR}`, 'u');
/** El contacto, sin nada que diga qué hacer con él: «y al …». */
const A_SECAS = /^ ?(?:(?:y|e|o|u|ni|al?|el|en|la|por|de) ?)*$/;
/** Donde acaba lo que se dice de un contacto y puede empezar lo de otro. */
const FRASES = /[,;:!?¿¡\n]+|\.(?=\s|$)|\s(?=(?:y|e|o|u|ni|pero|sino|mejor|aunque|porque|solo)\s)/i;

/**
 * Reparte los contactos de un mensaje según lo que se dice de cada uno. Un «no» cerca basta para no
 * darlo por bueno: equivocarse aquí solo cuesta una pregunta.
 */
function repartirContactos(texto: string, hoy: string) {
  type Uno = { valor: string; frase: string; a: number; secas: boolean; no: 'si' | 'quiza' | '' };
  const frases = texto.split(FRASES).filter((una) => una.trim());
  const todos: Uno[] = [];
  for (const [a, frase] of frases.entries()) {
    const correos = (frase.match(CORREO) ?? []).map((uno) => uno.replace(/\.$/, ''));
    const { telefono, telefonoNo } = leer(frase.replace(CORREO, ' '), { hoy });
    const suyos = [telefono ?? telefonoNo, ...correos].filter((uno) => uno !== undefined);
    const [antes = '', ...resto] = normalizar(
      frase.replace(CORREO, ' # ').replace(/\+?\(?\d[\d\s().-]{4,}\d/g, ' # '),
    ).split('#');
    const detras = resto.join(' ');
    const claro = NO_DELANTE.test(antes) || NO_DETRAS.test(detras) || Boolean(telefonoNo);
    const no = claro ? 'si' : HAY_NO.test(`${antes} ${detras}`) ? 'quiza' : '';
    const secas = A_SECAS.test(`${antes} ${detras}`.replace(/ +/g, ' '));
    for (const valor of suyos) todos.push({ valor, frase, a, secas, no });
  }
  const pregunta = /[?¿]/.test(texto);
  todos.forEach((uno, i) => {
    const previo = todos[i - 1];
    // «Al … y al …»: el «no» del primero vale para el segundo.
    if (uno.secas && previo?.no && previo.a !== uno.a) {
      uno.no = /^\s*(?:y|e|o|u|ni)\s/i.test(uno.frase) ? previo.no : uno.no || 'quiza';
    }
    const alLado = frases.slice((previo?.a ?? -1) + 1, uno.a).map(normalizar);
    if (uno.secas && alLado.some((una) => NO_CONTACTAR.test(una) && !NO_LE_DAN.test(una))) {
      uno.no ||= 'quiza';
    }
    const siguiente = todos.slice(i + 1).find((otro) => otro.a > uno.a);
    if (uno.secas && siguiente?.no) uno.no ||= 'quiza';
    // «…, ese ya no lo uso».
    for (const una of frases.slice(uno.a + 1, siguiente?.a).map(normalizar)) {
      if (NO_DETRAS.test(una)) uno.no = 'si';
      else if (HAY_NO.test(una)) uno.no ||= 'quiza';
    }
    if (pregunta && uno.no) uno.no = 'quiza';
  });
  const los = (no: Uno['no']) => [
    ...new Set(todos.filter((uno) => uno.no === no).map(({ valor }) => valor)),
  ];
  const rechazados = los('si');
  const sinRechazar = (lista: string[]) => lista.filter((uno) => !rechazados.includes(uno));
  const dudosos = sinRechazar(los('quiza'));
  const buenos = sinRechazar(los('')).filter((uno) => !dudosos.includes(uno));
  return { buenos, dudosos, rechazados };
}

/** El teléfono y el correo donde contestarle. El del propio negocio no es de quien escribe. */
export function leerContacto(mensaje: string, hoy: string, propios: Propios): Contacto {
  const cifras = (texto: string) => texto.replace(/\D/g, '');
  const conSeparaciones = [...cifras(propios.telefono)].join('[ .-]?');
  const texto = sinDictar(mensaje).replace(new RegExp(conSeparaciones, 'g'), ' ');
  const { telefonoDudoso, telefonoMal } = leer(texto.replace(CORREO, ' '), { hoy });
  const { buenos, dudosos, rechazados } = repartirContactos(texto, hoy);
  /** El teléfono delante. Con dos teléfonos no se sabe cuál. */
  const juntar = (lista: string[]) => {
    const suyos = lista.filter((uno) => uno.toLowerCase() !== propios.correo.toLowerCase());
    const telefonos = suyos.filter((uno) => !uno.includes('@'));
    if (telefonos.length > 1) return undefined;
    const correos = suyos.filter((uno) => uno.includes('@'));
    return [...telefonos, ...correos].join(', ').slice(0, 200) || undefined;
  };
  const contacto = juntar(buenos);
  if (contacto) return { contacto, rechazados };
  const dudoso = juntar(dudosos);
  if (dudoso) return { dudoso, rechazados };
  if (rechazados.length && !buenos.length) return { rechazados };
  if (telefonoDudoso) return { rechazados, mal: 'Me das más de un teléfono y no sé cuál apuntar.' };
  if (/\S@|@\S/.test(texto.replace(CORREO, ' '))) {
    return {
      rechazados,
      mal: 'Ese correo no parece completo: necesito algo como nombre@correo.com.',
    };
  }
  const soloCifras = /^\D{0,25}\d(?:[\d .-]*\d){2,}\D{0,3}$/.test(texto);
  if (telefonoMal || soloCifras) {
    return {
      rechazados,
      mal: 'Ese teléfono no parece completo: necesito las nueve cifras, o el prefijo si es de fuera.',
    };
  }
  return { rechazados };
}

/** Las palabras con las que cuenta para qué es, además de pedir el aviso o dar su contacto. */
function loQueCuenta(limpio: string, nombre = ''): string[] {
  const suyas = new Set(palabrasDe(nombre));
  const texto = normalizar(sinDictar(limpio).replace(CORREO, ' ')).replace(PIDE, ' ');
  return palabrasDe(texto).filter(
    (una) => una.length > 2 && !/\d/.test(una) && !VACIAS.has(una) && !suyas.has(una),
  );
}
export function cuentaAlgo(limpio: string, nombre = ''): boolean {
  const quedan = loQueCuenta(limpio, nombre);
  return quedan.length > 1 || (quedan[0]?.length ?? 0) > 7;
}

/** Un aviso que se está preparando, o que solo se ha ofrecido. */
type EnCurso = {
  /** Con sus palabras, lo que hay que decirle al dueño. */
  motivos: string[];
  /** Lo ha pedido o aceptado: lo siguiente que diga es para el aviso. */
  pedido: boolean;
  espera: 'motivo' | 'contacto';
  contacto?: string;
  nombre?: string;
  /** El contacto que ya se conocía y por el que se le ha preguntado. */
  propuesto?: string;
  /** Ya se le ha dicho que vale el correo si no tiene teléfono, o al revés. */
  otraVia?: boolean;
  /** El último turno en que se habló de él. */
  vez: number;
  veces: number;
};

export type EstadoAviso = {
  curso?: EnCurso;
  /** El que ya está en la agenda. */
  hecho?: { contacto: string; nombre?: string; motivos: string[]; vez: number };
  /** Ha dicho que no: no se le vuelve a ofrecer. */
  rechazado?: boolean;
  /** Los teléfonos y correos a los que no quiere que le contesten. */
  vetados: string[];
  frases: Frase[];
  /** La respuesta anterior, sin los ofrecimientos que se le añadieron. */
  ultima?: string;
};
export const sinAvisos = (): EstadoAviso => ({ frases: [], vetados: [] });

/** Lo que hace falta saber de un mensaje y de cómo va la conversación. */
export type TurnoAviso = {
  conversacion: string;
  estado: EstadoAviso;
  vez: number;
  /** Lo escribió viendo la última respuesta. */
  alDia: boolean;
  mensaje: string;
  /** Pide que le llamen mientras da los datos de la cita. Se le ofrece, y no se guarda nada. */
  llamada?: string;
  /** Ha pulsado un botón nuestro: repetirlo no es que no se le entienda. */
  boton: boolean;
  /** El mensaje sin códigos de cita. */
  limpio: string;
  claves: Set<string>;
  /** Cómo dice que se llama en este mensaje. */
  nombre?: string;
  /** Pide una cita, moverla, cancelarla o un dato que está en la ficha. */
  pideOtraCosa: boolean;
  /** Trae el código de una cita. */
  traeCodigo: boolean;
  /** Trae un día, una hora, un servicio o un código. */
  traeDatos: boolean;
  /** No hay ninguna otra pregunta esperando respuesta. */
  libre: boolean;
  /** El teléfono y el nombre de su cita. */
  conocido?: { telefono?: string; nombre?: string };
  /** Lo que ha dicho de una cita que no se ha podido abrir. */
  dichos: string[];
  /** Vuelve a lo que estuviera a medias. */
  retomar: () => string;
};

/** Respuestas que contestan algo de la ficha: repetirlas no es estar atascado. */
const INFORMA =
  /^(?:horario|direccion|servicios?|servicio_.+|saludo|despedida|quienes_somos|privado|ajeno)$/;
const FRASES_GUARDADAS = 8;
const LARGO_DE_UNA_FRASE = 600;
/** Lo que se le repite al cliente de su propio motivo. */
const LARGO_DE_UNA_CITA = 160;
/** Turnos durante los que lo que no se supo contestar sigue siendo el motivo. */
const RECUERDA = 6;

export type Avisos = ReturnType<typeof crearAvisos>;

export function crearAvisos({
  ficha,
  agenda,
  hoy,
  /** Las respuestas en las que se reconoce que no se puede ayudar. */
  noPuedo,
}: {
  ficha: Ficha;
  agenda: Agenda;
  hoy: () => string;
  noPuedo: string[];
}) {
  const usted = ficha.tono.tratamiento === 'usted';
  const segun = (deTu: string, deUsted: string) => (usted ? deUsted : deTu);
  const { telefono, correo } = ficha.contacto;
  const llama = `${segun('llama', 'llame')} al ${telefono} o ${segun('escribe', 'escriba')} a ${correo}`;
  const conElEquipo = `Para hablar con el equipo, ${llama}.`;
  const siCorrePrisa = `No sé cuándo ${segun('te', 'le')} contestará. Si corre prisa, ${llama}.`;
  const donde = `¿En qué teléfono o correo puede ${segun('contestarte', 'contestarle')}?`;
  const conPalabras = `${segun('dime', 'dígame')} «avisa al dueño»`;

  const guardarFrase = ({ frases }: EstadoAviso, quien: Frase['quien'], texto: string) => {
    const sinCodigo = texto.replace(/\b[2-9A-Z]{5}-[2-9A-Z]{5}\b/g, '(código)');
    frases.push({ quien, texto: sinCodigo.slice(0, LARGO_DE_UNA_FRASE) });
    frases.splice(0, frases.length - FRASES_GUARDADAS);
  };

  const vetado = ({ estado }: TurnoAviso, contacto = '') =>
    contacto.split(', ').some((uno) => estado.vetados.includes(uno));
  /** El contacto que trae el mensaje. Recuerda los que rechaza, hasta que vuelva a dar uno. */
  function contactoDe(turno: TurnoAviso) {
    const { estado, mensaje } = turno;
    const leido = leerContacto(mensaje, hoy(), ficha.contacto);
    const dados = `${leido.contacto ?? ''}, ${leido.dudoso ?? ''}`.split(', ');
    estado.vetados = [...new Set([...estado.vetados, ...leido.rechazados])].filter(
      (uno) => !dados.includes(uno),
    );
    const { rechazados, dudoso } = leido;
    return {
      ...leido,
      /** No da ninguno que valga, pero habla de alguno. */
      sinDar: !leido.contacto && Boolean(dudoso || rechazados.length),
      deAcuerdo: rechazados.length && !dudoso ? 'De acuerdo, ahí no.' : '',
    };
  }

  /** Pide el contacto; si ya se sabe uno, pregunta por él. */
  function pedirContacto(turno: TurnoAviso, curso: EnCurso, inicio = ''): string {
    curso.espera = 'contacto';
    curso.veces++;
    const sabido = curso.propuesto ?? (curso.veces > 1 ? undefined : turno.conocido?.telefono);
    const suyo = vetado(turno, sabido) ? undefined : sabido;
    curso.propuesto = suyo;
    const antes = inicio ? `${inicio} ` : '';
    if (suyo) {
      return `${antes}¿Puede ${segun('contestarte', 'contestarle')} en el ${suyo}? ${segun('Contesta', 'Conteste')} «sí», o ${segun('dime', 'dígame')} otro teléfono o correo. Todavía no he guardado ningún aviso.`;
    }
    if (curso.veces > 2) {
      return `${antes}Sin un teléfono o un correo no puedo guardar el aviso, porque el dueño no sabría dónde ${segun('contestarte', 'contestarle')}. ${segun('Escríbeme', 'Escríbame')} uno, o ${segun('dime', 'dígame')} «no» y lo dejamos. ${conElEquipo}`;
    }
    return `${antes}${donde} Todavía no he guardado ningún aviso.`;
  }
  /** Se le enseña siempre: puede venir de unos mensajes atrás, y el dueño leerá justo eso. */
  const citar = ({ estado }: TurnoAviso, motivos: string[]) => {
    // Con «¿La reservo?» se reconoce el resumen de una cita: eso no puede salir de lo que escribe.
    const todo = motivos
      .join(' / ')
      .replace(/\s+/g, ' ')
      .replace(/¿(?=La (?:reservo|muevo|cancelo)\?)/g, '')
      // El contacto que ha rechazado no se le repite: parecería que es el que se va a usar.
      .replace(/\S+@\S*[^\s.,;:!?]|\+?\d[\d\s().-]{4,}\d/g, (uno) =>
        estado.vetados.includes(uno.includes('@') ? uno : uno.replace(/[\s().-]/g, ''))
          ? '(contacto)'
          : uno,
      );
    return todo.length > LARGO_DE_UNA_CITA
      ? `«${todo.slice(0, LARGO_DE_UNA_CITA).trimEnd()}…»`
      : `«${todo}»`;
  };
  const conLoContado = (turno: TurnoAviso, { motivos }: EnCurso) =>
    `Puedo dejarle un aviso al dueño con lo que me ${segun('has', 'ha')} contado: ${citar(turno, motivos)}. Si es por otra cosa, ${segun('dímela', 'dígamela')}.`;

  function abrir(turno: TurnoAviso, datos: Partial<EnCurso>): EnCurso {
    const { estado, vez } = turno;
    const curso: EnCurso = {
      motivos: [],
      pedido: true,
      espera: 'contacto',
      nombre: turno.nombre,
      veces: 0,
      ...datos,
      vez,
    };
    estado.curso = curso;
    return curso;
  }
  /** Lo que no se supo contestar hace poco: es lo que hay que preguntarle al dueño. */
  const pendientes = ({ estado, vez }: TurnoAviso) =>
    estado.curso && vez - estado.curso.vez <= RECUERDA ? estado.curso.motivos : [];

  /** Único sitio del que sale un «guardado», y solo después de que la agenda lo haya guardado. */
  function guardar(turno: TurnoAviso, curso: EnCurso, alAnadir?: string): string {
    const { estado, conversacion, conocido, retomar, vez } = turno;
    const { contacto = '' } = curso;
    if (!contacto || vetado(turno, contacto)) {
      curso.contacto = undefined;
      return pedirContacto(turno, curso, 'De acuerdo, ahí no.');
    }
    const nombre = curso.nombre ?? conocido?.nombre;
    const habia = estado.hecho;
    try {
      agenda.dejarAviso({
        nombre,
        contacto,
        motivo: curso.motivos.join('\n').slice(0, 2000),
        frases: estado.frases,
        conversacion,
      });
    } catch (error) {
      console.error(error);
      return `No he podido ${habia ? 'cambiar' : 'guardar'} el aviso, así que al dueño no le ha llegado nada${habia ? ' de esto' : ''}. ${conElEquipo}${retomar()}`;
    }
    const motivos = [...(habia?.motivos ?? []), ...curso.motivos];
    estado.hecho = { contacto, nombre, motivos, vez };
    estado.curso = undefined;
    estado.rechazado = false;
    const que = habia
      ? `Aviso actualizado. ${alAnadir ?? `He añadido lo que me ${segun('dices', 'dice')} al que ya estaba guardado, sin crear otro.`}`
      : `Aviso guardado. El dueño verá lo que me ${segun('has', 'ha')} contado, ${citar(turno, motivos)}, y lo último que hemos hablado, para que no ${segun('tengas', 'tenga')} que repetirlo.`;
    return `${que}\n\nContacto: ${contacto}\n\n${siCorrePrisa}${retomar()}`;
  }

  function cerrar(turno: TurnoAviso, porElContacto: boolean): string {
    turno.estado.curso = undefined;
    turno.estado.rechazado = true;
    const motivo = porElContacto
      ? `De acuerdo, no ${segun('te', 'le')} pido el contacto. Sin él, el dueño no podría ${segun('contestarte', 'contestarle')}, así que no he guardado ningún aviso.`
      : 'De acuerdo, no he guardado ningún aviso.';
    return `${motivo} ${conElEquipo}${turno.retomar()}`;
  }

  /** Lo ha pedido con todas las letras. */
  function empezar(turno: TurnoAviso, seguro: boolean): string {
    const { limpio, estado, nombre } = turno;
    const { contacto, dudoso, sinDar, deAcuerdo, mal } = contactoDe(turno);
    const texto = normalizar(limpio);
    const antes = pendientes(turno);
    // «Llamadme antes de ir» ya dice qué necesita. «Llamadme», a secas, solo si se sabe de qué habla.
    const llamada =
      separarLlamada(limpio, false).pide &&
      (CUANDO_LLAMAR.test(texto) || (!estado.hecho && (antes.length > 0 || !turno.libre)));
    const propio = llamada || cuentaAlgo(limpio, nombre) ? [limpio] : [];
    const motivos = [...new Set([...(antes.length ? antes : turno.dichos), ...propio])];

    if (estado.hecho) {
      const vale = !vetado(turno, estado.hecho.contacto);
      if (vale && !motivos.length && (!contacto || contacto === estado.hecho.contacto)) {
        return yaEsta(turno);
      }
      return anadir(turno, motivos.length ? motivos : [limpio], contacto);
    }
    if (!contacto && !sinDar && noDaContacto(texto)) return cerrar(turno, true);
    const curso = abrir(turno, { motivos });
    if (contacto && seguro) curso.contacto = contacto;
    else curso.propuesto = contacto ?? dudoso;
    if (!motivos.length) {
      curso.espera = 'motivo';
      if (curso.contacto) {
        return `¿Qué ${segun('necesitas', 'necesita')}? Se lo digo al dueño con ${segun('tus', 'sus')} palabras. Todavía no he guardado ningún aviso.`;
      }
      return `${conElEquipo} También puedo dejarle un aviso al dueño para que ${segun('te', 'le')} conteste. ¿Qué ${segun('necesitas', 'necesita')}, y en qué teléfono o correo puede ${segun('contestarte', 'contestarle')}?`;
    }
    if (curso.contacto) return guardar(turno, curso);
    return pedirContacto(turno, curso, mal ?? `${deAcuerdo} ${conLoContado(turno, curso)}`.trim());
  }

  const yaEsta = ({ estado, vez, retomar }: TurnoAviso) => {
    if (estado.hecho) estado.hecho.vez = vez;
    return `El aviso ya está guardado, con este contacto: ${estado.hecho?.contacto}. No hace falta dejar otro. ${siCorrePrisa} Si ${segun('quieres', 'quiere')} añadir algo o cambiar el contacto, ${segun('dímelo', 'dígamelo')}.${retomar()}`;
  };

  /** Se suma al que ya hay: una conversación nunca deja dos. */
  function anadir(
    turno: TurnoAviso,
    motivos: string[],
    contacto?: string,
    alAnadir?: string,
  ): string {
    const { hecho } = turno.estado;
    const nada = motivos.every((uno) => hecho?.motivos.includes(uno));
    if (nada && (!contacto || contacto === hecho?.contacto)) return yaEsta(turno);
    const curso = abrir(turno, {
      motivos,
      contacto: contacto ?? hecho?.contacto,
      nombre: turno.nombre ?? hecho?.nombre,
    });
    return guardar(turno, curso, alAnadir);
  }

  /** Se le ha preguntado qué necesita o dónde contestarle. Nada, si ha pasado a otra cosa. */
  function seguir(turno: TurnoAviso, curso: EnCurso): string | undefined {
    const { mensaje, limpio, nombre, vez, pideOtraCosa, traeCodigo } = turno;
    const texto = normalizar(limpio);
    const { contacto, dudoso, sinDar, deAcuerdo, mal } = contactoDe(turno);
    const si = esSi(mensaje);
    if (vetado(turno, curso.contacto)) curso.contacto = undefined;
    if (dudoso || vetado(turno, curso.propuesto)) curso.propuesto = dudoso;
    curso.vez = vez;
    // «Resérvala» habla de la cita que tenía delante: se le vuelve a enseñar.
    if (traeCodigo || (esSi(mensaje) && /reserv/.test(texto))) {
      curso.pedido = false;
      return undefined;
    }
    curso.nombre = nombre ?? curso.nombre;
    if (contacto) curso.contacto = contacto;
    else if (si && curso.propuesto) curso.contacto = curso.propuesto;
    else if (
      !sinDar &&
      !HAY_NO.test(texto) &&
      YA_LO_TIENE.test(texto) &&
      !cuentaAlgo(limpio, nombre)
    ) {
      const suyo = curso.propuesto ?? turno.conocido?.telefono;
      if (!suyo || vetado(turno, suyo))
        return pedirContacto(turno, curso, 'En esta conversación no lo tengo.');
      curso.contacto = suyo;
    }

    if (curso.espera === 'contacto') {
      const sinContacto = texto.replace(/\S+@\S+|\+?\d[\d .-]{4,}\d/g, ' ').trim();
      const cual = sinContacto.replace(ES_POR_OTRA_COSA, '');
      const otra =
        cual !== sinContacto &&
        !noDaContacto(texto) &&
        !PARA_QUE.test(texto) &&
        loQueCuenta(cual, nombre).length > 0;
      if (otra) {
        curso.motivos = [limpio];
        curso.veces = 0;
        // Se le enseña antes de guardarlo, aunque ya haya dado el contacto.
        curso.propuesto = curso.contacto ?? curso.propuesto;
        curso.contacto = undefined;
        return pedirContacto(turno, curso, conLoContado(turno, curso));
      }
      if (NO_ES_ESO.test(sinContacto)) {
        curso.motivos = [];
        curso.veces = 0;
        curso.espera = 'motivo';
        return `De acuerdo, eso no se lo digo. ¿Qué ${segun('necesitas', 'necesita')}? Todavía no he guardado ningún aviso.`;
      }
    }
    if (curso.espera === 'motivo') {
      if (LO_DEJA.test(texto) && !contacto) return cerrar(turno, false);
      if (noDaContacto(texto) && !sinDar && !curso.contacto && !cuentaAlgo(limpio, nombre)) {
        return cerrar(turno, true);
      }
      // «Grasias» no es lo que hay que decirle al dueño.
      const seDespide = SE_DESPIDE.test(texto) || turno.claves.has('despedida');
      if (seDespide && !contacto && !curso.motivos.length && !cuentaAlgo(limpio, nombre)) {
        return cerrar(turno, false);
      }
      const dice = !si && (cuentaAlgo(limpio, nombre) || (!contacto && !sinDar && !mal));
      if (dice) curso.motivos.push(limpio);
      if (!curso.motivos.length) {
        // Solo ha dado el contacto, o ha dicho que sí: se le pregunta una vez, y no más.
        if (curso.veces++) curso.motivos.push('Pide que le conteste una persona.');
        else {
          return `¿Y qué ${segun('necesitas', 'necesita')}? Se lo digo al dueño con ${segun('tus', 'sus')} palabras. Todavía no he guardado ningún aviso.`;
        }
      }
      curso.veces = 0;
      if (curso.contacto) return guardar(turno, curso);
      if (noDaContacto(texto) && !sinDar) return cerrar(turno, true);
      return pedirContacto(
        turno,
        curso,
        mal ?? `${deAcuerdo} ${conLoContado(turno, curso)}`.trim(),
      );
    }

    if (curso.contacto) {
      if (contacto && cuentaAlgo(limpio, nombre)) curso.motivos.push(limpio);
      return guardar(turno, curso);
    }
    if (sinDar) {
      if (cuentaAlgo(limpio, nombre)) curso.motivos.push(limpio);
      return pedirContacto(turno, curso, deAcuerdo);
    }
    if (PARA_QUE.test(texto)) {
      return `Solo para que el dueño pueda ${segun('contestarte', 'contestarle')}: se guarda con el aviso y no se usa para nada más. ${pedirContacto(turno, curso)}`;
    }
    if (mal) return pedirContacto(turno, curso, mal);
    if (
      /\bno (?:tengo|uso|utilizo|me funciona)\b/.test(texto) &&
      /\b(?:telefono|movil|correo|email|mail)\b/.test(texto)
    ) {
      const vale = /telefono|movil/.test(texto) ? 'un correo' : 'un teléfono';
      if (!curso.otraVia && !/\b(?:ni|nada|ningun\p{L}*)\b/u.test(texto)) {
        curso.otraVia = true;
        return pedirContacto(turno, curso, `También vale ${vale}.`);
      }
    }
    // «No, en otro», y no «no me habéis devuelto el dinero».
    const niegaElContacto =
      /^no\b(?! quiero)/.test(texto) &&
      !NO_LE_DAN.test(texto) &&
      (/\b(?:otr[oa]|mejor|es[ea]|est[ea]|numero|telefono|movil|correo|trabajo|casa|fijo)\b/.test(
        texto,
      ) ||
        !cuentaAlgo(limpio, nombre));
    if (curso.propuesto && niegaElContacto) {
      curso.propuesto = undefined;
      return `¿Dónde, entonces? ${segun('Dime', 'Dígame')} otro teléfono o un correo, o «no» y lo dejamos. Todavía no he guardado ningún aviso.`;
    }
    if (noDaContacto(texto)) return cerrar(turno, true);
    if (LO_DEJA.test(texto)) return cerrar(turno, false);
    if (pideOtraCosa) {
      curso.pedido = false;
      return undefined;
    }
    if (!si && cuentaAlgo(limpio, nombre)) {
      curso.motivos.push(limpio);
      return pedirContacto(turno, curso, 'Se lo diré también.');
    }
    return pedirContacto(turno, curso);
  }

  /** Habla del aviso que ya se guardó. */
  function sobreElGuardado(turno: TurnoAviso): string | undefined {
    const { estado, vez, limpio, mensaje, libre, retomar, pideOtraCosa } = turno;
    const { hecho } = estado;
    if (!hecho) return undefined;
    const texto = normalizar(limpio);
    const reciente = vez - hecho.vez === 1;
    const pregunta = /[?¿]|^(?:y )?(?:cuando|cuanto|seguro)\b/.test(texto);
    const loNombra = /\b(?:avis\p{L}*|recado|duen[oa])\b/u.test(texto);
    if (YA_NO_HACE_FALTA.test(texto) && (loNombra || reciente)) {
      return anadir(
        turno,
        [limpio],
        undefined,
        `No puedo borrar un aviso que ya está guardado, así que le he añadido lo que me ${segun('dices', 'dice')}.`,
      );
    }
    if (reciente && libre && esSi(mensaje) && !/reserv/.test(texto)) {
      return `De acuerdo. El aviso está guardado. Si ${segun('necesitas', 'necesita')} algo más, ${segun('dímelo', 'dígamelo')}.`;
    }
    // «¿Cuánto vais a tardar en llamarme?» no pregunta lo que tarda ningún servicio.
    const leLlaman =
      /\b(?:me|nos) (?:\p{L}+ ){0,2}(?:llam|contest|respond|escrib|dig|dir)|\b(?:llam|contest|respond|escrib|dec)\p{L}*(?:me|nos)\b/u.test(
        texto,
      );
    if (pregunta && leLlaman && PREGUNTA_CUANDO.test(texto)) {
      hecho.vez = vez;
      return `${siCorrePrisa} El aviso está guardado, con este contacto: ${hecho.contacto}.${retomar()}`;
    }
    if (pregunta && !pideOtraCosa && (loNombra || reciente || /\bme\b/.test(texto))) {
      if (PREGUNTA_CUANDO.test(texto)) {
        hecho.vez = vez;
        return `${siCorrePrisa} El aviso está guardado, con este contacto: ${hecho.contacto}.${retomar()}`;
      }
      if (PREGUNTA_SI_YA.test(texto) || /\bseguro\b/.test(texto)) return yaEsta(turno);
    }
    const { contacto, rechazados } = contactoDe(turno);
    // El que ya tiene el aviso no se puede quitar, pero sí cambiar por otro.
    if (libre && !contacto && rechazados.length && vetado(turno, hecho.contacto)) {
      return anadir(turno, [limpio]);
    }
    if (contacto && contacto !== hecho.contacto && !pregunta && !pideOtraCosa) {
      const loCambia = /\b(?:llam|contest|contact|escrib)\p{L}*\b/u.test(texto);
      if (libre && !ES_DE_OTRO.test(texto) && (reciente || loNombra || loCambia)) {
        return anadir(turno, [limpio], contacto);
      }
    }
    if (libre && !pideOtraCosa && (reciente || loNombra) && ANADE.test(texto)) {
      return anadir(turno, [limpio]);
    }
    return undefined;
  }

  /** Lo que diga del aviso, o lo que haya que ofrecerle. Nada, si el mensaje va de otra cosa. */
  function atender(turno: TurnoAviso): string | undefined {
    const { estado, limpio, mensaje, claves, vez, alDia, libre, retomar } = turno;
    const { pideOtraCosa, traeDatos } = turno;
    const texto = normalizar(limpio);
    const { curso } = estado;
    if (curso?.pedido) return seguir(turno, curso);
    const delGuardado = sobreElGuardado(turno);
    if (delGuardado) return delGuardado;
    if (pideAviso(limpio)) return empezar(turno, true);

    // Se le acaba de ofrecer, y no hay otra pregunta a la que pueda estar contestando.
    if (curso && vez - curso.vez === 1 && libre && alDia && !pideOtraCosa) {
      const { contacto, sinDar, mal } = contactoDe(turno);
      const pregunta = /[?¿]/.test(texto);
      if (sinDar && !pregunta && !traeDatos && !estado.hecho) return seguir(turno, curso);
      if (contacto && !pregunta && !ES_DE_OTRO.test(texto) && !traeDatos) {
        return estado.hecho ? anadir(turno, curso.motivos, contacto) : seguir(turno, curso);
      }
      const acepta =
        (esSi(mensaje) && !/reserv/.test(texto)) ||
        /^(?:si|vale|ok|venga|bueno|pues si|claro)\b[ ,.]*(?:(?:quiero|dejal\p{L}*|dejaselo|hazlo|avis\p{L}*|por favor|porfa|gracias|mejor|puede ser|me gustaria|prefiero)\b.*)?$/u.test(
          texto,
        );
      if (estado.hecho && acepta) return anadir(turno, curso.motivos);
      if (acepta || (mal && !pregunta && !traeDatos)) {
        curso.pedido = true;
        curso.vez = vez;
        return pedirContacto(turno, curso, mal ?? 'De acuerdo.');
      }
      if (LO_DEJA.test(texto) || (noDaContacto(texto) && !pregunta)) {
        if (!/codigo/.test(texto)) return cerrar(turno, noDaContacto(texto));
      }
    }
    const pregunta = /[?¿]|^cuando\b/.test(texto);
    const suTrabajo =
      COMO_VA.test(texto) && !/\b(?:cita|reserva|casa|domicilio|cancelad\p{L}*)\b/u.test(texto);
    if (pregunta && suTrabajo && libre && !estado.hecho && !turno.conocido?.telefono) {
      const inicio =
        'Desde aquí no puedo ver cómo va un trabajo que ya está en marcha, pero sí preguntárselo al dueño con un aviso.';
      return pedirContacto(turno, abrir(turno, { motivos: [limpio] }), inicio);
    }
    if (LLEGA_TARDE.test(texto) && libre && !estado.hecho) {
      const inicio = `Desde aquí no puedo apuntar un retraso en la cita. Si es para hoy, lo más seguro es llamar al ${telefono}, porque no sé cuándo leerá el dueño un aviso. Si no, puedo dejárselo.`;
      return pedirContacto(turno, abrir(turno, { motivos: [limpio] }), inicio);
    }
    if (esSi(mensaje) || pideOtraCosa) return undefined;
    if (claves.has('persona') && !traeDatos) return empezar(turno, false);
    return consolar(turno, texto, retomar);
  }

  /** Está enfadado o reclama algo que ya hizo el taller. */
  function consolar(turno: TurnoAviso, texto: string, retomar: () => string): string | undefined {
    const { estado, limpio, claves, libre, traeDatos, nombre } = turno;
    const reclama = RECLAMA.test(texto);
    const molesto = ENFADO.test(texto) || ATASCO.test(texto) || claves.has('queja');
    if (!reclama && (!molesto || traeDatos)) return undefined;
    if (noDaContacto(texto) && !reclama) return undefined;
    const conElBot = !reclama && (ATASCO.test(texto) || /\beres\b/.test(texto));
    const lamento = conElBot
      ? `Siento no estar ${segun('ayudándote', 'ayudándole')}.`
      : 'Siento lo que ha pasado.';
    if (estado.hecho) return cuentaAlgo(limpio, nombre) ? anadir(turno, [limpio]) : yaEsta(turno);
    if (estado.rechazado) return `${lamento} ${conElEquipo}${retomar()}`;
    const motivos = [...pendientes(turno), limpio];
    if (!libre) {
      const curso = abrir(turno, { motivos, pedido: false });
      curso.vez = turno.vez;
      return `${lamento} Si ${segun('prefieres', 'prefiere')} que ${segun('te', 'le')} conteste una persona, ${conPalabras}.${retomar()}`;
    }
    const curso = abrir(turno, { motivos });
    const { contacto, dudoso } = contactoDe(turno);
    curso.propuesto = contacto ?? dudoso;
    return pedirContacto(
      turno,
      curso,
      `${lamento} Yo no puedo resolverlo desde aquí, pero sí dejarle un aviso al dueño con lo que me ${segun('has', 'ha')} contado, ${citar(turno, motivos)}, para que ${segun('te', 'le')} conteste una persona.`,
    );
  }

  /** Añade el ofrecimiento a una respuesta que no resuelve lo que se pedía. */
  function ofrecer(turno: TurnoAviso, respuesta: string, aMedias: boolean): string {
    const { estado, limpio, claves, vez, libre } = turno;
    const anterior = estado.ultima;
    estado.ultima = respuesta;
    if (turno.llamada) {
      abrir(turno, { motivos: [turno.llamada], pedido: false });
      return `Si además de la cita ${segun('quieres', 'quiere')} pedir que ${segun('te', 'le')} llamen, ${conPalabras}.\n\n${respuesta}`;
    }
    const { curso, hecho } = estado;
    if (curso?.pedido || curso?.vez === vez) {
      // Ha preguntado otra cosa con el aviso a medias: se contesta, y se le recuerda.
      if (!aMedias || curso.pedido) return respuesta;
      return `${respuesta}\n\nEl aviso al dueño sigue sin guardar: para dejarlo, ${conPalabras} y un teléfono o un correo.`;
    }
    if (estado.rechazado || /^Cita (?:reservada|movida|cancelada)\./m.test(respuesta)) {
      return respuesta;
    }
    const apuntarlo = () =>
      abrir(turno, {
        motivos: [...new Set([...pendientes(turno), ...turno.dichos, limpio])].slice(-3),
        pedido: false,
      });
    const cual = noPuedo.find((uno) => respuesta.includes(uno));
    if (cual) {
      const yaOfrecido = Boolean(curso) && vez - (curso?.vez ?? 0) <= RECUERDA;
      apuntarlo();
      let oferta = `También puedo dejarle un aviso al dueño: ${conPalabras}.`;
      if (hecho)
        oferta = `Si ${segun('quieres', 'quiere')} que se lo añada al aviso, ${conPalabras}.`;
      else if (libre && !yaOfrecido) {
        oferta = `Si lo ${segun('prefieres', 'prefiere')}, puedo dejarle un aviso al dueño para que ${segun('te', 'le')} conteste: ${segun('dime', 'dígame')} un teléfono o un correo.`;
      }
      return respuesta.replace(cual, () => `${cual} ${oferta}`);
    }
    // Dos veces la misma respuesta: no se están entendiendo.
    const repetida =
      respuesta === anterior && !turno.boton && ![...claves].some((clave) => INFORMA.test(clave));
    if (hecho || !(repetida || ATASCO.test(normalizar(limpio)))) return respuesta;
    apuntarlo();
    return `Parece que no nos entendemos. Si ${segun('prefieres', 'prefiere')} que ${segun('te', 'le')} conteste una persona, ${conPalabras}.\n\n${respuesta}`;
  }

  return { atender, ofrecer, guardarFrase };
}
