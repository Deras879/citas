/**
 * Decide, entre varias cosas de la misma clase que nombra un mensaje, cuáles se quieren y cuáles se
 * nombran para decir que no. Sirve igual para días, horas, teléfonos y servicios.
 * Trabaja sobre el texto en minúsculas y sin acentos.
 */
export type Mencion = {
  valor: string[];
  inicio: number;
  fin: number;
  /** Si solo dijo el nombre del día, cuál es: rechazarlo vale para todas las semanas. */
  dia?: number;
};

export type Elegidas = {
  quedan: string[];
  /** Las que rechaza de verdad. Las que solo corrige («no es el jueves, es el viernes») no están. */
  negadas: Mencion[];
  /** «Y si no, el jueves»: lo que vale si lo primero no puede ser. */
  siNo: string[];
};

/** Se admiten los tropiezos más corrientes: «juebes», «biernes», «miercole». */
export const DIA = '(lunes|martes|miercoles?|jue[vb]es|[vb]iernes|sa[vb]ado|domingo)';
const ARTICULO = '(?:el|la|las|los|un|una|unos|unas|al|este|dia|a|para|por|de)';

const DE_TRABAJAR =
  '(?:de (?:trabajar|currar|clase|la oficina)|del? (?:trabajo|curro|cole|colegio))';
export const NO_PUEDE = `(?:no|tampoco|nunca|jamas) (?:puedo|pueden?(?! ser)|podre|podria|podemos|quiero|estoy|llego|acabo|termino|salgo(?: ${DE_TRABAJAR})?|(?:me |nos )?(?:va|viene))(?: bien)?(?: (?:que sea|ir|venir|llegar|pasar(?:me)?))?`;

const ASUNTO =
  '(?:medic[oa]|dentista|clases?|examen(?:es)?|reunion(?:es)?|boda|viaje|trabajo|curro|turno|guardia|compromisos?|juicio|fisio|rehabilitacion|entreno|entrenamiento|partido|funeral|entierro|lio|cosas|planes|algo|visita|comida|cena|cumpleanos|otra cosa|que \\p{L}+)';
/** Delante de un día o de un rato, dice que está ocupado: «trabajo hasta las 6». */
export const OCUPADO = `(?:(?<!\\b(?:no|el|un|este|del|al|de|su|mi) )(?:trabajo|curro|trabajamos)|trabajando|estoy (?:de viaje|de vacaciones|fuera|ocupad[oa]|liad[oa]|trabajando|currando|en (?:el trabajo|clase)|mal[oa])|tengo (?:(?:un|una|el|la|mucho|muchas) )?${ASUNTO}|me voy(?: de viaje)?|salgo de viaje)`;
/** Lo mismo que `limite`, dicho con el trabajo: «salgo a las 6» y «entro a las 3». */
export const SALE = `(?<!\\bno )(?:salgo|acabo|termino|plego)(?: ${DE_TRABAJAR})? a`;
export const ENTRA = '(?:entro|empiezo)(?: a (?:trabajar|currar)| (?:al|en el) trabajo)? a';

/** Detrás de un día, una hora o un rato, dice que no vale. */
export const NO_VALE = new RegExp(
  `^[,:]? (?:(?:que viene|ya|pues|es que|que|yo|siempre|creo que|la verdad es que) )*(?:${[
    '(?:no|nunca|jamas) (?:puedo|podre|podria|podemos|podriamos|nos|va|viene|quiero|estoy|llego|salgo|creo|vale|sirve|cuadra|encaja|es (?:posible|buen))\\b',
    'no tengo\\b(?! (?:nada|problemas?|clases?|trabajo|planes|compromisos?|ningun))',
    'no me (?!importa|molesta|(?:va|viene|parece) mal)',
    'no pueden?\\b(?! ser\\s*\\?)',
    'no lo tengo libre\\b',
    'tampoco\\b',
    '(?:(?:me |nos )?(?:es|son|seria|esta|estan|queda|quedan|va a ser) )?(?:imposibles?|descartad[oa]s?|complicado|dificil|mal dia|mala hora)\\b',
    '(?:me |nos )?(?:va|viene|pilla|cae)n? (?:muy |bastante |siempre )?(?:mal|fatal|peor(?! que))\\b',
    '(?:trabajo|trabajamos|curro|viajo|me voy|me marcho|me opero|me operan)\\b',
    '(?:l[oa]s?) tengo\\b(?! (?:libres?|disponib))',
    // «A las 10, tengo un coche» no dice que no pueda: hace falta un compromiso.
    `tengo (?:(?:un|una|el|la|mucho|muchas) )?${ASUNTO}\\b`,
    'estoy\\b(?! (?:libre|disponible|bien|en casa|aqui|alli|por|cerca)\\b)',
    'nada(?=$|[,.;!]| de nada)',
    'ni (?:hablar|pensarlo|loc[oa]|de broma|en broma|sonarlo)\\b',
    '(?:para nada|olvidal[oa]|quital[oa]|descartal[oa]|mejor no|de ninguna manera)\\b',
    'no(?=$|[,.;!]| gracias)',
  ].join('|')})`,
  'u',
);
/** Lo único que niega detrás de un teléfono o un servicio: «el pinchazo no puedo hoy» no lo hace. */
const SOLO_NO = /^,? (?:ya )?(?:no(?=$|[,.;!]| es\b)|ni hablar\b|nada(?=$|[,.;!]))/;

