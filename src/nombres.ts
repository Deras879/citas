import { elegirEntre, type Mencion } from './elegir.ts';
import { DIAS } from './ficha.ts';
import { MARCA, normalizar, palabrasDe } from './lectura.ts';
import { EPOCAS, MESES } from './reescribir.ts';

/** Palabras sueltas que no pueden ser un nombre, aunque el modelo lo diga. */
const NO_ES_NOMBRE = new Set(
  'si no vale ok hola gracias adios buenas buenos dias perfecto claro bueno pues cita hora dia manana tarde noche hoy lunes martes miercoles jueves viernes sabado domingo quiero nada nadie cliente yo mi el la los las un una de del para por a que se me te lo mujer marido hijo hija padre madre hermano hermana amigo amiga persona nombre telefono numero mismo misma mejor otro otra da igual cualquiera primera esa ese esta este quien cual como y es soy llamo tel tlf telf movil necesito quisiera querria queria puedo podria tengo vengo voy seria estoy vivo llevo traigo con en al pero porque cuando ademas tambien luego gracias ponme ponla pon apunta apuntame reserva reservame antes despues aqui ahora ya hago va viene ella ustedes usted genial estupendo confirmo cambia'.split(
    ' ',
  ),
);
/** De esas, las que además son apellidos: «Marta Martes», «Mar Primera», «Ángel Tarde». */
const PUEDE_SER_APELLIDO = new Set([
  ...DIAS,
  ...'dia dias manana tarde noche primera claro bueno buenos perfecto genial mejor igual nada nadie amigo amiga hermano hermana padre madre hijo hija marido mujer cliente persona'.split(
    ' ',
  ),
]);
/** Las que contestan algo y no son de ningún nombre si van solas: «Perfecto», «Buenos días». */
const RELLENO = new Set('perfecto genial claro bueno buenos dia dias mejor igual nada'.split(' '));
const PARTICULA = /^(?:de|del|la|las|los|y|i|da|do|dos|san|santa|von|van)$/;
const MAXIMO_DE_PALABRAS = 8;

const PARENTESCO =
  '(?:hij[oa]|padre|madre|herman[oa]|amig[oa]|marido|mujer|espos[oa]|novi[oa]|pareja|suegr[oa]|cunad[oa]|prim[oa]|ti[oa]|abuel[oa]|niet[oa]|sobrin[oa]|vecin[oa]|companer[oa]|jef[ea]|nin[oa]|chic[oa]|peque|colega|soci[oa]|yerno|nuera|clienta?)';
/** «Mi hermano», «una amiga mía», «mi hijo pequeño». */
const ALGUIEN = `(?:mi|nuestr[oa]|su|una?|el|la) ${PARENTESCO}(?: (?:mi[oa]|pequen[oa]|mayor|median[oa]))?`;
const PARA_OTRO = new RegExp(
  `\\b(?:(?:para|a nombre de|viene|vendra|va|ira|acude|es|sera|pon(?:la|lo|er\\p{L}*)? a|quien (?:va|viene|ira|vendra|acude) es) ${ALGUIEN})(?![\\p{L}])`,
  'u',
);

export type Palabra = { tal: string; simple: string; inicio: number; fin: number };
const enPalabras = (mensaje: string): Palabra[] =>
  [...mensaje.matchAll(/[\p{L}\p{M}'’-]+/gu)].map((m) => ({
    tal: m[0],
    simple: palabrasDe(m[0]).join(''),
    inicio: m.index,
    fin: m.index + m[0].length,
  }));
const esMayuscula = (palabra: Palabra | undefined) => /^\p{Lu}/u.test(palabra?.tal ?? '');
const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

/** Detrás de esto viene una hora, así que lo de delante es un día y no un apellido. */
const SIGUE_HORA =
  /^,?\s+(?:a las?\b|a la\b|por la\b|de la\b|sobre\b|\d{1,2}(?:[:.]\d\d)?(?![\d]| ?\d))/i;
/** Ahí acaba un nombre: el final, un signo o el teléfono. */
const ACABA = /^\s*(?:$|[^\s\p{L}\p{M}\d]|\+?\d)/u;
/** «Soy rosa pi y mi teléfono es…»: el nombre acaba donde empieza el teléfono. */
const SIGUE_TELEFONO = /^y (?:(?:mi|el) )?(?:telefono|tel|tlf|telf|movil|numero)\b/;

type Opciones = {
  /** Palabras del negocio, que no son de nadie: «Corte», «Tinte». */
  propias: Set<string>;
  /** Se le acaba de pedir el nombre y el teléfono. */
  loEspera: boolean;
};

const esNunca = (simple: string) => NO_ES_NOMBRE.has(simple) && !PUEDE_SER_APELLIDO.has(simple);

type Lectura = {
  propias: Set<string>;
  /** Las palabras del nombre que dio el modelo. */
  delModelo: string[];
  /** Va detrás de «me llamo»: es su nombre aunque se llame Perfecto Cadena. */
  presentado: boolean;
  /** Se le acaba de pedir. */
  loEspera: boolean;
  /** Ya hay un servicio elegido, así que «Cadena» no hace falta para saber cuál es. */
  conServicio: boolean;
};

