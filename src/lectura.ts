import {
  DIA,
  ENTRA,
  elegirEntre,
  type Mencion,
  NO_PUEDE,
  NO_VALE,
  OCUPADO,
  PASA_DE_UNO_A_OTRO,
  SALE,
  SALVO,
  sigueConOtraHora,
} from './elegir.ts';
import { DIAS } from './ficha.ts';
import { aHora, aMinutos } from './horas.ts';
import { DIAS_SENALADOS, EPOCAS, MES, MESES, reescribir } from './reescribir.ts';

/**
 * Saca de un mensaje lo que no se le puede confiar al modelo: días, horas, teléfonos y el «sí».
 * Trabaja sobre el texto en minúsculas y sin acentos.
 */
export type Lectura = {
  /** Días que nombra, sin repetir. Con más de uno hay que preguntar cuál. */
  fechas: string[];
  /** Una fecha que no existe («31 de febrero») o que se contradice («martes 4», si es lunes). */
  fechaRara?: string;
  /** «La semana que viene», «en febrero», «cuanto antes». */
  periodo?: Periodo;
  /** Horas posibles. «A las 5» son dos, 05:00 y 17:00: decide cuál vale quien sabe el horario. */
  horas: string[];
  /** La ha escrito con sus minutos, «8:00», como las escribe el bot. */
  conMinutos: boolean;
  /** Días y horas que nombra para decir que no le valen: «el lunes no puedo». */
  descarta: string[];
  /** De lo descartado, lo que rechaza: no hay que volver a ofrecerlo. */
  rechaza: string[];
  /** Días de la semana que rechaza en general (0 es lunes): «cualquiera menos el lunes». */
  rechazaDias: number[];
  rango?: Rango;
  /** «A primera hora», «la que sea». */
  elige?: 'primera' | 'ultima';
  /** «La primera que tengas», cuando lo que se preguntaba era el día. */
  cualquierDia?: boolean;
  /** «El miércoles, y si no el jueves»: lo que vale si lo primero no puede ser. */
  siNo: string[];
  /** «El día antes», «más tarde»: se ha contado desde la cita que hay. */
  relativa: boolean;
  telefono?: string;
  /** Da más de uno y no se sabe cuál quiere. */
  telefonoDudoso: boolean;
  /** Dice que ese no es el suyo. */
  telefonoNo?: string;
  /** Parece un teléfono, pero le faltan o le sobran cifras. */
  telefonoMal: boolean;
  /** El mensaje sin el teléfono ni las fechas y horas reconocidas. */
  resto: string;
};
export type Periodo = { desde: string; hasta: string };
/** Horas de comienzo que sirven: desde `desde`, incluida, hasta `hasta`, sin incluir. */
export type Rango = {
  desde: string;
  hasta: string;
  /** Un rato de en medio que no vale: «no puedo de 10 a 12». */
  salvo?: { desde: string; hasta: string };
};
/** Lo que se acaba de preguntar. Solo así se entiende un número suelto. */
export type Espera = 'servicio' | 'dia' | 'hora' | 'datos' | 'si' | 'cambio';

/** La lleva pegada un día que es parte de un nombre: «Marta Martes» no habla del martes. */
export const MARCA = 'qq';

const NO_SE_CUANDO = 'No sé qué días son esos exactamente: necesito una fecha.';
const NUMEROS = 'cero una dos tres cuatro cinco seis siete ocho nueve diez once doce'.split(' ');
const MINUTOS: Record<string, number> = {
  media: 30,
  cuarto: 15,
  cinco: 5,
  diez: 10,
  veinte: 20,
  veinticinco: 25,
};
const FRANJAS: Record<string, Rango> = {
  manana: { desde: '00:00', hasta: '14:00' },
  mediodia: { desde: '12:00', hasta: '15:30' },
  tarde: { desde: '14:00', hasta: '24:00' },
  noche: { desde: '20:00', hasta: '24:00' },
  'media manana': { desde: '11:00', hasta: '13:00' },
  'media tarde': { desde: '17:00', hasta: '19:00' },
};

/** Lo que queda cuando ese rato no vale: «por la tarde no puedo». */
const CONTRARIAS: Record<string, Rango> = {
  manana: { desde: '14:00', hasta: '24:00' },
  mediodia: { desde: '00:00', hasta: '24:00', salvo: { desde: '12:00', hasta: '15:30' } },
  tarde: { desde: '00:00', hasta: '14:00' },
  noche: { desde: '00:00', hasta: '20:00' },
  'media manana': { desde: '00:00', hasta: '24:00', salvo: { desde: '11:00', hasta: '13:00' } },
  'media tarde': { desde: '00:00', hasta: '24:00', salvo: { desde: '17:00', hasta: '19:00' } },
};

export function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[\s\p{C}]+/gu, ' ')
    .trim();
}

export const palabrasDe = (texto: string): string[] =>
  normalizar(texto).match(/[\p{L}\p{N}]+/gu) ?? [];

export function sumarDias(fecha: string, dias: number): string {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
}

/** 0 es lunes. */
const diaSemana = (fecha: string) => (new Date(`${fecha}T00:00:00Z`).getUTCDay() + 6) % 7;

