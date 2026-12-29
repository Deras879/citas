import { DIA } from './elegir.ts';
import { DIAS } from './ficha.ts';

/**
 * Deja escrito de una sola forma lo que se puede decir de muchas: «el veinte de feb», «10 y 30»,
 * «el jeuves», «1-3-2027». Así quien lee fechas y horas solo tiene que conocer una.
 */
export const MESES =
  'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(
    ' ',
  );
export const MES = `(${MESES.join('|')}|setiembre)`;
const ABREVIADOS = 'ene feb mar abr may jun jul ago sept? oct nov dic'.split(' ');

const HASTA_TREINTA_Y_UNO =
  'cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte veintiuno veintidos veintitres veinticuatro veinticinco veintiseis veintisiete veintiocho veintinueve treinta'.split(
    ' ',
  );
const DECENAS: Record<string, number> = { treinta: 30, cuarenta: 40, cincuenta: 50 };

/** «Veinte», «treinta y cinco» o «30». */
function valorDe(palabra: string): number {
  if (/^\d/.test(palabra)) return Number(palabra);
  const [decena = '', unidad] = palabra.split(' y ');
  if (decena in DECENAS) {
    return (DECENAS[decena] ?? 0) + (unidad ? HASTA_TREINTA_Y_UNO.indexOf(unidad) : 0);
  }
  return HASTA_TREINTA_Y_UNO.indexOf(decena === 'una' ? 'uno' : decena);
}

const SUELTOS = HASTA_TREINTA_Y_UNO.slice(2).reverse().join('|');
const DIA_EN_LETRAS = `(treinta y uno|${SUELTOS})`;
const HORA_EN_LETRAS = `(\\d{1,2}|una|${HASTA_TREINTA_Y_UNO.slice(2, 13).join('|')})`;
const MINUTOS_EN_LETRAS =
  '((?:treinta|cuarenta|cincuenta)(?: y cinco)?|veinticinco|veinte|quince|diez|[0-5]\\d)';

/** Una letra de más, de menos o dos cambiadas de sitio; con `otra`, también una por otra. */
function casiIgual(palabra: string, buena: string, otra: boolean): boolean {
  if (Math.abs(palabra.length - buena.length) > 1) return false;
  let i = 0;
  while (i < palabra.length && palabra[i] === buena[i]) i++;
  const [a, b] = [palabra.slice(i), buena.slice(i)];
  if (a.slice(1) === b || a === b.slice(1)) return true;
  if (a[0] === b[1] && a[1] === b[0] && a.slice(2) === b.slice(2)) return true;
  return otra && a.slice(1) === b.slice(1);
}
/** Palabras y apellidos que se parecen a un día o a un mes y no lo son. */
const NO_ES_TROPIEZO = new Set('vienes mates mares artes marte domino mayor mazo junco'.split(' '));

function corregirDias(texto: string): string {
  return texto.replace(/[a-z]{4,}/g, (palabra, inicio: number) => {
    if (new RegExp(`^${DIA}$`).test(palabra)) return palabra;
    const conArticulo = /\b(?:el|este|al|del)(?: proximo)? $/.test(texto.slice(0, inicio));
    if (!conArticulo && NO_ES_TROPIEZO.has(palabra)) return palabra;
    if (conArticulo && /^(?:domino|salado|marte|mayor)$/.test(palabra)) return palabra;
    return DIAS.find((dia) => casiIgual(palabra, dia, conArticulo)) ?? palabra;
  });
}