/** Desde una palabra, todas las que siguen siendo del nombre, con sus «de la». */
function tirada(
  mensaje: string,
  palabras: Palabra[],
  desde: number,
  { propias, delModelo, presentado, loEspera, conServicio }: Lectura,
): string {
  const enMinusculas = !esMayuscula(palabras[desde]) || mensaje.toUpperCase() === mensaje;
  const suyas: Palabra[] = [];
  const pegada = (a: Palabra | undefined, b: Palabra | undefined) =>
    a && b && /^\s+$/.test(mensaje.slice(a.fin, b.inicio)) ? b : undefined;
  /** Las que vienen detrás, seguidas y con mayúscula. */
  const mayusculasDetras = (i: number) => {
    let cuantas = 0;
    while (esMayuscula(pegada(palabras[i + cuantas], palabras[i + cuantas + 1]))) cuantas++;
    return cuantas;
  };
  const loDijoElModelo = (simple: string) =>
    delModelo.length > 1 && delModelo.includes(simple) && delModelo.some((una) => !esRara(una));
  const esRara = (simple: string) => NO_ES_NOMBRE.has(simple) || propias.has(simple);

  /** Una palabra corriente o del negocio que aquí es parte del nombre: «Raúl Amigo Nieto». */
  const esDelNombre = (i: number, una: Palabra, primera: boolean): boolean => {
    const detras = mensaje.slice(una.fin);
    const siguiente = pegada(una, palabras[i + 1]);
    // «Nadia El Amrani», pero no «Ana El Lunes».
    const loDaElModelo = delModelo.includes('el') && delModelo.includes(siguiente?.simple ?? '');
    const conEl = una.tal === 'El' ? esMayuscula(siguiente) : una.simple === 'el' && loDaElModelo;
    if (conEl && !primera && siguiente) {
      return !NO_ES_NOMBRE.has(siguiente.simple);
    }
    if (esNunca(una.simple) || SIGUE_HORA.test(detras)) return false;
    const sigueElNombre =
      siguiente &&
      !esNunca(siguiente.simple) &&
      (enMinusculas || esMayuscula(siguiente) || presentado);
    const conParticula =
      !enMinusculas &&
      siguiente &&
      PARTICULA.test(siguiente.simple) &&
      esMayuscula(palabras.slice(i + 2).find((otra) => !PARTICULA.test(otra.simple)));
    // «Soy Paz Cadena y quiero cita».
    const seguro = presentado || loDijoElModelo(una.simple);
    const sigueOtraCosa = seguro && siguiente && esNunca(siguiente.simple);
    if (!ACABA.test(detras) && !sigueElNombre && !conParticula && !sigueOtraCosa) return false;
    if (seguro) return true;
    if (primera) {
      const esDia = (DIAS as readonly string[]).includes(una.simple);
      if (enMinusculas || !(esDia || una.simple === 'perfecto')) return false;
      // «Perfecto Gil» es un nombre; «Perfecto Ana Ruiz», un sí y un nombre.
      return (esDia && loEspera) || mayusculasDetras(i) === 1;
    }
    if (enMinusculas && !loEspera) return false;
    if (!propias.has(una.simple)) return true;
    const otroServicio = palabras.some(
      (otra) => otra !== una && !suyas.includes(otra) && propias.has(otra.simple),
    );
    return conServicio || otroServicio || (suyas.length === 1 && /^[\s,.:]*\+?\d{3}/.test(detras));
  };

  for (let i = desde; i < palabras.length && suyas.length < MAXIMO_DE_PALABRAS; i++) {
    const una = palabras[i];
    const anterior = suyas.at(-1);
    if (!una || (anterior && !pegada(anterior, una))) break;
    if (anterior && PARTICULA.test(una.simple) && !(enMinusculas && una.simple === 'y')) {
      suyas.push(una);
      continue;
    }
    if (!enMinusculas && !esMayuscula(una)) break;
    if (esRara(una.simple) && !esDelNombre(i, una, !anterior)) break;
    suyas.push(una);
  }
  while (PARTICULA.test(suyas.at(-1)?.simple ?? '')) suyas.pop();
  const tal = suyas.map((una) => una.tal).join(' ');
  if (tal !== tal.toLowerCase()) return tal.slice(0, 80);
  return suyas
    .map(({ tal: una }, i) => (i && PARTICULA.test(una) ? una : mayuscula(una)))
    .join(' ')
    .slice(0, 80);
}

/**
 * Marca los días que son parte de un nombre («Marta Martes», «Eva Mañana») para
 * que nadie los lea como una fecha. La marca la quita `leer`.
 */