/** La fecha en ISO, o nada si no existe. */
function crearFecha(ano: number, mes: number, dia: number): string | undefined {
  const fecha = `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  const instante = Date.parse(`${fecha}T00:00:00Z`);
  if (Number.isNaN(instante)) return undefined;
  return new Date(instante).toISOString().startsWith(fecha) ? fecha : undefined;
}

const escribir = (fecha: string, opciones: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('es-ES', { ...opciones, timeZone: 'UTC' }).format(
    new Date(`${fecha}T00:00:00Z`),
  );

const indiceDia = (palabra: string) =>
  DIAS.findIndex((dia) => dia.slice(0, 2) === palabra.replace(/^b/, 'v').slice(0, 2));
const numeroMes = (palabra: string) => (palabra === 'setiembre' ? 9 : MESES.indexOf(palabra) + 1);

const NUM = `(\\d{1,2}|${NUMEROS.slice(1).join('|')})`;
function numero(palabra: string): number {
  if (/^\d/.test(palabra)) return Number(palabra);
  return palabra === 'un' ? 1 : NUMEROS.indexOf(palabra);
}
const CON_MINUTOS = '\\s+(?:y|menos)\\s+(?:media|cuarto|cinco|diez|veinte|veinticinco)\\b';
/** Si los lleva, no se puede leer la hora sin ellos. */
const Y_MEDIA = `(?:\\s+(y|menos)\\s+(media|cuarto|cinco|diez|veinte|veinticinco)\\b|(?!${CON_MINUTOS}))`;
/** «de la tarde», «h», «pm»: lo que puede ir detrás de una hora. */
const DETRAS =
  '(?:\\s*(?:h|hs|horas)\\b)?(?:\\s+en punto)?(?:,?\\s+(?:de|por|a)\\s+la\\s+(manana|tarde|noche|madrugada)\\b|\\s+del\\s+(mediodia)\\b|\\s*([ap])\\.?m\\b\\.?)?';
/** Detrás de «el lunes 5» o «el 5», delata que el número no era un día del mes. */
const NO_ES_DIA =
  '(?!\\s*(?:[:.]\\d|h\\b|horas|[ap]\\.?m\\b|(?:y|menos) (?:media|cuarto|cinco|diez|veinte)|por ciento|de la (?:manana|tarde|noche)|en punto|euros?|€|%|minutos|bicis?))';
/** Lo que puede seguir a «las dos» cuando es una hora: evita leer una en «las dos ruedas». */
const TRAS_HORA =
  '(?=\\s*(?:$|[^\\s\\p{L}\\p{N}]|(?:y|o|u|a|de|del|el|en|para|por|manana|hoy|pasado|esta|este|mejor|si|pero|no|gracias|vale|estaria|me|va|puede|puedo|libre|soy|con|que)\\b|lunes|martes|miercoles|jueves|viernes|sabado))';

/** Con la preposición delante, «a las once lucía vega» es una hora; «a las dos ruedas», no. */
const NO_ES_HORA =
  '(?!\\s+(?:rued|bici|cubiert|llant|camar|pastill|cosas|person|mujer|hij|amig|citas|veces|semanas|partes|herman|chic|nin|ultim|primer)\\p{L}*)';

type Contexto = {
  hoy: string;
  espera?: Espera;
  /** El rato del que se venía hablando y los días que se acaban de proponer. */
  periodo?: Periodo;
  ofrecidas?: string[];
  /** El día y la hora que la cita ya tiene: «de las 10 a las 12» la cambia si era a las 10. */
  elegidas?: string[];
  /** El día de la cita que ya hizo: «otra al día siguiente» se cuenta desde ahí. */
  anterior?: string;
  /** Las horas que se acaban de enseñar: «la segunda» es de esa lista. */
  horasVistas?: string[];
  /** La hora de la que se hablaba, si no hay ninguna elegida: «más tarde» es más tarde que esa. */
  hablada?: string;
  /** El teléfono que ya había dado. */
  telefono?: string;
};

export function leer(
  mensaje: string,
  {
    hoy,
    espera,
    periodo: hablado,
    ofrecidas = [],
    elegidas = [],
    anterior,
    horasVistas = [],
    hablada,
    telefono,
  }: Contexto,
): Lectura {
  const original = reescribir(normalizar(mensaje), hoy, espera === 'dia');
  let resto = original;
  const fechas: Mencion[] = [];
  const horas: Mencion[] = [];
  const telefonos: Mencion[] = [];
  const lectura: Lectura = {
    fechas: [],
    horas: [],
    descarta: [],
    rechaza: [],
    rechazaDias: [],
    siNo: [],
    conMinutos: false,
    relativa: false,
    telefonoDudoso: false,
    telefonoMal: false,
    resto: '',
  };

  /** Recorre lo que encaja y lo tacha, para que nadie más lo lea, salvo que se devuelva false. */
  const cada = (patron: string, hacer: (m: RegExpMatchArray, antes: string) => unknown) => {
    for (const m of [...resto.matchAll(new RegExp(patron, 'gu'))]) {
      const inicio = m.index ?? 0;
      if (hacer(m, original.slice(0, inicio)) === false) continue;
      const fin = inicio + m[0].length;
      resto = resto.slice(0, inicio) + '·'.repeat(m[0].length) + resto.slice(fin);
    }
  };
  const apuntar = (donde: Mencion[], m: RegExpMatchArray, valor: string[]) => {
    const inicio = m.index ?? 0;
    donde.push({ valor, inicio, fin: inicio + m[0].length });
  };
  const esElDia = (m: RegExpMatchArray, fecha: string, dia?: number) => {
    const inicio = m.index ?? 0;
    fechas.push({ valor: [fecha], inicio, fin: inicio + m[0].length, dia });
  };
  const rara = (texto: string) => {
    lectura.fechaRara ??= texto;
  };

  /** La fecha que la cita ya tiene. «Mejor el martes» es el de esa semana, y «el 19», el de ese mes. */
  const fijada = elegidas.find((una) => una.includes('-'));
  const negadoAntes = (inicio: number, loQueNiega = NO_PUEDE) =>
    new RegExp(`\\b${loQueNiega}\\s*$`, 'u').test(original.slice(0, inicio));
  const negadoDespues = (fin: number) => NO_VALE.test(original.slice(fin));

  // «Ninguna de las dos» no son las dos en punto.
  cada('\\bningun[oa]? de (?:las|los|ell[ao]s)(?: \\p{L}+)?', () => true);
  // «Viernes Santo» no es el próximo viernes.
  cada(`\\b(?:el |la )?${DIAS_SENALADOS}\\b`, () => rara(NO_SE_CUANDO));
  leerTelefono();
  leerOrdinales();
  leerFechasConNumero();
  leerRelativos();
  leerPuestos();
  leerHoras();
  leerMasTarde();
  leerFechasConNombre();
  leerPeriodos();
  leerLimites();
  // «Para Semana Santa»: se sabe que quiere otra fecha, pero no cuál.
  const conEpoca = new RegExp(
    `\\b(?:para|en|por|hasta|antes de|despues de)(?: la| las| el)? ${EPOCAS}(?=$|[^\\p{L} ]| (?:que|si|a|y|me|no|por|soy|con|para|quiero)\\b)`,
    'u',
  );
  if (!fechas.length && !lectura.periodo && conEpoca.test(resto)) {
    rara(NO_SE_CUANDO);
  }

  const dias = elegirEntre(original, fechas, { yaElegidas: elegidas });
  const momentos = elegirEntre(original, horas, { yaElegidas: elegidas });
  lectura.fechas = dias.quedan;
  lectura.horas = momentos.quedan;
  lectura.siNo = [...dias.siNo, ...momentos.siNo];
  const nombradas = [...fechas, ...horas].flatMap((mencion) => mencion.valor);
  const queridas = [...lectura.fechas, ...lectura.horas];
  lectura.descarta = nombradas.filter((una) => !queridas.includes(una));
  const rechazadas = [...dias.negadas, ...momentos.negadas];
  lectura.rechaza = [...lectura.rechaza, ...rechazadas.flatMap((mencion) => mencion.valor)].filter(
    (una) => !queridas.includes(una),
  );
  // «El jueves por la tarde no puedo» no dice nada de los demás jueves.
  lectura.rechazaDias.push(
    ...dias.negadas.flatMap(({ dia, fin }) =>
      dia === undefined || / (?:por|a|de) /.test(original.slice(fin, fin + 5)) ? [] : [dia],
    ),
  );
  // Se le ha pedido el teléfono y hay cifras que no son otra cosa: «123».
  if (espera === 'datos' && !telefonos.length && /\d{3}|(?:\d[ .-]?){5}/.test(resto)) {
    lectura.telefonoMal = true;
  }
  lectura.resto = resto
    .replaceAll('·', ' ')
    .replace(new RegExp(`${MARCA}\\b`, 'g'), '')
    .replace(/\s+/g, ' ')
    .trim();
  return lectura;

  function leerTelefono(): void {
    const guardar = (m: RegExpMatchArray) => {
      const limpio = m[0].replace(/[\s().-]/g, '').replace(/^00/, '+');
      if (!/^\+?\d{9,15}$/.test(limpio)) return false;
      apuntar(telefonos, m, [limpio]);
      return true;
    };
    // Primero como se agrupa en España, para no tragarse la hora en «a las 10 600 000 001».
    const PREFIJO = '(?<![\\d+])(?:(?:\\+|00)\\d{1,3}[\\s.-]?)?';
    cada(`${PREFIJO}\\d{3}(?:[\\s.-]?\\d{3}){2}(?!\\d)`, guardar);
    cada(`${PREFIJO}\\d{3}(?:[\\s.-]?\\d{2}){3}(?!\\d)`, guardar);
    cada(`${PREFIJO}\\d{2}[\\s.-]\\d{3}(?:[\\s.-]?\\d{2}){2}(?!\\d)`, guardar);
    cada('(?<![\\d+])\\+?\\d{9,15}(?!\\d)', guardar);
    cada('(?<![\\d+])(?:\\+|\\()?\\d{2,4}\\)?(?:[\\s-]\\d{3,4}){2,3}(?!\\d)', guardar);
    // Cifra a cifra («6 0 0 1…») o con grupos raros («60 01 23 457»).
    cada(
      '(?:(?<![\\d+][\\s.-]?)|(?<=(?:(?<!\\d)\\d{1,2}[:h]\\d{2}|\\blas? \\d{1,2}|\\b(?:el|dia) \\d{1,2}|(?:/|\\bdel? )\\d{4})\\s))(?:(?:\\+|00)34[\\s.-]?)?[6-9](?:[\\s.-]?\\d){8}(?![\\s.-]?\\d)',
      guardar,
    );
    const suyos = elegirEntre(original, telefonos, {
      yaElegidas: telefono ? [telefono] : [],
      soloNo: true,
    });
    if (suyos.quedan.length === 1) lectura.telefono = suyos.quedan[0];
    lectura.telefonoDudoso = suyos.quedan.length > 1;
    if (!suyos.quedan.length) lectura.telefonoNo = telefonos[0]?.valor[0];
    if (telefonos.length) return;
    cada('(?<![\\d/.:-])\\+?\\d{3}(?:[\\s.-]?\\d{2,})+(?!\\d|\\s*(?:€|euro))', (m) => {
      if (m[0].replace(/\D/g, '').length < 5 || /^\d{4}-/.test(m[0])) return false;
      lectura.telefonoMal = true;
      return true;
    });
  }

  /** Los días de esa semana (0 es lunes) que hay entre dos fechas, sin los que ya han pasado. */
  function cadaUno(dia: number, { desde, hasta }: Periodo): string[] {
    const dias: string[] = [];
    for (let fecha = desde; fecha <= hasta; fecha = sumarDias(fecha, 1)) {
      if (diaSemana(fecha) === dia && fecha >= hoy) dias.push(fecha);
    }
    return dias;
  }

  /** El periodo del que habla, o los días que descarta: «esta semana no puedo». */
  function hablaDe(m: RegExpMatchArray, { desde, hasta }: Periodo): void {
    const inicio = m.index ?? 0;
    const niega =
      negadoDespues(inicio + m[0].length) ||
      negadoAntes(inicio, `${SALVO}(?: ningun dia)?(?: (?:de|en|para))?(?: (?:la|el))?`);
    if (!niega) {
      lectura.periodo ??= { desde: desde < hoy ? hoy : desde, hasta };
      return;
    }
    for (let fecha = desde; fecha <= hasta; fecha = sumarDias(fecha, 1))
      lectura.rechaza.push(fecha);
  }

  /** El mes entero. Si no se dice el año, el primero que no haya terminado. */
  function mesDe(mes: number, ano?: number): Periodo {
    const [actual = 0, mesActual = 0] = hoy.split('-').map(Number);
    const suAno = ano ?? (mes < mesActual ? actual + 1 : actual);
    const desde = crearFecha(suAno, mes, 1) ?? hoy;
    const siguiente = crearFecha(mes === 12 ? suAno + 1 : suAno, (mes % 12) + 1, 1) ?? hoy;
    return { desde, hasta: sumarDias(siguiente, -1) };
  }

  /** «El primer lunes de marzo», «el último viernes del mes», «la segunda semana de abril». */
  function leerOrdinales(): void {
    const ORDEN = 'primer segundo tercer cuarto quinto'.split(' ');
    const mesActual = Number(hoy.slice(5, 7));
    const queViene = (mesActual % 12) + 1;
    const CUAL = `(${ORDEN.join('|')}|penultimo|ultimo|[1-5](?=er|[ºo°]))(?:er|[ºo°])?`;
    const DEL_MES = `(?:,? (?:del?|en) (?:el mes de )?${MES}(?: (?:del? )?(\\d{4}))?|( del? (?:este )?mes)( que viene| proximo| siguiente)?|( del proximo mes))?`;
    cada(`\\b${CUAL} ${DIA}\\b${DEL_MES}`, (m) => {
      const [, cual = '', dia = '', nombreDelMes, ano, delMes, delQueViene, delProximo] = m;
      if (!nombreDelMes && !delMes && !delProximo) {
        // «El primer lunes que tengáis» es el próximo. Los demás, sin el mes, no se pueden saber.
        if (cual === 'primer') return false;
        rara('No sé de qué mes es ese día.');
        return true;
      }
      const elegir = (mes: number, suAno?: number) => {
        const { desde, hasta } = mesDe(mes, suAno);
        const primero = sumarDias(desde, (indiceDia(dia) - diaSemana(desde) + 7) % 7);
        const todos = [0, 7, 14, 21, 28].map((mas) => sumarDias(primero, mas));
        const suyos = todos.filter((fecha) => fecha <= hasta);
        if (cual === 'ultimo') return suyos.at(-1);
        if (cual === 'penultimo') return suyos.at(-2);
        return suyos[/^\d/.test(cual) ? Number(cual) - 1 : ORDEN.indexOf(cual)];
      };
      let fecha: string | undefined;
      if (nombreDelMes) {
        const mes = numeroMes(nombreDelMes);
        fecha = elegir(mes, ano ? Number(ano) : undefined);
        if (fecha && fecha < hoy && !ano) fecha = elegir(mes, Number(hoy.slice(0, 4)) + 1);
      } else if (delQueViene || delProximo) fecha = elegir(queViene);
      else {
        fecha = elegir(mesActual);
        if (fecha && fecha < hoy) fecha = elegir(queViene);
      }
      if (fecha) esElDia(m, fecha);
      else rara('Esa fecha no existe.');
      return true;
    });

    cada(
      `\\b(primera|segunda|tercera|cuarta|ultima) semana del? (?:${MES}\\b|(?:este )?mes( que viene)?\\b|proximo mes\\b)`,
      (m) => {
        const actual = /(?:del|este) mes$/.test(m[0]);
        const { desde, hasta } = mesDe(m[2] ? numeroMes(m[2]) : actual ? mesActual : queViene);
        const n = ['primera', 'segunda', 'tercera', 'cuarta'].indexOf(m[1] ?? '');
        const inicio = n < 0 ? sumarDias(hasta, -6) : sumarDias(desde, n * 7);
        const fin = sumarDias(inicio, 6);
        if (fin < hoy) rara('Esa semana ya ha pasado.');
        else lectura.periodo = { desde: inicio < hoy ? hoy : inicio, hasta: fin };
      },
    );
  }

  function leerFechasConNumero(): void {
    const [anoActual = 0, mesActual = 0] = hoy.split('-').map(Number);
    /** Si además nombra el día de la semana, tienen que coincidir. */
    const conDia = (m: RegExpMatchArray, dia: string | undefined, fecha: string) => {
      if (!dia || indiceDia(dia) === diaSemana(fecha)) return esElDia(m, fecha);
      const cual = escribir(fecha, { day: 'numeric', month: 'long' });
      rara(`El ${cual} es ${escribir(fecha, { weekday: 'long' })}.`);
    };

    // «De hoy en ocho» es justo dentro de una semana.
    cada(`\\b(?:de )?(hoy|manana|${DIA}) en (ocho|quince)(?: dias)?\\b`, (m) => {
      const palabra = m[1] ?? '';
      const suyo = palabra === 'hoy' ? 0 : (indiceDia(palabra) - diaSemana(hoy) + 7) % 7 || 7;
      const base = sumarDias(hoy, palabra === 'manana' ? 1 : suyo);
      esElDia(m, sumarDias(base, m[3] === 'ocho' ? 7 : 14));
    });

    // «Dentro de dos horas» no es una hora de reloj: se tacha sin apuntar nada.
    cada(
      `\\b(?:dentro de|en)\\s+(?:${NUM}|un|quince) (dia|semana|mes|hora|minuto)(?:e?s)?\\b`,
      (m) => {
        const cuantos = m[1] ? numero(m[1]) : / quince /.test(m[0]) ? 14 : 1;
        const dias = { dia: 1, semana: 7, mes: 30 }[m[2] ?? ''];
        if (dias) esElDia(m, sumarDias(hoy, cuantos * dias));
      },
    );
    cada('\\b(\\d{4})-(\\d{2})-(\\d{2})\\b', (m) => {
      const fecha = crearFecha(Number(m[1]), Number(m[2]), Number(m[3]));
      if (fecha) esElDia(m, fecha);
      else rara('Esa fecha no existe.');
    });

    const diaYMes = (m: RegExpMatchArray, n: number, mes: number) => {
      const ano = m[4];
      let fecha: string | undefined;
      if (ano) fecha = crearFecha(Number(ano.length === 2 ? `20${ano}` : ano), mes, n);
      else {
        fecha = crearFecha(anoActual, mes, n);
        if (!fecha || fecha < hoy) fecha = crearFecha(anoActual + 1, mes, n);
      }
      if (fecha) conDia(m, m[1], fecha);
      else rara('Esa fecha no existe.');
    };
    cada(`(?:\\b${DIA},?\\s+)?\\b(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?\\b`, (m) =>
      diaYMes(m, Number(m[2]), Number(m[3])),
    );
    cada(
      `(?:\\b${DIA},?\\s+)?(?:\\b(?:el|dia)\\s+)*\\b(\\d{1,2}|uno|primero)\\s+(?:del?\\s+)?${MES}\\b(?:\\s+(?:del?\\s+)?(\\d{4})\\b)?`,
      (m) => diaYMes(m, Number(m[2]) || 1, numeroMes(m[3] ?? '')),
    );

    // «El 29 de este mes» es de este, aunque la cita que hay sea de otro.
    cada(
      `(?:\\b${DIA},?\\s+)?(?:\\b(?:el|al|dia)\\s+)*\\b(\\d{1,2}) (?:de(?:l| este| el)?(?: mismo| presente)? mes)(?: actual| en curso)?\\b(?! (?:que|prox|sig))`,
      (m) => {
        const fecha = crearFecha(anoActual, mesActual, Number(m[2]));
        if (!fecha) rara('Esa fecha no existe.');
        else if (fecha < hoy) rara('Ese día ya ha pasado.');
        else conDia(m, m[1], fecha);
      },
    );
    cada(`\\b${DIA} de esta (?:misma )?semana\\b`, (m) => {
      const fecha = sumarDias(hoy, indiceDia(m[1] ?? '') - diaSemana(hoy));
      if (fecha < hoy) rara('Ese día ya ha pasado.');
      else esElDia(m, fecha);
    });

    /** «El 5» es el próximo día 5; «martes 5», el próximo que caiga en martes. */
    const soloDia = (m: RegExpMatchArray, dia: string | undefined, n: number) => {
      const posibles: string[] = [];
      for (let mes = mesActual; mes < mesActual + 12 && posibles.length < 3; mes++) {
        const ano = anoActual + Math.floor((mes - 1) / 12);
        const fecha = crearFecha(ano, ((mes - 1) % 12) + 1, n);
        if (fecha && fecha >= hoy) posibles.push(fecha);
      }
      // Tras proponer el 19 de marzo, o hablar de marzo, «el 19» es ese.
      const [ano = 0, mes = 0] = (fijada ?? '').split('-').map(Number);
      const deEseMes = fijada && crearFecha(ano, mes, n);
      const hablada =
        (deEseMes && deEseMes >= hoy ? deEseMes : undefined) ??
        ofrecidas.find((fecha) => Number(fecha.slice(8)) === n) ??
        posibles.find((fecha) => hablado && fecha >= hablado.desde && fecha <= hablado.hasta);
      if (hablada && !dia) return esElDia(m, hablada);
      const casa = dia && posibles.find((fecha) => diaSemana(fecha) === indiceDia(dia));
      const elegida = casa || posibles[0];
      if (elegida) conDia(m, dia, elegida);
      else rara('Esa fecha no existe.');
    };
    cada(`\\b${DIA},?\\s+(?:(?:el|dia)\\s+)*(\\d{1,2})\\b${NO_ES_DIA}`, (m) =>
      soloDia(m, m[1], Number(m[2])),
    );
    cada(`\\b(?:el|al|del|dia)\\s+(?:dia\\s+)?(\\d{1,2})\\b${NO_ES_DIA}`, (m) =>
      soloDia(m, undefined, Number(m[1])),
    );
    if (espera !== 'dia') return;
    cada('^(\\d{1,2})[.!]?$', (m) => soloDia(m, undefined, Number(m[1])));
    // «El tercero», de los días que se acaban de proponer.
    cada(
      '^(?:el|para el|mejor el) (primero|segundo|tercero|ultimo)\\b|^(?:mejor )?la (segunda|tercera|ultima)\\b(?! semana)',
      (m) => {
        const cual = (m[1] ?? m[2] ?? '').slice(0, 5);
        const n = ['prime', 'segun', 'terce'].indexOf(cual);
        const fecha = ofrecidas.at(n);
        if (!fecha) return false;
        esElDia(m, fecha);
        return true;
      },
    );
    cada('\\bel (?:de(?: en)?|del) medio\\b', (m) => {
      const fecha = ofrecidas[Math.floor((ofrecidas.length - 1) / 2)];
      if (!fecha) return false;
      esElDia(m, fecha);
      return true;
    });
  }

  /** «Al día siguiente», «una hora más tarde»: se cuentan desde lo que la cita ya tiene. */
  function leerRelativos(): void {
    const CUANTOS = `(${NUM.slice(1, -1)}|un|media|quince|treinta)`;
    const cuantos = (palabra = '') =>
      palabra === 'media'
        ? 0.5
        : palabra === 'quince'
          ? 15
          : palabra === 'treinta'
            ? 30
            : numero(palabra);
    const otroDia = (m: RegExpMatchArray, dias: number) => {
      const base = fijada ?? anterior;
      if (!base) return false;
      lectura.relativa = true;
      const fecha = sumarDias(base, dias);
      if (fecha < hoy) rara('Ese día ya ha pasado.');
      else esElDia(m, fecha);
      return true;
    };
    cada(
      '\\b(?:(?:al?|el) dia (?:siguiente|(?:de )?despues|posterior)|al otro dia)\\b(?! del?\\b)',
      (m) => otroDia(m, 1),
    );
    cada('\\b(?:(?:el )?dia (?:(?:de )?antes|anterior|previo)|la vispera)\\b(?! del?\\b)', (m) =>
      otroDia(m, -1),
    );
    cada('\\ba la semana siguiente\\b', (m) => otroDia(m, 7));
    // «El sábado siguiente» es el que viene después de la cita que hay, no el próximo.
    const siguiente = (m: RegExpMatchArray, dia: string, semana: boolean) => {
      const base = fijada ?? anterior;
      if (!base) return false;
      const cual = indiceDia(dia);
      const faltan = (cual - diaSemana(base) + 7) % 7 || 7;
      esElDia(m, sumarDias(base, semana ? cual - diaSemana(base) + 7 : faltan));
      return true;
    };
    cada(`\\b${DIA} (?:de )?(?:a )?la semana siguiente\\b`, (m) => siguiente(m, m[1] ?? '', true));
    cada(`\\b${DIA} (?:siguiente|posterior)\\b`, (m) => siguiente(m, m[1] ?? '', false));
    cada(`\\bsiguiente ${DIA}\\b`, (m) => siguiente(m, m[1] ?? '', false));
    // «No, el lunes no, mejor el siguiente»: el lunes de después; sin nombrar el día, el siguiente.
    cada('\\bel siguiente(?=$|[,.!?])', (m) => {
      const base = fijada ?? anterior;
      const mismoDia = base && new RegExp(`\\b${DIAS[diaSemana(base)]}\\b`).test(original);
      return otroDia(m, mismoDia ? 7 : 1);
    });
    const LUEGO = '(despues|mas tarde|mas adelante|antes|mas temprano|mas pronto)\\b(?! del?\\b)';
    const signo = (palabra = '') => (/^(?:antes|mas temprano|mas pronto)/.test(palabra) ? -1 : 1);
    cada(`\\b${CUANTOS} (dia|semana)s? ${LUEGO}`, (m) =>
      otroDia(m, cuantos(m[1]) * (m[2] === 'dia' ? 1 : 7) * signo(m[3])),
    );
    const suHora = elegidas.find((una) => una.includes(':')) ?? hablada;
    cada(`\\b${CUANTOS} (hora|minuto)s?( y media)? ${LUEGO}`, (m) => {
      if (!suHora) return false;
      const minutos = (cuantos(m[1]) + (m[3] ? 0.5 : 0)) * (m[2] === 'hora' ? 60 : 1);
      const total = aMinutos(suHora) + minutos * signo(m[4]);
      if (total < 0 || total >= 1440) return false;
      lectura.relativa = true;
      apuntar(horas, m, [aHora(total)]);
      return true;
    });
  }

  /** «El 4 lo más tarde posible»: con su día, es la última hora aunque no se haya preguntado cuál. */
  function leerExtremos(): void {
    const POSIBLE =
      '(?: (?:posible|(?:que|como) (?:se )?(?:haya|tengas|tengais|tengan|quede|puedas|podais|puedan|pueda|sea)(?: ser)?(?: posible)?)|(?=$|[ ]*[,.;!?]))';
    cada(
      `\\b(?:(?:a )?(?:lo|la) mas (?:tarde|tardia)${POSIBLE}|cuanto mas tarde(?: sea)?,? mejor|(?:el )?ultimo hueco|(?:al|a) (?:el )?final (?:del dia|de la (?:tarde|manana|jornada)))`,
      (m) => {
        lectura.elige = 'ultima';
        if (/manana$/.test(m[0])) lectura.rango = FRANJAS.manana;
      },
    );
    // Sin decir el día, «lo más pronto posible» es cuanto antes, sea el día que sea.
    const conDia = new RegExp(
      `\\b(?:${DIA}|hoy|manana|(?:el|al|dia) \\d{1,2}|\\d{1,2}/\\d{1,2})\\b`,
    );
    if (!conDia.test(original)) return;
    cada(
      `\\b(?:(?:a )?(?:lo|la) mas (?:pronto|temprano|temprana)${POSIBLE}|cuanto mas (?:pronto|temprano)(?: sea)?,? mejor)`,
      () => {
        lectura.elige = 'primera';
      },
    );
  }

  /** «La segunda», «la más tarde», de las horas que se acaban de enseñar. */
  function leerPuestos(): void {
    leerExtremos();
    if (espera !== 'hora') return;
    const PUESTOS = 'primera segunda tercera cuarta quinta sexta septima octava'.split(' ');
    const elegir = (elige: Lectura['elige']) => {
      lectura.elige = elige;
    };
    // «La última que tengáis» es la última que haya, esté en la lista o no.
    cada(
      '\\b(?:la |lo )?(?:primera|mas (?:pronto|temprano|temprana)|antes)(?= (?:que|posible))(?: que (?:haya|tengas|tengais|tengan|quede|puedas|podais|se pueda|pueda ser)| posible)\\b|\\b(?:cuanto antes|lo antes posible|(?:el )?primer hueco)\\b|\\b(?:la|lo) mas (?:pronto|temprano|temprana)\\b',
      () => elegir('primera'),
    );
    cada(
      '\\b(?:la |lo )?(?:ultima|mas (?:tarde|tardia))(?: que (?:haya|tengas|tengais|tengan|quede|puedas|podais|se pueda|pueda ser)| posible)\\b|\\b(?:la|lo) mas (?:tarde|tardia)\\b',
      () => elegir('ultima'),
    );
    if (!horasVistas.length) return;
    cada(
      `\\bla (penultima|ultima|${PUESTOS.join('|')})\\b(?! (?:hora|semana|vez|cita)\\b)`,
      (m) => {
        const cual = m[1] ?? '';
        const n = cual === 'ultima' ? -1 : cual === 'penultima' ? -2 : PUESTOS.indexOf(cual);
        const hora = horasVistas.at(n);
        if (!hora) return false;
        apuntar(horas, m, [hora]);
        return true;
      },
    );
  }

  /** «Más tarde», «mejor antes», sin decir cuánto. */
  function leerMasTarde(): void {
    if (horas.length || lectura.rango) return;
    // «Luego te digo algo más tarde» no pide otra hora.
    const AVISA =
      /\b(?:digo|dire|aviso|avisare|confirm\w*|llam[oa]\w*|escrib\w*|contest\w*|hablamos|vuelvo|miro|veo|vemos)\b/;
    if (AVISA.test(original)) return;
    const suHora = elegidas.find((una) => una.includes(':')) ?? hablada;
    cada(
      '(?<!\\b(?:cuanto|lo|como|de|dia|muy|no) )\\b(mas tarde|mas temprano|mas pronto|antes|despues)\\b(?! (?:del?|que|te|os|me|posible|a|voy|ire|tengo)\\b)',
      (m) => {
        const inicio = m.index ?? 0;
        // «Que me la traigáis a casa después» no habla de la hora de la cita.
        const delante = original.slice(0, inicio);
        if (
          /\b(?:tra(?:ig|e)|recoj|recog|dej|devolv|devuelv|entreg|llev|pag)\p{L}*\b[^.;?]*$/u.test(
            delante,
          )
        )
          return false;
        const suelto =
          /(?:^|[,.;] |\b(?:mejor|algo|nada|poco|rato|justo|ser|hay|teneis|tienes|tienen|y|o|es|pero|si|no|vale) )$/;
        if (/^(?:antes|despues)$/.test(m[1] ?? '') && !suelto.test(delante)) return false;
        if (negadoAntes(inicio) || negadoDespues(inicio + m[0].length)) return true;
        const luego = /tarde|despues/.test(m[1] ?? '');
        if (suHora) {
          lectura.relativa = true;
          lectura.rango = luego
            ? { desde: aHora(Math.min(aMinutos(suHora) + 1, 1439)), hasta: '24:00' }
            : { desde: '00:00', hasta: suHora };
          return true;
        }
        if (espera !== 'hora' || !m[1]?.startsWith('mas')) return false;
        lectura.rango = FRANJAS[luego ? 'tarde' : 'manana'];
        return true;
      },
    );
  }

  /** «Antes del viernes», «después del 9», «entre el lunes y el miércoles»: un periodo. */
  function leerLimites(): void {
    const enOrden = [...fechas].sort((a, b) => a.inicio - b.inicio);
    const quitar = (mencion: Mencion) => fechas.splice(fechas.indexOf(mencion), 1);
    enOrden.forEach((mencion, i) => {
      const [fecha] = mencion.valor;
      if (!fecha || mencion.valor.length > 1 || !fechas.includes(mencion)) return;
      const antes = original.slice(0, mencion.inicio);
      const otra = enOrden[i + 1];
      if (otra?.valor[0] && /\bentre (?:el )?$/.test(antes)) {
        const [desde = '', hasta = ''] = [fecha, otra.valor[0]].sort();
        if (/^ y (?:el )?$/.test(original.slice(mencion.fin, otra.inicio))) {
          quitar(mencion);
          quitar(otra);
          lectura.periodo = { desde, hasta };
          return;
        }
      }
      const suyo = original.slice(mencion.inicio, mencion.fin).match(/^(?:del|al|el)\b/)?.[0] ?? '';
      const limite = `${antes}${suyo}`.match(
        /\b(?:(antes)|(hasta)|(despues|pasado|mas tarde)|(a partir|desde))(?: del?)?(?: el| al)?\s*$/,
      );
      if (!limite) return;
      const inicio = limite.index ?? 0;
      // «Gracias, ¡hasta mañana!» es una despedida.
      const seDespide =
        limite[2] &&
        espera !== 'dia' &&
        /^(?:[^,.!¡]*[,.!¡] ?)*(?:gracias |vale |pues |bueno )*$/.test(antes.slice(0, inicio)) &&
        /^[.!]*$/.test(original.slice(mencion.fin)) &&
        !/\b(?:cita|puedo|hora|dias?)\b/.test(original);
      quitar(mencion);
      if (seDespide) return;
      const ocupado = negadoAntes(inicio, OCUPADO);
      const niega =
        ocupado || negadoAntes(inicio, `(?:no|${NO_PUEDE})`) || negadoDespues(mencion.fin);
      if (Boolean(limite[1] || limite[2]) === niega) {
        // «Estoy fuera hasta el jueves» cuenta el jueves; «no puedo hasta el jueves», no.
        const pasa = limite[3] || (ocupado && limite[2]);
        const desde = pasa ? sumarDias(fecha, 1) : fecha;
        lectura.periodo = { desde, hasta: sumarDias(desde > hoy ? desde : hoy, 60) };
        return;
      }
      const incluye = limite[2] || limite[3];
      const hasta = incluye ? fecha : sumarDias(fecha, -1);
      if (hasta < hoy) rara('Antes de ese día ya no queda ninguno.');
      else lectura.periodo = { desde: lectura.periodo?.desde ?? hoy, hasta };
    });
  }

  function leerHoras(): void {
    /** Si dice «por la tarde» en otro punto del mensaje, también vale para la hora. */
    const dice = (rato: RegExp) =>
      [...original.matchAll(rato)].some((m) => {
        const inicio = m.index ?? 0;
        return !negadoAntes(inicio) && !negadoDespues(inicio + m[0].length);
      });
    const deTarde = dice(
      /\b(?:por|de|a|esta) (?:la )?(?:tarde|noche)\b|\bmanana (?:tarde|noche)\b/g,
    );
    const deManana = dice(/\b(?:por|a|en) la manana\b/g);

    const posibles = (h: number, minutos: number, detras?: string): string[] => {
      let tarde: boolean | undefined;
      if (detras) tarde = !['manana', 'madrugada', 'a'].includes(detras);
      else if (deTarde) tarde = true;
      else if (deManana) tarde = false;
      const total = h * 60 + minutos;
      let valores = [total, total + 720];
      if (h === 0 || h >= 12 || tarde === false) valores = [total];
      else if (tarde) valores = [total + 720];
      return valores.filter((valor) => valor >= 0 && valor < 1440).map(aHora);
    };
    /** Entre las cinco y las diecisiete, un límite como «a partir de las 5» habla de la tarde. */
    const deDia = (valores: string[]) => valores.find((hora) => hora >= '08:00') ?? valores[0];

    const guardar = (m: RegExpMatchArray, antes: string, valores: string[]): boolean => {
      const elegida = deDia(valores);
      if (!elegida) return false;
      const limite = antes.match(
        new RegExp(
          `\\b(?:(a partir de|despues de|desde|mas tarde de|${SALE})|(hasta|antes de|${ENTRA}))(?: las?)?\\s*$`,
        ),
      );
      if (!limite) {
        apuntar(horas, m, valores);
        return true;
      }
      // «No puedo antes de las 6» y «hasta las 6 no puedo» son «a partir de las 6».
      const corto = /^(?:antes|despues)/.test(limite[0])
        ? `(?:no|${NO_PUEDE}|${OCUPADO})`
        : `(?:${NO_PUEDE}|${OCUPADO})`;
      const alReves =
        negadoAntes(limite.index ?? 0, corto) || negadoDespues((m.index ?? 0) + m[0].length);
      const rango = lectura.rango ?? { desde: '00:00', hasta: '24:00' };
      if (Boolean(limite[1]) !== alReves) lectura.rango = { ...rango, desde: elegida };
      else {
        // Nadie pide acabar antes de las 8 de la mañana: «antes de las 8» habla de la noche.
        const hasta = valores.find((hora) => hora > '08:00') ?? elegida;
        lectura.rango = { ...rango, hasta };
      }
      return true;
    };

    const CIFRAS = '(\\d{1,2})(?::(\\d{2}))?';
    cada(
      `\\b(?:de|entre)\\s+(?:las\\s+)?${CIFRAS}\\s+(a|y)\\s+(?:las\\s+)?${CIFRAS}\\b(?!\\s*(?:min|euro|€|dia))`,
      (m, antes) => {
        const limite = (h: string | undefined, minutos: string | undefined) =>
          Number(h) < 24 ? deDia(posibles(Number(h), Number(minutos ?? 0))) : undefined;
        const desde = limite(m[1], m[2]);
        const hasta = limite(m[4], m[5]);
        if (!desde || !hasta) return false;
        // «Cámbiame de las 10 a las 12» no es un rato: es la hora nueva.
        const deUnaAOtra = PASA_DE_UNO_A_OTRO.test(antes) || elegidas.includes(desde);
        if (m[3] === 'a' && deUnaAOtra) {
          apuntar(horas, m, posibles(Number(m[4]), Number(m[5] ?? 0)));
          return true;
        }
        if (desde >= hasta) return false;
        const fin = (m.index ?? 0) + m[0].length;
        lectura.rango =
          negadoAntes(m.index ?? 0, SALVO) || negadoDespues(fin)
            ? { desde: '00:00', hasta: '24:00', salvo: { desde, hasta } }
            : { desde, hasta };
        return true;
      },
    );
    cada(
      `(?<![\\d:/.,])(\\d{1,2})[:.h](\\d{2})(?!\\d|[.,/]\\d|\\s*(?:€|euro))${DETRAS}`,
      (m, antes) => {
        const [h, minutos] = [Number(m[1]), Number(m[2])];
        if (h > 23 || minutos > 59) return false;
        lectura.conMinutos = true;
        const valores = posibles(h, minutos, m[3] ?? m[4] ?? m[5]);
        // Quien escribe 09:30, con el cero, habla de la mañana.
        return guardar(m, antes, m[1]?.startsWith('0') ? valores.slice(0, 1) : valores);
      },
    );

    const conNombre = (m: RegExpMatchArray, antes: string) => {
      const h = numero(m[1] ?? '');
      if (h < 0 || h > 23) return false;
      const minutos = (MINUTOS[m[3] ?? ''] ?? 0) * (m[2] === 'menos' ? -1 : 1);
      return guardar(m, antes, posibles(h, minutos, m[4] ?? m[5] ?? m[6]));
    };
    const HORA = `${NUM}\\b(?![:.]\\d)${Y_MEDIA}${DETRAS}`;
    cada(`(?<=\\blas? )${HORA}${TRAS_HORA}`, conNombre);
    cada(`(?<=\\b(?:a|sobre|hacia|desde|hasta) las? )${HORA}${NO_ES_HORA}`, conNombre);
    // «A las 10 quiero…»: con la preposición y en cifras no hay duda.
    cada(`(?<=\\b(?:a|sobre|hacia|para|desde|hasta) las )(?=\\d)${HORA}`, conNombre);
    cada(`\\b(?=\\S+ (?:y|menos) (?:media|cuarto))${HORA}`, conNombre);
    cada(`(?<=\\blas? )(?=\\S+${CON_MINUTOS})${HORA}`, conNombre);
    cada(
      `(?<![\\d/.,:])\\b${NUM}\\s*(?:h\\b|de la (manana|tarde|noche|madrugada)\\b|([ap])\\.?m\\b)`,
      (m, antes) => {
        const h = numero(m[1] ?? '');
        return h >= 0 && h <= 23 && guardar(m, antes, posibles(h, 0, m[2] ?? m[3]));
      },
    );
    // «A las 10 u 11».
    cada(`(?<=· [ou] )(?=\\d)${HORA}${TRAS_HORA}`, conNombre);
    if (espera === 'hora') {
      cada(`(?<=^(?:[a-z]+ )?)${HORA}(?=[.!]?$| (?:no|tampoco)\\b)`, conNombre);
    }
  }

  function leerFechasConNombre(): void {
    // «Mañana» es un día y «por la mañana» un rato: el rato se tacha antes.
    const UN_DIA = `(?:${DIA}|hoy|manana|\\d{1,2})`;
    const franja = (m: RegExpMatchArray, cual: string | undefined, delDia = false) => {
      if (!cual) return;
      const inicio = m.index ?? 0;
      const conSuDia = delDia || new RegExp(`${UN_DIA},?\\s*$`).test(original.slice(0, inicio));
      const niega =
        negadoAntes(inicio, SALVO) ||
        negadoAntes(inicio, `${NO_PUEDE} (?:(?:el|este) )?${UN_DIA}`) ||
        negadoDespues(inicio + m[0].length);
      // «El jueves por la tarde no puedo» descarta el jueves: de los demás días no dice nada.
      // Con otra hora detrás («por la mañana sí»), lo que no vale es el rato y no el día.
      if (niega && conSuDia && !sigueConOtraHora(original.slice(inicio + m[0].length))) return;
      const rato = (niega ? CONTRARIAS : FRANJAS)[cual];
      const ya = lectura.rango;
      if (!rato || !ya) {
        lectura.rango = rato;
        return;
      }
      // «Por la mañana, a partir de las 11» son los dos límites a la vez.
      const [, desde = ''] = [ya.desde, rato.desde].sort();
      const [hasta = ''] = [ya.hasta, rato.hasta].sort();
      if (desde < hasta) lectura.rango = { ...rato, ...ya, desde, hasta };
    };
    cada('\\b(?:a |en |por )?(?:la )?(?:media|mitad de(?: la)?) (manana|tarde)\\b', (m) =>
      franja(m, `media ${m[1]}`),
    );
    cada('\\bpasado manana\\b', (m) => esElDia(m, sumarDias(hoy, 2)));
    // «Cita pasado», «pasado a las 10». Ni «el lunes pasado» ni «¿qué ha pasado?».
    cada(
      `(?<!\\b(?:${DIA}|dia|mes|ano|finde|semana|verano|invierno|tiempo|he|has|ha|han|hemos|habia|haya|sido|esta|lo|el|la|del|al|muy) )\\bpasado(?=$|[,.;!?]| (?:a|al|por|sobre|si|no|mejor|soy|para|o|y|tengo|puedo|me)\\b)`,
      (m) => esElDia(m, sumarDias(hoy, 2)),
    );
    cada('\\besta (manana|tarde|noche)\\b', (m) => {
      franja(m, m[1], true);
      esElDia(m, hoy);
    });
    cada('\\b(primera|ultima) hora(?: de la (manana|tarde))?\\b', (m) => {
      lectura.elige = m[1] === 'primera' ? 'primera' : 'ultima';
      franja(m, m[2]);
    });
    cada('\\b(?:(?:por|de|a|en) )?(?:las?|una|de) (manana|tarde|noche)s?\\b', (m) =>
      franja(m, m[1]),
    );
    if (espera === 'hora') cada('^(tarde|noche)[.!]?$', (m) => franja(m, m[1]));
    cada('\\bmanana (tarde|noche)\\b', (m) => {
      franja(m, m[1], true);
      esElDia(m, sumarDias(hoy, 1));
    });
    // «Esta semana, pero solo tardes». Ni «buenas tardes».
    cada('(?<!\\bbuenas )\\b(manana|tarde|noche)s\\b', (m) => franja(m, m[1]));
    cada('\\b(?:a la )?hora de (?:la )?(?:comer|comida)\\b', (m) => franja(m, 'mediodia'));
    cada('\\b(?:al? )?mediodia\\b', (m) => franja(m, 'mediodia'));
    cada('\\bdespues de comer\\b', (m) => franja(m, 'tarde'));
    cada('\\bhoy\\b', (m) => esElDia(m, hoy));
    cada('\\bmanana\\b', (m) => esElDia(m, sumarDias(hoy, 1)));

    const SEMANA = '(?:la )?(?:semana que viene|proxima semana|semana proxima|semana siguiente)';
    const lunes = sumarDias(hoy, 7 - diaSemana(hoy));
    const enSemana = (m: RegExpMatchArray) => esElDia(m, sumarDias(lunes, indiceDia(m[1] ?? '')));
    const PARTE = '(principios|comienzos|inicios|mediados|finales)';
    cada(`\\b${PARTE} del? (?:(?:esta |la )?semana(?! que| prox| sig)|${SEMANA})\\b`, (m) => {
      const suyo = new RegExp(`${SEMANA}$`).test(m[0]) ? lunes : sumarDias(lunes, -7);
      const [primero, ultimo] = m[1] === 'mediados' ? [1, 3] : m[1] === 'finales' ? [3, 6] : [0, 2];
      if (sumarDias(suyo, ultimo) < hoy) rara('Esa parte de la semana ya ha pasado.');
      else hablaDe(m, { desde: sumarDias(suyo, primero), hasta: sumarDias(suyo, ultimo) });
    });
    cada(`\\b${DIA} (?:de )?${SEMANA}\\b`, enSemana);
    cada(`\\b${SEMANA},? (?:(?:el|al) )?${DIA}\\b`, enSemana);
    cada(`\\b${SEMANA}\\b`, (m) => hablaDe(m, { desde: lunes, hasta: sumarDias(lunes, 6) }));
    const parteDelMes = (m: RegExpMatchArray, mes: number) => {
      const { desde, hasta } = mesDe(mes);
      if (m[1] === 'mediados')
        hablaDe(m, { desde: sumarDias(desde, 10), hasta: sumarDias(desde, 19) });
      else if (!m[1] || m[1] === 'finales') hablaDe(m, { desde: sumarDias(desde, 20), hasta });
      else hablaDe(m, { desde, hasta: sumarDias(desde, 9) });
    };
    cada(`\\b(?:${PARTE}|fin) del (?:mes que viene|proximo mes)\\b`, (m) =>
      parteDelMes(m, (Number(hoy.slice(5, 7)) % 12) + 1),
    );
    cada('\\b(?:el )?(?:mes que viene|proximo mes)\\b', (m) =>
      hablaDe(m, mesDe((Number(hoy.slice(5, 7)) % 12) + 1)),
    );
    cada(`\\b${PARTE} del? ${MES}\\b`, (m) => parteDelMes(m, numeroMes(m[2] ?? '')));
    cada(`\\b(?:${PARTE}|fin) del? (?:este )?mes\\b(?! que)`, (m) => {
      const mes = Number(hoy.slice(5, 7));
      const ultimo = m[1] === 'mediados' ? 20 : !m[1] || m[1] === 'finales' ? 31 : 10;
      parteDelMes(m, Number(hoy.slice(8)) > ultimo ? (mes % 12) + 1 : mes);
    });
    cada(`(?:(?<=\\b${DIA} )de|\\ben) ${MES}\\b`, (m) => hablaDe(m, mesDe(numeroMes(m[2] ?? ''))));
    // Si se hablaba de la semana que viene, «el martes» es el de esa semana.
    const desde = hablado?.desde ?? hoy;
    const origen = desde > hoy ? sumarDias(desde, -1) : hoy;
    // «Los lunes» es una costumbre, no un día. «El lunes», dicho en lunes, es el siguiente.
    cada(`(?<!\\blos )\\b${DIA}\\b`, (m) => {
      // «Un lunes de marzo» son todos los de marzo: habrá que preguntar cuál.
      if (lectura.periodo) {
        const suyos = cadaUno(indiceDia(m[1] ?? ''), lectura.periodo);
        if (suyos.length) apuntar(fechas, m, suyos);
        else rara('Ese día ya ha pasado.');
        return;
      }
      const ofrecida = ofrecidas.find((fecha) => diaSemana(fecha) === indiceDia(m[1] ?? ''));
      if (ofrecida) return esElDia(m, ofrecida, indiceDia(m[1] ?? ''));
      const deEsaSemana = fijada && sumarDias(fijada, indiceDia(m[1] ?? '') - diaSemana(fijada));
      const este = /\beste $/.test(original.slice(0, m.index));
      const faltan = (indiceDia(m[1] ?? '') - diaSemana(origen) + 7) % 7 || 7;
      const cerca = deEsaSemana && deEsaSemana > hoy && !este;
      esElDia(m, cerca ? deEsaSemana : sumarDias(origen, faltan), indiceDia(m[1] ?? ''));
    });
    // «Los lunes no puedo»: la costumbre solo cuenta para descartarla.
    cada(`\\blos ${DIA}s?\\b`, (m) => {
      const inicio = m.index ?? 0;
      const cadena = new RegExp(`^(?: (?:y|ni|o)|,)(?: los)? ${DIA}s?\\b`);
      let detras = original.slice(inicio + m[0].length);
      while (cadena.test(detras)) detras = detras.replace(cadena, '');
      const delante = original
        .slice(0, inicio)
        .replace(new RegExp(`(?:los ${DIA}s?(?: (?:y|ni|o)|,) ?)+$`), '');
      const niega = new RegExp(`\\b${SALVO} (?:\\p{L}+ )?$`, 'u').test(delante);
      if (!NO_VALE.test(detras) && !niega) return false;
      lectura.rechazaDias.push(indiceDia(m[1] ?? ''));
      return true;
    });
  }

  function leerPeriodos(): void {
    // «El siguiente», «otro día», tras ver una lista: los que van detrás del último.
    const ultimoVisto = ofrecidas.toSorted().at(-1);
    // Con la lista delante, «cuanto antes» es el primer hueco y no otra lista igual.
    if (espera === 'dia' && ultimoVisto && !fechas.length) {
      cada(
        '\\b(?:cuanto antes|lo antes posible|(?:el )?primer hueco|(?:el|la|lo) (?:que )?antes(?: que)?(?: \\p{L}+)?|(?:el|la|lo) mas (?:proxim|cercan)[oa])(?!\\p{L})|^[¿ ]*(?:hay |teneis |tienes |tienen )?(?:algo |nada )?(?:mas pronto|antes)[ .!?]*$',
        () => {
          lectura.cualquierDia = true;
          lectura.elige = 'primera';
        },
      );
    }
    if (espera === 'dia' && ultimoVisto && !fijada && !fechas.length && !lectura.periodo) {
      cada(
        '\\b(?:(?:el|los|al|a los) (?:dias? )?siguientes?|(?:el|los) (?:dias? )?de despues|otros? dias?|mas dias|mas adelante|(?:el|los) proximos?|mas opciones|(?:hay|teneis|tienes|tienen|queda|quedan) (?:nada |algo |alguno |otros? )?mas)\\b(?! (?:que|semanas?|mes|tarde|temprano|pronto))|^[¿ ]*(?:y )?(?:otr[oa]s?|(?:algo )?mas tarde|despues(?: de es[oa]s)?|es[oa]s no(?: me [a-z ]+)?)[ .!?]*$',
        () => {
          const desde = sumarDias(ultimoVisto, 1);
          lectura.periodo = { desde, hasta: sumarDias(desde, 60) };
        },
      );
    }
    const domingo = sumarDias(hoy, 6 - diaSemana(hoy));
    cada('\\bentre semana\\b', () => {
      lectura.rechazaDias.push(5, 6);
    });
    cada('\\besta semana\\b', (m) => hablaDe(m, { desde: hoy, hasta: domingo }));
    cada('\\b(?:el )?(?:fin de semana|finde)\\b', (m) =>
      hablaDe(m, { desde: sumarDias(domingo, -1), hasta: domingo }),
    );
    cada(`(?:\\bpara|^(?:en|de|el mes de)) ${MES}\\b`, (m) => {
      hablaDe(m, mesDe(numeroMes(m[1] ?? '')));
    });
    cada(
      '\\b(?:cuanto antes|lo antes posible|primer hueco|cualquier dia|cuando (?:podais|pueda|puedan|tengais|tengan|sea|haya))\\b',
      (m) => hablaDe(m, { desde: hoy, hasta: sumarDias(hoy, 60) }),
    );
    if (espera === 'dia') {
      cada('\\b(?:la|lo|el) mas (?:pronto|temprano|temprana)(?: que \\p{L}+| posible)?\\b', () => {
        lectura.cualquierDia = true;
        lectura.elige = 'primera';
      });
    }
    if (espera === 'hora' || espera === 'dia') {
      cada(
        '\\b(?:me da igual|cualquiera|(?:la|el|lo) que sea|a cualquier hora|la primera)\\b',
        () => {
          if (espera === 'dia') lectura.cualquierDia = true;
          lectura.elige = 'primera';
        },
      );
    }
  }
}

/**
 * Lo único que reserva: estas frases enteras, tal cual, con un «gracias» o un «por favor» detrás
 * como mucho. No se juzga ninguna otra: deshacer una cita cuesta más que preguntar, y preguntar
 * otra vez no cuesta nada. Para admitir otra frase hay que escribirla aquí.
 */
const SIES = new Set(
  [
    'si|sip|sii|siii|si si|si claro|si vale|si ok|si perfecto|si correcto|si confirmo|si adelante',
    'si de acuerdo|si por supuesto|si reservala|si reservalo|si esa|ahora si|claro|claro que si',
    'vale|vale si|vale perfecto|vale listo|vale reservala|ok|ok si|ok perfecto|ok reservala|okey|okay',
    'oki|okis|de acuerdo|perfecto|perfecto reservala|correcto|exacto|eso es|asi es|por supuesto',
    'confirmo|lo confirmo|la confirmo|confirmado|confirmala|adelante|reserva|reservala|reservalo',
    'reservamela|reservemela|reservela|bien|muy bien|esta bien|todo bien|todo correcto',
    'asi esta bien',
    'me parece bien|me va bien|me viene bien|por mi bien|genial|estupendo|buenisimo|listo|hecho',
    'venga|venga si|si venga|va|dale|ea|👍|👌|✅',
  ]
    .join('|')
    .split('|')
    .flatMap((si) =>
      ['', ' gracias', ' muchas gracias', ' por favor', ' porfa'].map((fin) => si + fin),
    ),
);

/** Lo que solo confirma detrás de un «sí»: «sí, la quiero». */
const TRAS_SI = new Set(
  'es correcto|esta correcto|esta perfecto|esta todo bien|esta todo correcto|esta todo perfecto|esta todo|todo esta bien|todo esta correcto|todo perfecto|asi|asi esta bien|asi esta perfecto|esta bien asi|los datos son correctos|los datos estan bien|son correctos|la quiero|lo quiero|esa es|esa misma|quiero|me interesa|me encaja|me cuadra|sin problema|todo ok|ok todo|todo en orden|es todo correcto'
    .split('|')
    .flatMap((si) =>
      ['', ' gracias', ' muchas gracias', ' por favor', ' porfa'].map((f) => si + f),
    ),
);

export function esSi(mensaje: string): boolean {
  // «Sí...» duda.
  if (mensaje.includes('..')) return false;
  const texto = normalizar(mensaje)
    .replace(/[.,!¡]|\p{Emoji_Modifier}/gu, ' ')
    .replace(/ +/g, ' ')
    .trim();
  if (SIES.has(texto)) return true;
  // «Sí, todo correcto». Sin tilde ni coma, «si está bien» pone una condición. Y «sí, bien» duda.
  const resto = /^[\s¡]*(?:s[íÍ]+(?!\p{L})|si+\s*[,.!])/iu.test(mensaje)
    ? texto.replace(/^si+ /, '')
    : '';
  return !/^(?:si\b|bien$)/.test(resto) && (SIES.has(resto) || TRAS_SI.has(resto));
}