export function reescribir(normal: string, hoy: string, esperaDia: boolean): string {
  let texto = corregirDias(normal.replace(/\b(?:mnn|mna|mnana|manna|maana)\b/g, 'manana'));

  // «Seis cero cero…», cifra a cifra.
  texto = texto.replace(
    /\b(?:(?:cero|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)\b[ ,]*){9,}/g,
    (cifras) =>
      `${
        cifras
          .match(/[a-z]+/g)
          ?.map(valorDe)
          .join('') ?? ''
      } `,
  );

  // El día del mes, en letras.
  const TRAS_DIA =
    '(?=\\s*(?:$|[,.;:!?)]|(?:a|o|y|u|de|del|al|por|si|no|me|mejor|en|que|para|puedo|puede|esta|estoy|tengo|sobre|ni|hay|es|va|viene|tampoco|menos|gracias|soy)\\b))';
  texto = texto
    .replace(
      new RegExp(
        `\\b(uno|${DIA_EN_LETRAS.slice(1)}(?= (?:del? )?(?:${MES}|(?:${ABREVIADOS.join('|')})\\b))`,
        'g',
      ),
      (palabra) => String(valorDe(palabra)),
    )
    .replace(new RegExp(`\\b(dia|${DIA.slice(1)}(,?) (uno)\\b${TRAS_DIA}`, 'g'), '$1$2 1')
    .replace(
      new RegExp(`\\b((?:el|al|del|dia|${DIA}),?) ${DIA_EN_LETRAS}\\b${TRAS_DIA}`, 'g'),
      (_, delante: string, _dia: string, palabra: string) => `${delante} ${valorDe(palabra)}`,
    );
  if (esperaDia) {
    texto = texto.replace(new RegExp(`^${DIA_EN_LETRAS}(?=[.!]?$)`), (palabra) =>
      String(valorDe(palabra)),
    );
  }

  // Los meses, abreviados o a medio teclear, y «el 5 del mes que viene».
  const mesActual = Number(hoy.slice(5, 7));
  texto = texto
    .replace(
      /\b(\d{1,2}|primero) del (?:mes que viene|proximo mes|mes proximo|mes siguiente)\b/g,
      (_, n: string) => `${n} de ${MESES[mesActual % 12]}`,
    )
    .replace(
      new RegExp(
        `(?<![\\d:][ .:-]?)\\b(\\d{1,2}|primero)(?: de |[ /-])(${ABREVIADOS.join('|')})\\b\\.?`,
        'g',
      ),
      (_, n: string, corto: string) =>
        `${n} de ${MESES.find((mes) => mes.startsWith(corto.slice(0, 3)))}`,
    )
    .replace(/\b(\d{1,2} de )([a-z]{4,})\b/g, (todo, delante: string, palabra: string) => {
      if (new RegExp(`^${MES}$`).test(palabra) || NO_ES_TROPIEZO.has(palabra)) return todo;
      const mes = MESES.find((uno) => casiIgual(palabra, uno, false));
      return mes ? `${delante}${mes}` : todo;
    })
    // «5 de marzo-2027», que queda de «5-mar-2027».
    .replace(new RegExp(`\\b${MES}[-/](\\d{4})\\b`, 'g'), '$1 de $2');

  // «1-3-2027», «el 1-3», «el 1 del 3». Sin el «el», «10-12» puede ser cualquier cosa.
  const siEsFecha = (todo: string, n: string, mes: string, final: string) =>
    Number(n) >= 1 && Number(n) <= 31 && Number(mes) >= 1 && Number(mes) <= 12 ? final : todo;
  texto = texto
    .replace(
      /(?<![\d.:-])(\d{1,2})([-.])(\d{1,2})\2(\d{4}|\d{2})(?!\d|[-. ]\d{2})/g,
      (todo, n: string, _, mes: string, ano: string) =>
        siEsFecha(todo, n, mes, `${n}/${mes}/${ano}`),
    )
    .replace(
      new RegExp(`(?<=\\b(?:el|al|dia|${DIA}),? )(\\d{1,2})-(\\d{1,2})(?![-:.\\d])`, 'g'),
      (todo, ...grupos) =>
        siEsFecha(todo, grupos.at(1), grupos.at(2), `${grupos.at(1)}/${grupos.at(2)}`),
    )
    .replace(/(?<=\b(?:el|dia) )(\d{1,2})\.(\d{1,2})(?![:.\d])/g, (todo, n: string, mes: string) =>
      siEsFecha(todo, n, mes, `${n}/${mes}`),
    )
    .replace(/(?<=\b(?:el|dia) )(\d{1,2}) del (\d{1,2})(?!\d|[:/])/g, (todo, n: string, mes) =>
      siEsFecha(todo, n, mes, `${n}/${mes}`),
    );

  // Las horas con sus minutos en cifras: «10 y 30», «las diez treinta», «las 10,30».
  const A_LA_HORA = '(?<=\\blas? )';
  const NO_SON_MINUTOS = `(?! (?:de ${MES}|minutos|min|dias|euros)\\b|\\s*[€%/:]|\\d)`;
  const conMinutos = (todo: string, h: string, une: string, minutos: string) => {
    const [hora, resto] = [valorDe(h), valorDe(minutos)];
    // «A las 9 y 10» son dos horas, no las nueve y diez.
    if (/^\d/.test(minutos) && (resto % 5 || resto === hora + 1)) return todo;
    if (hora < 0 || hora > 23 || resto > 59) return todo;
    const total = une === 'menos' ? hora * 60 - resto : hora * 60 + resto;
    const enTotal = total < 60 ? total + 720 : total;
    return `${Math.floor(enTotal / 60)}:${String(enTotal % 60).padStart(2, '0')}`;
  };
  texto = texto
    .replace(
      new RegExp(
        `${A_LA_HORA}${HORA_EN_LETRAS} (?:horas )?(y|menos) ${MINUTOS_EN_LETRAS}\\b${NO_SON_MINUTOS}`,
        'g',
      ),
      conMinutos,
    )
    .replace(
      new RegExp(
        `(?<!\\b(?:el|al|del|dia|entre|de|desde|mas) )(?<![\\d:/.,])\\b${HORA_EN_LETRAS} (y|menos) (15|30|45|quince|treinta|cuarenta y cinco)\\b${NO_SON_MINUTOS}`,
        'g',
      ),
      conMinutos,
    )
    .replace(
      new RegExp(
        `${A_LA_HORA}${HORA_EN_LETRAS}() (15|30|45|quince|treinta|cuarenta y cinco)\\b${NO_SON_MINUTOS}`,
        'g',
      ),
      conMinutos,
    )
    .replace(/(?<=\blas? )(\d{1,2})\s?[,'’]\s?([0-5]\d)\b(?!\s*(?:€|euro))/g, '$1:$2');

  // «Los martes y jueves» son los martes y los jueves.
  for (let antes = ''; antes !== texto; ) {
    antes = texto;
    texto = texto.replace(
      new RegExp(`\\b(los ${DIA}s?(?:,| y| ni| o)) (?=${DIA})`, 'g'),
      '$1 los ',
    );
  }
  return texto;
}