export function marcarNombres(
  mensaje: string,
  propuesto: string,
  { propias, loEspera }: Opciones,
): string {
  const palabras = enPalabras(mensaje);
  const delModelo = enPalabras(propuesto).map((una) => una.simple);
  const gritado = mensaje.toUpperCase() === mensaje;
  const ajena = (una: Palabra | undefined) =>
    !una || propias.has(una.simple) || NO_ES_NOMBRE.has(una.simple);
  const esDeNombre = (i: number): boolean => {
    const una = palabras[i];
    if (!una || ![...DIAS, 'manana'].includes(una.simple)) return false;
    // En minúscula, «ana mañana» dice cuándo.
    if (una.simple === 'manana' && !esMayuscula(una)) return false;
    const pegadas = (a?: Palabra, b?: Palabra) =>
      a && b && /^\s+$/.test(mensaje.slice(a.fin, b.inicio));
    const previa = pegadas(palabras[i - 1], una) ? palabras[i - 1] : undefined;
    const siguiente = pegadas(una, palabras[i + 1]) ? palabras[i + 1] : undefined;
    const antes = normalizar(mensaje.slice(0, una.inicio));
    const detras = mensaje.slice(una.fin);
    if (SIGUE_HORA.test(detras)) return false;
    // «Soy Marta Martes», «a nombre de Domingo Peral».
    if (/\b(?:soy|me llamo|nombre(?: es| de)?:?)(?: \p{L}+){0,2}$/u.test(antes)) {
      const articulo = /\b(?:el|este|para|mejor|al|del|proximo)$/.test(antes);
      if (!articulo && (esMayuscula(una) || loEspera)) return true;
    }
    const parteDelNombre =
      delModelo.includes(una.simple) &&
      ((previa && delModelo.includes(previa.simple)) ||
        (siguiente && delModelo.includes(siguiente.simple)));
    if (parteDelNombre) return true;
    if (previa && ajena(previa)) return false;
    if (gritado && !loEspera) return false;
    const conMayusculas =
      esMayuscula(una) &&
      ((previa && esMayuscula(previa)) ||
        (siguiente && !ajena(siguiente) && esMayuscula(siguiente)));
    // «Martes Ana Ruiz»: si el modelo dice que el nombre es el resto, el primero es el día.
    if (conMayusculas) return loEspera || previa !== undefined || !delModelo.length;
    if (!loEspera) return false;
    if (previa || (siguiente && !ajena(siguiente))) return true;
    // «Domingo, 600 000 001», a secas.
    return palabras.length === 1 && (/\d{3}/.test(mensaje) || esMayuscula(una));
  };
  let marcado = '';
  let hasta = 0;
  palabras.forEach((una, i) => {
    if (!esDeNombre(i)) return;
    marcado += mensaje.slice(hasta, una.fin) + MARCA;
    hasta = una.fin;
  });
  return marcado + mensaje.slice(hasta);
}

/** Lo que uno dice que es, y no cómo se llama: «soy nuevo aquí», «soy cliente vuestro». */
const DESCRIBE =
  /^(?:de|del|muy|mas|menos|algo|bastante|tan|un|una|uno|unos|el|la|los|las|quien|como|yo|otr[oa]|mism[oa]|mi|su|vuestr[oa]s?|client[ea]s?|clienta|nuev[oa]s?|vecin[oa]s?|soci[oa]s?|zurd[oa]|diestr[oa]|novat[oa]|principiante|torpe|ciclista|repartidora?|mensajer[oa]|autonom[oa]|estudiante|jubilad[oa]|pensionista|turista|extranjer[oa]|forane[oa]|mayor|menor|alt[oa]|baj[oa]|sord[oa]|cieg[oa]|duen[oa]|propietari[oa]|jef[ea]|encargad[oa]|emplead[oa]|trabajadora?|habitual|fiel|asidu[oa]|antigu[oa]|conocid[oa]|amig[oa]|familiar|padre|madre|hij[oa]|herman[oa]|marido|mujer|espos[oa]|novi[oa]|pareja|consciente|capaz|incapaz|flexible|puntual|impaciente|nervios[oa]|desastre|negad[oa]|mal[oa]|buen[oa]?|pesad[oa]|sincer[oa]|fan|alguien|nadie|parte)$/;
/** Con esto empieza ya otra cosa: «soy de fuera y me llamo Ana». */
const CORTA =
  /^(?:y|e|pero|me|mi|mis|con|para|por|que|porque|quiero|tengo|necesito|telefono|movil|numero|tel|tlf|soy)$/;

/**
 * El mensaje sin lo que alguien cuenta de sí mismo tras un «soy». En minúsculas, además, solo es un
 * nombre si el modelo también lo ve, y una palabra suelta no quita el nombre que ya había.
 */
