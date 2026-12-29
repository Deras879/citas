import { DIAS } from './ficha.ts';
import { MARCA, normalizar, palabrasDe } from './lectura.ts';
import { MESES } from './reescribir.ts';

/** Palabras sueltas que no pueden ser un nombre, aunque el modelo lo diga. */
const NO_ES_NOMBRE = new Set(
  'si no vale ok hola gracias adios buenas buenos dias perfecto claro bueno pues cita hora dia manana tarde noche hoy lunes martes miercoles jueves viernes sabado domingo quiero nada nadie cliente yo mi el la los las un una de del para por a que se me te lo mujer marido hijo hija padre madre hermano hermana amigo amiga persona nombre telefono numero mismo misma mejor otro otra da igual cualquiera primera esa ese esta este quien cual como y es soy llamo tel tlf telf movil necesito quisiera querria queria puedo podria tengo vengo voy seria estoy vivo llevo traigo con en al pero porque cuando ademas tambien luego gracias ponme ponla pon apunta apuntame reserva reservame antes despues aqui ahora ya hago va viene ella ustedes usted genial estupendo confirmo cambia'.split(
    ' ',
  ),
);
/** De esas, las que además son apellidos: «Marta Martes», «Mar Primera», «Ángel Tarde». */
const PUEDE_SER_APELLIDO = new Set([
  ...DIAS,
  ...'dia dias manana tarde noche primera claro bueno buenos'.split(' '),
]);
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

type Opciones = {
  /** Palabras del negocio, que no son de nadie: «Corte», «Tinte». */
  propias: Set<string>;
  /** Se le acaba de pedir el nombre y el teléfono. */
  loEspera: boolean;
};