/** Delante, lo mismo. Hay que usarlo con la marca `u`. */
export const SALVO = `(?:${NO_PUEDE}|${OCUPADO}|en vez del?|en lugar del?|menos|excepto|salvo|tampoco|ni|que no sean?|no (?:es|era|sera|son|eran|sean?)|no (?:(?:me|nos|lo|la|le) )*(?:pong\\p{L}+|des|deis|den|coj\\p{L}+|apunt\\p{L}+|reserv\\p{L}+|ofrezc\\p{L}+|propong\\p{L}+)|(?:me |nos )?(?:va|viene|pilla)n? (?:muy |siempre )?(?:mal|fatal)|imposible|evit\\p{L}+|quit\\p{L}+|descart\\p{L}+|olvid\\p{L}+|nada de)`;

/** «Cámbiame del jueves al viernes» deja el segundo; sin el verbo podría ser un intervalo. */
export const PASA_DE_UNO_A_OTRO = /\b(?:cambi|muev|mover|pas[ae]|pon)\p{L}*\b/u;

/** «No el jueves»: un «no» pegado. Ni «no, el jueves» ni «si no, el jueves» ni «¿por qué no…?». */
const NO_PEGADO = new RegExp(`(?<!\\b(?:si|que|porque) )\\bno(?: ${ARTICULO})*\\s*$`);
const CORRIGE = new RegExp(
  `\\b(?:en (?:vez|lugar) del?|no (?:es|era|son|eran)|no)(?: ${ARTICULO})*\\s*$`,
);
const SI_NO = /\bsi no\b|\ben su defecto\b/;

/** «…no puedo, a las 12 sí»: detrás del «no» hay otra hora, así que el «no» era de la primera. */
export function sigueConOtraHora(detras: string): boolean {
  return (
    NO_VALE.test(detras) &&
    /^[^.;]*?\b(?:no|tampoco|imposible|mal|fatal|trabajo|tengo|estoy)\b.*?\b(?:a las? \S|por la (?:manana|tarde|noche)|al? mediodia|a partir de|despues de las|antes de las)/.test(
      detras,
    )
  );
}