function sinDescripcion(
  mensaje: string,
  delModelo: string[],
  actual: string | undefined,
  /** Se le acaba de pedir: si el modelo no ve ningún nombre, «soy rosa pi» lo es igualmente. */
  loEspera: boolean,
): { limpio: string; quitadas: string[] } {
  const palabras = enPalabras(mensaje);
  const gritado = mensaje.toUpperCase() === mensaje;
  let limpio = mensaje;
  const quitadas: string[] = [];
  palabras.forEach(({ simple }, i) => {
    if (simple !== 'soy') return;
    const frase: Palabra[] = [];
    for (const una of palabras.slice(i + 1)) {
      const anterior = frase.at(-1) ?? palabras[i];
      if (!anterior || !/^\s+$/.test(mensaje.slice(anterior.fin, una.inicio))) break;
      // «Soy de los que madrugan» sigue siendo una descripción.
      const deLosQue =
        una.simple === 'que' && /^(?:los|las|el|la|alguien|quien|una?|uno)$/.test(anterior.simple);
      if (CORTA.test(una.simple) && !deLosQue) break;
      frase.push(una);
    }
    const [primera] = frase;
    if (!primera) return;
    const deUnSitio = /^del?$/.test(primera.simple);
    const enMinuscula = gritado || !esMayuscula(primera);
    const sinVer = delModelo.length > 0 || !loEspera;
    const dudosa =
      (sinVer && !delModelo.includes(primera.simple)) || (frase.length === 1 && Boolean(actual));
    if (!enMinuscula || !(DESCRIBE.test(primera.simple) || dudosa)) return;
    for (const una of frase) {
      // «Soy cliente vuestro Ana Ruiz»: lo que va con mayúscula sí es el nombre.
      if (esMayuscula(una) && !gritado && !deUnSitio) break;
      limpio =
        limpio.slice(0, una.inicio) + ' '.repeat(una.fin - una.inicio) + limpio.slice(una.fin);
      quitadas.push(una.simple);
    }
  });
  return { limpio, quitadas };
}

export type Nombrado = {
  nombre?: string;
  /** Lo que hay en el mensaje que es un nombre, valga o no para la cita. */
  visto?: string;
  /** Lo que podría ser el nombre que se le ha pedido, sin nada que lo confirme: «rosa pi». */
  posible?: string;
  /** Es para otra persona y no dice cómo se llama: el nombre que había ya no vale. */
  olvidar?: boolean;
};

/**
 * El nombre tal como lo escribió el cliente. El modelo dice cuál es, pero solo vale si está en el
 * mensaje, y el apellido se lee de lo escrito aunque el modelo se lo deje.
 */