/** Desde una palabra, todas las que siguen siendo del nombre, con sus «de la». */
function tirada(mensaje: string, palabras: Palabra[], desde: number, propias: Set<string>): string {
  const enMinusculas = !esMayuscula(palabras[desde]) || mensaje.toUpperCase() === mensaje;
  const suyas: Palabra[] = [];
  for (let i = desde; i < palabras.length && suyas.length < MAXIMO_DE_PALABRAS; i++) {
    const una = palabras[i];
    const anterior = suyas.at(-1);
    if (!una || (anterior && !/^\s+$/.test(mensaje.slice(anterior.fin, una.inicio)))) break;
    const detras = mensaje.slice(una.fin);
    if (anterior && PARTICULA.test(una.simple) && !(enMinusculas && una.simple === 'y')) {
      suyas.push(una);
      continue;
    }
    if (propias.has(una.simple) || (!enMinusculas && !esMayuscula(una))) break;
    if (NO_ES_NOMBRE.has(una.simple)) {
      const apellido =
        PUEDE_SER_APELLIDO.has(una.simple) && !SIGUE_HORA.test(detras) && ACABA.test(detras);
      const dePila =
        PUEDE_SER_APELLIDO.has(una.simple) &&
        !anterior &&
        esMayuscula(una) &&
        !SIGUE_HORA.test(detras);
      if (!apellido && !dePila) break;
    }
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
 * Marca los días de la semana que son parte de un nombre («Marta Martes», «Domingo Peral») para
 * que nadie los lea como una fecha. La marca la quita `leer`.
 */
export function marcarNombres(
  mensaje: string,
  propuesto: string,
  { propias, loEspera }: Opciones,
): string {
  const palabras = enPalabras(mensaje);
  const delModelo = palabrasDe(propuesto);
  const gritado = mensaje.toUpperCase() === mensaje;
  const ajena = (una: Palabra | undefined) =>
    !una || propias.has(una.simple) || NO_ES_NOMBRE.has(una.simple);
  const esDeNombre = (i: number): boolean => {
    const una = palabras[i];
    if (!una || !(DIAS as readonly string[]).includes(una.simple)) return false;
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

export type Nombrado = {
  nombre?: string;
  /** Es para otra persona y no dice cómo se llama: el nombre que había ya no vale. */
  olvidar?: boolean;
};

/**
 * El nombre tal como lo escribió el cliente. El modelo dice cuál es, pero solo vale si está en el
 * mensaje, y el apellido se lee de lo escrito aunque el modelo se lo deje.
 */
export function leerNombre(
  mensaje: string,
  datos: Opciones & {
    propuesto: string;
    actual: string | undefined;
    pregunta: boolean;
    cambia: boolean;
    telefono: boolean;
    /** Lo que queda sin fechas, horas ni teléfono. */
    resto: string;
  },
): Nombrado {
  const { propias, loEspera, propuesto, actual, pregunta, cambia, telefono, resto } = datos;
  const texto = normalizar(mensaje);
  const palabras = enPalabras(mensaje);
  const desde = (i: number) => {
    const leido = i < 0 ? '' : tirada(mensaje, palabras, i, propias);
    return leido && !/^\p{L}$/u.test(leido) ? leido : undefined;
  };
  /** La primera palabra que hay detrás de una frase, contada en palabras. */
  const detrasDe = (patron: RegExp, conPuentes = true): number => {
    const seguido = palabras.map((una) => una.simple).join(' ');
    const m = seguido.match(patron);
    if (!m) return -1;
    const antes = seguido.slice(0, (m.index ?? 0) + m[0].length).trim();
    const i = antes ? antes.split(' ').length : 0;
    // «Mi amiga, que se llama Eva»: se saltan las palabras de en medio.
    const puentes = /^(?:que|se|llama|llamad[oa]|es|a|nombre|de|mi|mio|mia|hij[oa]|mujer|marido)$/;
    let sitio = i;
    while (conPuentes && puentes.test(palabras[sitio]?.simple ?? '')) sitio++;
    // «Es para mi mujer. Mañana a las 10»: tras el punto ya se habla de otra cosa.
    const enMedio = mensaje.slice(palabras[i - 1]?.fin ?? 0, palabras[sitio]?.inicio ?? 0);
    return sitio < palabras.length && !/[.;!?]/.test(enMedio) ? sitio : -1;
  };
  const acabaBien = (i: number, sePresenta = false) => {
    const nombre = desde(i);
    if (!nombre) return undefined;
    if (esMayuscula(palabras[i])) return nombre;
    const cuantas = nombre.split(' ').length;
    const ultima = palabras[i + cuantas - 1];
    if (sePresenta && NO_ES_NOMBRE.has(palabras[i + cuantas]?.simple ?? '')) return nombre;
    return ultima && ACABA.test(mensaje.slice(ultima.fin)) ? nombre : undefined;
  };

  const suelta = palabrasDe(propuesto);
  const sitioDelModelo =
    suelta.length && suelta.length <= MAXIMO_DE_PALABRAS
      ? palabras.findIndex((_, i) => suelta.every((una, j) => palabras[i + j]?.simple === una))
      : -1;
  const servible = !suelta.every((una) => NO_ES_NOMBRE.has(una) || propias.has(una));
  // «Soy Ana» entero no es el nombre: empieza donde empieza el nombre.
  let sitio = sitioDelModelo;
  while (sitio >= 0 && /^(?:soy|me|llamo|nombre|a|de|es)$/.test(palabras[sitio]?.simple ?? ''))
    sitio++;
  const delModelo = servible ? desde(sitio) : undefined;

  const paraOtro = PARA_OTRO.test(texto);
  const deOtro = paraOtro
    ? acabaBien(detrasDe(new RegExp(PARA_OTRO.source, 'u')))
    : (() => {
        const i = detrasDe(
          /\b(?:quien (?:va|viene|ira|vendra|acude) es|(?:es|cita|hora|hueco|turno|otra|apunta\p{L}*|pon(?:la|lo)|reserva\p{L}*) (?:para|a nombre de)|(?:apunta|pon|cambia)(?:la|lo) a) /u,
        );
        const fecha = [...DIAS, ...MESES, 'manana'].includes(palabras[i]?.simple ?? '');
        return esMayuscula(palabras[i]) && !fecha ? desde(i) : undefined;
      })();
  const presentado = acabaBien(
    detrasDe(/\b(?:me llamo|mi nombre es|a nombre de|al nombre de) /),
    true,
  );
  const soy = detrasDe(/\bsoy /, false);
  const deSoy = esMayuscula(palabras[soy]) || telefono || loEspera ? acabaBien(soy) : undefined;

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
  if (pregunta) return {};
  if (presentado ?? deSoy) return { nombre: presentado ?? deSoy };

  // «Iker Sal 600 000 001». Sin el modelo, solo vale si está escrito como un nombre o junto al
  // teléfono: «cuando puedas» o «justo después» no lo son.
  const junto = mensaje.match(
    /((?:\p{Lu}[\p{L}\p{M}'’-]+ ?)(?:\p{L}[\p{L}\p{M}'’-]* ?){1,7})[,.:]? *\+?\d{3}/u,
  );
  if (junto && telefono) {
    const i = palabras.findIndex(
      (una) =>
        una.inicio >= (junto.index ?? 0) &&
        !NO_ES_NOMBRE.has(una.simple) &&
        !propias.has(una.simple),
    );
    const nombre = esMayuscula(palabras[i]) ? acabaBien(i) : undefined;
    if (nombre?.includes(' ')) return { nombre };
  }
  if (!loEspera || cambia || /^no\b/.test(texto)) return {};
  // Se le ha pedido el nombre y contesta con él y poco más.
  const quedan = palabrasDe(resto).filter((una) => !['telefono', 'movil', 'numero'].includes(una));
  if (!quedan.length || quedan.length > MAXIMO_DE_PALABRAS) return {};
  const candidatos = palabras.flatMap(({ simple }, i) =>
    quedan.includes(simple) && (!NO_ES_NOMBRE.has(simple) || PUEDE_SER_APELLIDO.has(simple))
      ? [desde(i)]
      : [],
  );
  const suelto = candidatos.find((uno) => {
    if (!uno) return false;
    const suyas = palabrasDe(uno);
    return quedan.every((una) => NO_ES_NOMBRE.has(una) || suyas.includes(una));
  });
  if (!suelto) return {};
  const comoNombre = /^\p{Lu}\S*(?: \p{L}+)* \p{Lu}/u.test(suelto) && mensaje.includes(suelto);
  const unDia = palabras.length === 1 && (DIAS as readonly string[]).includes(normalizar(suelto));
  return comoNombre || unDia || telefono ? { nombre: suelto } : {};
}

const PIDE =
  /[?¿]|^(?:(?:y|pues|oye|vale|si|hola|una cosa)[,.]? )*(?:quien|quienes|que|a que|cuando|cuant\p{L}+|cuales|como|di|dime|dame|ensename|pasame|mandame|quiero (?:saber|ver)|necesito (?:saber|ver)|(?:la |una )?(?:lista|listado))\b/u;

/** Pregunta por las citas o los datos de otras personas, o quiere tocarlos. */
export function hablaDeOtros(
  mensaje: string,
  { propias, suyos, toca }: { propias: Set<string>; suyos: string[]; toca: boolean },
): boolean {
  const texto = normalizar(mensaje);
  const palabras = enPalabras(mensaje);
  if (!toca && !PIDE.test(texto)) return false;

  // «¿Quién viene mañana?», «¿quién tiene cita a las 12?». Ni «¿quién me atiende?».
  if (
    !/\b(?:con|para) quien\b|\bquien(?:es)? (?:me|nos|va es|viene es)\b|\btengo\b/.test(texto) &&
    /\bquien(?:es)?\b[^.?]*\b(?:citas?|vienen?|vino|vendra|reserv\p{L}+|apuntad[oa]s?|cogid[oa]|(?:van?|hay|esta|estan) (?:el|manana|hoy|a las|esta|por la))\b/u.test(
      texto,
    )
  )
    return true;
  // «Los teléfonos de los clientes», «la lista de citas».
  if (
    /\b(?:telefonos?|moviles|nombres?|datos|correos?|direcci\p{L}+|informacion|listado|lista|agenda|citas|reservas)\b[^.?]{0,20}?\bde (?:(?:los|las|otros|otras|demas|todos|todas|tus|sus|vuestros|vuestras) ){0,3}(?:clientes?|clientas?|personas|gente|demas|citas|reservas)\b/u.test(
      texto,
    ) ||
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
      /^(?:bien|mal|peor|mas|menos|cada|todo|toda|alguien|gente|libre|hueco|sitio|cita|citas|algun[oa]?|vuestr[oa]s?|nuestr[oa]s?|mi[oa]s?|tuy[oa]s?|sus?|tus?|mis|al|unos|unas|entonces|abierto|antes|siempre|reserva|dentro|aqui|alli|aquella?|es[oa]s|est[oa]s|algo|recogerla|recogerlo|traerla|ayer|\p{L}{1,2})$/u;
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
  return (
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