export function elegirEntre(
  texto: string,
  menciones: Mencion[],
  { yaElegidas = [], soloNo = false }: { yaElegidas?: string[]; soloNo?: boolean } = {},
): Elegidas {
  const enOrden = [...menciones].sort((a, b) => a.inicio - b.inicio);
  const HORA =
    '(?:a|sobre) las? \\S+(?: (?:y|menos) (?:media|cuarto))?(?: de la (?:manana|tarde|noche))?';
  const UN_DIA = `(?:(?:el|este) )?(?:${DIA}|hoy|manana|\\d{1,2})`;
  const delante = new RegExp(`\\b${SALVO}(?: ${ARTICULO})*\\s*$`, 'u');
  const delanteConDia = new RegExp(`\\b${NO_PUEDE} ${UN_DIA} (?:a|sobre) las? $`);
  const pegado = new RegExp(`^ no(?: ${ARTICULO})* $`);
  const esDia = (mencion: Mencion) => mencion.valor.some((una) => una.includes('-'));
  const eraSuya = (mencion: Mencion | undefined) =>
    Boolean(mencion?.valor.some((una) => yaElegidas.includes(una)));
  const enMedioDe = (i: number) =>
    texto.slice(enOrden[i]?.fin ?? 0, enOrden[i + 1]?.inicio ?? texto.length);

  const niega = (mencion: Mencion, i: number): boolean => {
    const { inicio, fin } = mencion;
    const antes = texto.slice(0, inicio);
    const detras = texto.slice(fin);
    if (/^,? (?:si|sin problema|perfecto|bien)\b(?! no\b)/.test(detras)) return false;
    // «El miércoles no el jueves», sin comas, puede ser una cosa o la otra: lo decide `gana`.
    const sinComas = i > 0 && pegado.test(enMedioDe(i - 1));
    const niegaDelante = delante.test(antes) || (!sinComas && NO_PEGADO.test(antes));
    if (soloNo) return niegaDelante || SOLO_NO.test(detras);
    if (!i && new RegExp(`\\bmejor que(?: ${ARTICULO})*\\s*$`).test(antes)) return true;
    // «Mañana a las 10 no puedo» habla de la hora, salvo que después proponga otro día.
    const conHora = detras.match(new RegExp(`^,? ${HORA}(?=,? |$)`))?.[0];
    if (esDia(mencion) && conHora) {
      const niegaLaHora = NO_VALE.test(detras.slice(conHora.length)) || niegaDelante;
      return niegaLaHora && enOrden.slice(i + 1).some((otra) => esDia(otra));
    }
    if (niegaDelante || (!esDia(mencion) && delanteConDia.test(antes))) return true;
    // «El jueves no puedo antes de las 6» y «el jueves trabajo hasta las 6» no descartan el jueves.
    const niegaOtraCosa =
      /^[,:]?[^,.;]*?\b(?:(?:no|tampoco|nunca) (?:[^\s,.;]+ ){1,4}?|(?:trabajo|curro|estoy|tengo|entro|salgo|acabo|termino) (?:[^\s,.;]+ ){0,4}?)(?:antes de|despues de|hasta|a partir de|desde las|entre|(?:por|de) las? (?:manana|tarde|noche)s?|de (?:las )?\d|a las?) /;
    if (NO_VALE.test(detras)) return !niegaOtraCosa.test(`${detras} `);
    const rato = detras.match(/^ (?:por|de) la (?:manana|tarde|noche)/)?.[0];
    if (!rato || !NO_VALE.test(detras.slice(rato.length))) return false;
    return !sigueConOtraHora(detras.slice(rato.length)) || enOrden.slice(i + 1).some(esDia);
  };

  const negada = enOrden.map(niega);
  /** Lo que une dos menciones de una misma lista: «ni el lunes ni el martes». */
  const entre = (i: number) => enMedioDe(i).replace(/ (?:el|las?|a las?)(?= $)/, '');
  const quiereSi = (i: number) => /^,? si\b/.test(texto.slice(enOrden[i]?.fin ?? 0));
  // «El lunes, el martes y el miércoles no puedo»: el «no» del último vale para todos.
  let enLista = false;
  for (let i = enOrden.length - 2; i >= 0; i--) {
    const une = entre(i);
    if (negada[i + 1] && !negada[i] && (/^ (?:y|ni|o) $/.test(une) || (enLista && une === ', '))) {
      // En «no puedo el lunes, el martes…» el «no» va delante y no sube hacia atrás.
      negada[i] = une === ' ni ' || !delante.test(texto.slice(0, enOrden[i + 1]?.inicio));
      enLista = Boolean(negada[i]);
    } else enLista = false;
  }
  // «Todos menos el lunes, el martes y el jueves»: y el del primero, para los de detrás.
  const deTodos = /\b(?:menos|excepto|salvo|que no sean?)\b/;
  const porDelante = enOrden.map(({ inicio }) => delante.test(texto.slice(0, inicio)));
  for (let i = 0; i < enOrden.length - 1; i++) {
    const une = entre(i);
    const coma = une === ', ' && deTodos.test(texto.slice(0, enOrden[i]?.inicio));
    if (negada[i] && !negada[i + 1] && !quiereSi(i + 1) && (/^ (?:y|ni|o) $/.test(une) || coma)) {
      negada[i + 1] = Boolean(porDelante[i]);
      porDelante[i + 1] = Boolean(porDelante[i]);
    }
  }

  const queridas = enOrden.filter((_, i) => !negada[i]);

  /** De dos seguidas, la que se queda cuando el mensaje compara o corrige. */
  const gana = (una: Mencion, otra: Mencion): 'una' | 'otra' | undefined => {
    const antes = texto.slice(0, una.inicio);
    const detras = texto.slice(otra.fin);
    const medio = texto
      .slice(una.fin, otra.inicio)
      // «El martes no trabajo» no rechaza nada.
      .replace(/ no (?:trabajo|curro|tengo (?:nada|clase|problema)|me importa|pasa nada)\b/g, '');
    // La mención de un día con número ya incluye el «al».
    const hacia = `${medio}${texto.slice(otra.inicio).match(/^al /)?.[0] ?? ''}`;
    if (SI_NO.test(medio)) return 'una';
    if (/\bpeor que\b/.test(medio)) return 'otra';
    if (/\b(?:mejor|antes|preferible) que\b(?! (?:sea|vaya|me|nos|no|te|lo)\b)/.test(medio))
      return 'una';
    if (/^,? (?:me |nos )?(?:va|viene|vendria|iria|es|seria|cuadra|encaja) mejor\b/.test(medio))
      return 'una';
    // «Cámbiala del jueves al viernes».
    const cambia =
      PASA_DE_UNO_A_OTRO.test(antes) || (/\bdel?(?: las?)? $/.test(antes) && eraSuya(una));
    if (cambia && /^(?:(?!\b[yo]\b)[^,.;])* (?:al|a|para)(?: (?:el|las?))? $/.test(hacia))
      return 'otra';
    const prefiere = /\bprefer\p{L}*\b[^.;]*$|\bprefier\p{L}*\b[^.;]*$/u.test(antes);
    if (prefiere && new RegExp(`^ (?:al?|que|antes que)(?: ${ARTICULO})* ?$`).test(hacia))
      return 'una';
    const compara = /\b(?:mejor|mas|antes)\b[^,.;]*$/.test(antes);
    if (compara && new RegExp(`^ que(?: ${ARTICULO})* ?$`).test(hacia)) return 'una';
    if (pegado.test(medio)) {
      if (eraSuya(una) && !eraSuya(otra)) return 'otra';
      if (eraSuya(otra) || /\b(?:es|perdon|quiero|prefiero)(?: \p{L}+)? $/u.test(antes))
        return 'una';
      return undefined;
    }
    // «He puesto el jueves y es el miércoles».
    if (
      new RegExp(`^,? (?:y|pero) (?:en realidad )?(?:es|era|seria|son)(?: ${ARTICULO})* $`).test(
        medio,
      )
    )
      return 'otra';
    const duda = /^,? [yo](?: |$)/.test(medio);
    if (!duda && /\b(?:dije|dicho|puse|puesto|escribi|escrito)\b[^.;]*$/.test(antes)) return 'otra';
    if (/^,? (?:(?:me |nos )?(?:va|viene|es|seria) )?mejor(?=$|[,.!])/.test(detras)) return 'otra';
    if (
      /\b(?:mejor|sino|perdon|digo|al final|no|quer?ia decir|quise decir|me referia|corrijo|rectifico)\b|^ por (?:el |las? |un |una |unos |unas )?$/.test(
        medio,
      )
    )
      return 'otra';
    return undefined;
  };

  const pierden = new Set<Mencion>();
  const comparadas = new Set<string>();
  const siNo: string[] = [];
  queridas.forEach((mencion, i) => {
    const siguiente = queridas[i + 1];
    if (!siguiente) return;
    const cual = gana(mencion, siguiente);
    if (cual === 'otra') pierden.add(mencion);
    if (cual !== 'una') return;
    pierden.add(siguiente);
    if (SI_NO.test(texto.slice(mencion.fin, siguiente.inicio))) siNo.push(...siguiente.valor);
    else for (const una of siguiente.valor) comparadas.add(una);
  });
  const definitivas = queridas.filter((mencion) => !pierden.has(mencion));
  const quedan = [...new Set(definitivas.flatMap((mencion) => mencion.valor))];
  const sinComparadas = quedan.filter((una) => !comparadas.has(una));
  return {
    quedan: sinComparadas.length ? sinComparadas : quedan,
    // «En vez del martes» o «no es el martes» lo cambian por otro, pero no dicen que no pueda.
    negadas: enOrden.filter(
      ({ inicio }, i) => negada[i] && !(definitivas.length && CORRIGE.test(texto.slice(0, inicio))),
    ),
    siNo,
  };
}