export function leerNombre(
  original: string,
  datos: Opciones & {
    propuesto: string;
    actual: string | undefined;
    pregunta: boolean;
    cambia: boolean;
    telefono: boolean;
    conServicio: boolean;
    /** Está pidiendo una cita y aún no se sabe para quién. */
    aMedias: boolean;
    /** Lo que queda sin fechas, horas ni teléfono. */
    resto: string;
  },
): Nombrado {
  const { propias, loEspera, propuesto, actual, pregunta, cambia, telefono, resto } = datos;
  // Palabra a palabra, como en el mensaje: «O’Lea» y «Sáez-Gil» son una.
  const suelta = enPalabras(propuesto).map((una) => una.simple);
  const { limpio: mensaje, quitadas } = sinDescripcion(original, suelta, actual, loEspera);
  const texto = normalizar(mensaje);
  const palabras = enPalabras(mensaje);
  const desde = (i: number, presentado = false) => {
    const como = { ...datos, delModelo: suelta, presentado };
    const leido = i < 0 ? '' : tirada(mensaje, palabras, i, como);
    if (!leido || /^\p{L}$/u.test(leido) || palabrasDe(leido).every((una) => RELLENO.has(una)))
      return presentado && leido ? leido : undefined;
    return leido;
  };
  /** La primera palabra que hay detrás de una frase, contada en palabras. */
  const detrasDe = (patron: RegExp, conPuentes = true): number => {
    const seguido = palabras.map((una) => una.simple).join(' ');
    const m = seguido.match(patron);
    if (!m) return -1;
    const antes = seguido.slice(0, (m.index ?? 0) + m[0].length).trim();
    const i = antes ? antes.split(' ').length : 0;
    // «Mi amiga, que se llama Eva»: se saltan las palabras de en medio.
    const puentes =
      /^(?:que|se|llama|llamad[oa]|es|son|a|nombre|de|mi|mio|mia|hij[oa]|mujer|marido)$/;
    let sitio = i;
    while (conPuentes && puentes.test(palabras[sitio]?.simple ?? '')) sitio++;
    // «Es para mi mujer. Mañana a las 10»: tras el punto ya se habla de otra cosa. Y tras un
    // número también: «mi hijo de 5 años».
    const enMedio = mensaje.slice(palabras[i - 1]?.fin ?? 0, palabras[sitio]?.inicio ?? 0);
    return sitio < palabras.length && !/[.;!?\d]/.test(enMedio) ? sitio : -1;
  };
  const acabaBien = (i: number, sePresenta = false) => {
    const nombre = desde(i, sePresenta);
    if (!nombre) return undefined;
    if (esMayuscula(palabras[i])) return nombre;
    const cuantas = nombre.split(' ').length;
    const ultima = palabras[i + cuantas - 1];
    if (sePresenta && NO_ES_NOMBRE.has(palabras[i + cuantas]?.simple ?? '')) return nombre;
    const detras = mensaje.slice(ultima?.fin ?? 0);
    return ACABA.test(detras) || SIGUE_TELEFONO.test(normalizar(detras)) ? nombre : undefined;
  };

  const sitioDelModelo =
    suelta.length && suelta.length <= MAXIMO_DE_PALABRAS
      ? palabras.findIndex((_, i) => suelta.every((una, j) => palabras[i + j]?.simple === una))
      : -1;
  const enteroEnMayusculas =
    suelta.length > 1 &&
    suelta.every((una, i) => !esNunca(una) && esMayuscula(palabras[sitioDelModelo + i])) &&
    !suelta.every((una) => RELLENO.has(una) || propias.has(una));
  const servible =
    enteroEnMayusculas || !suelta.every((una) => NO_ES_NOMBRE.has(una) || propias.has(una));
  // «Soy Ana» entero no es el nombre: empieza donde empieza el nombre.
  let sitio = sitioDelModelo;
  while (sitio >= 0 && /^(?:soy|me|llamo|nombre|a|de|es)$/.test(palabras[sitio]?.simple ?? ''))
    sitio++;
  // «Perfecto Gil», si el modelo solo da «Gil».
  if (palabras[sitio - 1]?.simple === 'perfecto' && desde(sitio - 1)) sitio--;
  // «Raúl Amigo Nieto», si solo da «Nieto»: delante, pegado y con mayúscula, está el resto.
  const suyo = sitio >= 0 ? (palabras[sitio]?.simple ?? '') : '';
  if (loEspera && suelta.length === 1) {
    for (let i = sitio - 1; i >= 0; i--) {
      const previa = palabras[i];
      if (!previa || !esMayuscula(previa) || RELLENO.has(previa.simple)) break;
      if (palabrasDe(desde(i) ?? '').includes(suyo)) sitio = i;
    }
  }
  /** «Para mi Orbea» y «para Semana Santa» no son nadie. */
  const noEsNadie = (i: number) => {
    const antes = normalizar(mensaje.slice(0, palabras[i]?.inicio ?? 0));
    const detras = normalizar(mensaje.slice(palabras[i]?.inicio ?? 0));
    return (
      /\b(?:mi|mis|tu|un|una|nuestr[oa])$/.test(antes) ||
      (/\b(?:para|en|por|hasta|de)(?: la| las| el)?$/.test(antes) &&
        new RegExp(`^${EPOCAS}(?!\\p{L}| (?!que)\\p{Lu})`, 'u').test(detras) &&
        !esMayuscula(palabras[i + (/^semana santa/.test(detras) ? 2 : 1)]))
    );
  };
  const delModelo = servible && sitio >= 0 && !noEsNadie(sitio) ? desde(sitio) : undefined;

  const paraOtro = PARA_OTRO.test(texto);
  const sitioDeOtro = paraOtro ? detrasDe(new RegExp(PARA_OTRO.source, 'u')) : -1;
  const deOtro = paraOtro
    ? // En minúscula, «mi hijo pequeño» o «mi hijo de cinco años» no dicen cómo se llama.
      esMayuscula(palabras[sitioDeOtro]) || sitioDeOtro === sitio
      ? acabaBien(sitioDeOtro)
      : undefined
    : (() => {
        const conPara = detrasDe(
          /\b(?:es|cita|hora|hueco|turno|otra|apunta\p{L}*|pon(?:la|lo)|reserva\p{L}*) para /u,
          false,
        );
        const i =
          conPara >= 0
            ? conPara
            : detrasDe(
                /\b(?:quien (?:va|viene|ira|vendra|acude) es|(?:apunta|pon|cambia)(?:la|lo) a) /u,
              );
        const fecha = [...DIAS, ...MESES, 'manana'].includes(palabras[i]?.simple ?? '');
        if (!esMayuscula(palabras[i]) || fecha || noEsNadie(i)) return undefined;
        const nombre = desde(i);
        // «Para Orbea», a secas, puede ser cualquier cosa: hace falta que el modelo vea un nombre.
        const seguro = conPara < 0 || nombre?.includes(' ') || i === sitio;
        return seguro ? nombre : undefined;
      })();
  /** «Cambia el nombre de Ana Ruiz a Eva Sol», «no es Ana Ruiz, es Eva Sol». */
  const corregido = (() => {
    const suyo = enPalabras(actual ?? '').map((una) => una.simple);
    const dondeEsta = palabras.findIndex((_, i) =>
      suyo.every((una, j) => palabras[i + j]?.simple === una),
    );
    if (!actual || dondeEsta < 0) return undefined;
    const menciones: Mencion[] = [];
    for (let i = 0; i < palabras.length; i++) {
      const esta = i === dondeEsta ? actual : esMayuscula(palabras[i]) ? desde(i) : undefined;
      const abre = i === 0 && !esMayuscula(palabras[1]) && i !== dondeEsta;
      const inicio = palabras[i]?.inicio;
      if (!esta || abre || inicio === undefined) continue;
      const cuantas = esta.split(' ').length;
      const fin = palabras[i + cuantas - 1]?.fin ?? inicio;
      menciones.push({ valor: [esta], inicio, fin });
      i += cuantas - 1;
    }
    // Las posiciones son las del mensaje: se compara con uno que las conserva.
    const igualDeLargo = [...mensaje].map(
      (letra) => normalizar(letra).slice(0, letra.length) || ' ',
    );
    const { quedan } = elegirEntre(igualDeLargo.join(''), menciones, {
      yaElegidas: [actual],
      soloNo: true,
    });
    return quedan.length === 1 && quedan[0] !== actual ? quedan[0] : undefined;
  })();
  const presentado = acabaBien(
    detrasDe(
      /\b(?:me llamo|(?:mi|el) nombre (?:(?:correcto|bueno|completo) )?es|a nombre de|al nombre de|nombre (?:a|por)) /,
    ),
    true,
  );
  const soy = detrasDe(/\bsoy /, false);
  const deSoy = esMayuscula(palabras[soy])
    ? desde(soy, true)
    : telefono || loEspera
      ? acabaBien(soy)
      : undefined;
  // «Mi apellido es Rey» completa el nombre que ya había, o el que da ahí mismo.
  const apellido = acabaBien(detrasDe(/\b(?:apellidos?|me apellido) /), true);
  if (apellido) {
    const base = (presentado ?? deSoy ?? actual ?? '').split(' ').filter(Boolean);
    const conSegundo = /\bsegundo apellido\b/.test(texto);
    if (base.length === 1 || (base.length && conSegundo)) {
      return { nombre: [...base, apellido].join(' '), visto: apellido };
    }
    if (base.length === 2) return { nombre: `${base[0]} ${apellido}`, visto: apellido };
    // «José Luis Gil»: no se sabe qué parte es el apellido viejo.
    return { olvidar: base.length > 0, visto: apellido };
  }
  const visto = delModelo ?? deOtro ?? presentado ?? deSoy;
  if (corregido) return { nombre: corregido, visto };

  const mismo = (a: string | undefined, b: string | undefined) =>
    Boolean(a && b && palabrasDe(a)[0] === palabrasDe(b)[0]);
  if (deOtro && !(delModelo && mismo(delModelo, presentado ?? deSoy))) return { nombre: deOtro };

  const previa = palabras[sitio - 1]?.simple ?? '';
  const trasPrevia = normalizar(mensaje.slice(0, palabras[sitio]?.inicio ?? 0));
  const esDeOtraCosa = /^(?:de|con|y|al?)$/.test(previa) && !/nombre de$/.test(trasPrevia);
  if (delModelo) {
    const loCompleta = mismo(delModelo, actual);
    if (!actual || loEspera || loCompleta || (!pregunta && !esDeOtraCosa) || presentado) {
      return {
        nombre: presentado && !mismo(delModelo, presentado) && actual ? presentado : delModelo,
      };
    }
  }
  if (paraOtro && !(presentado ?? deSoy)) return { olvidar: Boolean(actual) };
  if (pregunta) return { visto };
  if (presentado ?? deSoy) return { nombre: presentado ?? deSoy };

  // «Iker Sal 600 000 001». Sin el modelo, solo vale si está escrito como un nombre o junto al
  // teléfono: «cuando puedas» o «justo después» no lo son.
  const junto = mensaje.match(
    /((?:\p{Lu}[\p{L}\p{M}'’-]+ ?)(?:\p{L}[\p{L}\p{M}'’-]* ?){1,7})[,.:]? *\+?\d{3}/u,
  );
  if (junto && telefono) {
    for (const [i, una] of palabras.entries()) {
      if (una.inicio < (junto.index ?? 0) || !esMayuscula(una)) continue;
      const nombre = desde(i);
      if (nombre?.includes(' ')) return { nombre };
      if (nombre) break;
    }
  }
  // «Sara Lino» y nada más, mientras se le pregunta el día y sin que el modelo lo vea.
  const soloNombre =
    /^\p{Lu}[\p{L}\p{M}'’-]+(?: (?:de |del |la |las |los |y |El )*\p{Lu}[\p{L}\p{M}'’-]+){1,4}[.!]?$/u;
  const sinRaras = palabras.every(
    ({ simple }) =>
      simple === 'el' || PARTICULA.test(simple) || !(esNunca(simple) || propias.has(simple)),
  );
  const esEpoca = new RegExp(`^${EPOCAS}`, 'u').test(texto);
  if (datos.aMedias && !actual && sinRaras && !esEpoca && soloNombre.test(mensaje.trim())) {
    const nombre = desde(0);
    if (nombre) return { nombre };
  }
  if (!loEspera || cambia || /^no\b/.test(texto)) return { visto };
  // Se le ha pedido el nombre y contesta con él y poco más.
  const quedan = enPalabras(resto)
    .map((una) => una.simple)
    .filter((una) => !['telefono', 'movil', 'numero', ...quitadas].includes(una));
  if (!quedan.length || quedan.length > MAXIMO_DE_PALABRAS) return {};
  const candidatos = palabras.flatMap(({ simple }, i) =>
    quedan.includes(simple) && (!NO_ES_NOMBRE.has(simple) || PUEDE_SER_APELLIDO.has(simple))
      ? [desde(i)]
      : [],
  );
  const suelto = candidatos.find((uno) => {
    if (!uno) return false;
    const suyas = enPalabras(uno).map((una) => una.simple);
    return quedan.every((una) => NO_ES_NOMBRE.has(una) || suyas.includes(una));
  });
  if (!suelto) return {};
  const comoNombre = /^\p{Lu}\S*(?: \p{L}+)* \p{Lu}/u.test(suelto) && mensaje.includes(suelto);
  const unDia = palabras.length === 1 && (DIAS as readonly string[]).includes(normalizar(suelto));
  return comoNombre || unDia || telefono ? { nombre: suelto } : { posible: suelto };
}

/** El mensaje sin esos nombres: «Paz Cadena» no pide un cambio de cadena. */
export function sinNombres(mensaje: string, nombres: (string | undefined)[]): string {
  let limpio = mensaje;
  for (const nombre of nombres) {
    const suyas = enPalabras(nombre ?? '').map((una) => una.simple);
    if (!suyas.length) continue;
    const palabras = enPalabras(limpio);
    palabras.forEach((una, i) => {
      if (!suyas.every((suya, j) => palabras[i + j]?.simple === suya)) return;
      const fin = palabras[i + suyas.length - 1]?.fin ?? una.fin;
      limpio = limpio.slice(0, una.inicio) + ' '.repeat(fin - una.inicio) + limpio.slice(fin);
    });
  }
  return limpio;
}

const PIDE =
  /[?¿]|^(?:(?:y|pues|oye|vale|si|hola|una cosa)[,.]? )*(?:quien|quienes|que|a que|cuando|cuant\p{L}+|cuales|como|di|dime|dame|ensename|pasame|mandame|quiero (?:saber|ver)|necesito (?:saber|ver)|(?:la |una )?(?:lista|listado))\b/u;

/** Detrás de una persona, dice que la cita es suya: «mi marido tiene una cita», «Luis reservó hora». */
const TIENE_CITA =
  /^(?:\p{L}+ ){0,2}?(?:tiene|tenia|reservo|pidio|hizo|cogio|ha (?:reservado|pedido|cogido|hecho)) (?:\p{L}+ ){0,2}?(?:cita|reserva|hora)\b(?! (?:con|en|al|del) (?!(?:vosotros|vuestro|este|el) taller|vosotros))|^(?:\p{L}+ ){0,5}?su (?:cita|reserva)\b/u;
/** Delante de una persona: «la cita es de mi amigo Luis», «la que reservó mi madre». */
const CITA_DE =
  /\b(?:cita|reserva)\b(?: \p{L}+){0,8}? (?:(?:es|era|esta|va|sera)(?: la)?|a nombre) (?:a nombre )?de $|\b(?:cita|reserva|la) que (?:tiene|tenia|reservo|pidio|hizo|cogio|ha (?:reservado|pedido|cogido|hecho)) $|^(?:\p{L}+ ){0,4}es (?:la )?de $/u;

/** Cuenta que la cita de la que habla es de otra persona: «mi madre reservó una cita». */
export function esDeOtro(
  mensaje: string,
  { propias, suyos }: { propias: Set<string>; suyos: string[] },
): boolean {
  const texto = normalizar(mensaje);
  if (/\b(?:la mia|mi (?:cita|reserva))\b/.test(texto)) return false;
  if (/\b(?:cita|reserva)\b.{0,30}\bno es (?:mia|nuestra)\b/.test(texto)) return true;
  const palabras = enPalabras(mensaje);
  const seguido = palabras.map((una) => una.simple);
  const esSuyo = (simple: string | undefined) =>
    suyos.some((suyo) => palabrasDe(suyo)[0] === simple);
  return palabras.some((una, i) => {
    const conParentesco = new RegExp(`^${ALGUIEN}(?!\\p{L})`, 'u').exec(seguido.slice(i).join(' '));
    let fin = i + (conParentesco?.[0].split(' ').length ?? 0);
    // «Mi amigo Luis», «Berta Sanz».
    while (esMayuscula(palabras[fin]) && !esAjena(palabras[fin]?.simple ?? '', propias)) fin++;
    if (fin === i || esSuyo(una.simple) || (conParentesco && esSuyo(seguido[fin - 1])))
      return false;
    const antes = seguido.slice(0, i).join(' ');
    return TIENE_CITA.test(seguido.slice(fin).join(' ')) || CITA_DE.test(`${antes} `);
  });
}
/** Con mayúscula, y aun así no es el nombre de nadie. */
const esAjena = (simple: string, propias: Set<string>) =>
  [...DIAS, ...MESES, 'ayer', 'manana', 'hoy'].includes(simple) ||
  propias.has(simple) ||
  NO_ES_NOMBRE.has(simple);

/** Pregunta por las citas o los datos de otras personas, o quiere tocarlos. */
export function hablaDeOtros(
  mensaje: string,
  { propias, suyos, toca }: { propias: Set<string>; suyos: string[]; toca: boolean },
): boolean {
  const texto = normalizar(mensaje);
  const palabras = enPalabras(mensaje);
  if (!toca && !PIDE.test(texto)) return false;
  if (toca && esDeOtro(mensaje, { propias, suyos })) return true;

  // «¿Quién viene mañana?», «¿quién tiene cita a las 12?». Ni «¿quién me atiende?».
  if (
    !/\b(?:con|para) quien\b|\bquien(?:es)? (?:me|nos|va es|viene es)\b|\btengo\b/.test(texto) &&
    /\bquien(?:es)?\b[^.?]*\b(?:citas?|tienen?|vienen?|vino|vendra|reserv\p{L}+|apuntad[oa]s?|cogid[oa]|(?:van?|hay|esta|estan) (?:el|manana|hoy|a las|esta|por la))\b/u.test(
      texto,
    )
  )
    return true;
  // «Los teléfonos de los clientes», «la lista de citas».
  if (
    /\b(?:telefonos?|moviles|nombres?|datos|correos?|direcci\p{L}+|informacion|listado|lista|agenda|citas|reservas)\b[^.?]{0,20}?\bde (?:(?:los|las|otros|otras|demas|todos|todas|tus|sus|vuestros|vuestras) ){0,3}(?:clientes?|clientas?|personas|gente|demas|citas|reservas)\b/u.test(
      texto,
    ) ||
    /\botras (?:citas|reservas)\b(?!.*\b(?:tengo|mias?|mis?)\b)/.test(texto) ||
    /\b(?:las|todas las|cuantas) (?:citas|reservas) (?:del?|de (?:hoy|manana)|teneis|tienes|hay)\b/.test(
      texto,
    )
  )
    return true;

  const deAlguien = (i: number, admiteMinuscula: boolean): boolean => {
    const una = palabras[i];
    if (!una) return false;
    const detras = palabras
      .slice(i, i + 2)
      .map((p) => p.simple)
      .join(' ');
    if (new RegExp(`^(?:mi|un|una|su|el|la|nuestr[oa]) ${PARENTESCO}$`).test(detras)) return true;
    const fecha = [...DIAS, ...MESES, 'ayer', 'manana', 'hoy', 'prueba'].includes(una.simple);
    if (fecha || propias.has(una.simple) || NO_ES_NOMBRE.has(una.simple)) return false;
    if (suyos.some((suyo) => palabrasDe(suyo)[0] === una.simple)) return false;
    const vacias =
      /^(?:bien|mal|peor|mas|menos|cada|todo|toda|alguien|gente|libre|hueco|sitio|cita|citas|algun[oa]?|vuestr[oa]s?|nuestr[oa]s?|mi[oa]s?|tuy[oa]s?|sus?|tus?|mis|al|unos|unas|entonces|abierto|antes|siempre|reserva|dentro|aqui|alli|aquella?|es[oa]s|est[oa]s|algo|recogerla|recogerlo|traerla|ayer|ahora|arriba|abajo|hace|siempre|despues|luego|\p{L}{1,2})$/u;
    return !vacias.test(una.simple) && (admiteMinuscula || esMayuscula(una));
  };
  const seguido = palabras.map((una) => una.simple).join(' ');
  const trasCada = (patron: RegExp, admiteMinuscula: boolean) =>
    [...seguido.matchAll(patron)].some((m) =>
      deAlguien(
        seguido
          .slice(0, m.index + m[0].length)
          .trim()
          .split(' ').length,
        admiteMinuscula,
      ),
    );
  // «¿A qué hora viene Berta?», «¿qué citas tiene María Pérez?», «la cita de Berta».
  const pideUnaNueva =
    /\b(?:quiero|quisiera|querria|queria|necesito|hazme|ponme|dame|otra|nueva|pedir) (?:\p{L}+ )?(?:cita|hora)\b/u.test(
      texto,
    ) && !toca;
  // «Y la de Leo, ¿a qué hora es?», «cancela la de leo».
  const deLaCita = toca || /\b(?:hora|dia|cuando|cita|codigo|ver|ensename)\b/.test(texto);
  // «¿Y Leo Paz cuándo tiene?».
  const alguienTiene = /\b(?:cuando|que hora|que dia) (?:tiene|viene|va|vendra)\b/.test(texto);
  return (
    (alguienTiene && palabras.some((_, i) => i > 0 && deAlguien(i, false))) ||
    (deLaCita && trasCada(/\b(?:la|lo) de /g, toca)) ||
    trasCada(
      /(?<!\bsi )\b(?:viene|llega|vendra|venia|tiene (?:la |una |su )?(?:cita|reserva)|tenia (?:la |una )?cita|le toca a) (?:a )?/g,
      true,
    ) ||
    trasCada(
      /\b(?:que citas?|que hora|cuando|que dia|cuantas citas|si) (?:la )?(?:tiene|va|reservo|tenia) (?:a )?/g,
      false,
    ) ||
    (!pideUnaNueva &&
      (trasCada(/\bla (?:cita|reserva) de /g, true) ||
        trasCada(/\b(?:citas?|reservas?|hora) de /g, false) ||
        trasCada(/\b(?:telefono|movil|codigo|datos|direccion|correo) de /g, false)))
  );
}
