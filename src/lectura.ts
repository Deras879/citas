import { DIAS } from './ficha.ts';
import { aHora } from './horas.ts';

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
  telefono?: string;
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

const MESES =
  'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(
    ' ',
  );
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
};

/** Lo que queda cuando ese rato no vale: «por la tarde no puedo». */
const CONTRARIAS: Record<string, Rango> = {
  manana: { desde: '14:00', hasta: '24:00' },
  mediodia: { desde: '00:00', hasta: '24:00', salvo: { desde: '12:00', hasta: '15:30' } },
  tarde: { desde: '00:00', hasta: '14:00' },
  noche: { desde: '00:00', hasta: '20:00' },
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

/** Se admiten los tropiezos más corrientes: «juebes», «biernes», «miercole». */
const DIA = '(lunes|martes|miercoles?|jue[vb]es|[vb]iernes|sa[vb]ado|domingo)';
const indiceDia = (palabra: string) =>
  DIAS.findIndex((dia) => dia.slice(0, 2) === palabra.replace(/^b/, 'v').slice(0, 2));
const MES = `(${MESES.join('|')}|setiembre)`;
const numeroMes = (palabra: string) => (palabra === 'setiembre' ? 9 : MESES.indexOf(palabra) + 1);

const NUM = `(\\d{1,2}|${NUMEROS.slice(1).join('|')})`;
function numero(palabra: string): number {
  if (/^\d/.test(palabra)) return Number(palabra);
  return palabra === 'un' ? 1 : NUMEROS.indexOf(palabra);
}
const Y_MEDIA = '(?:\\s+(y|menos)\\s+(media|cuarto|cinco|diez|veinte|veinticinco)\\b)?';
/** «de la tarde», «h», «pm»: lo que puede ir detrás de una hora. */
const DETRAS =
  '(?:\\s*(?:h|hs|horas)\\b)?(?:\\s+en punto)?(?:,?\\s+(?:de|por|a)\\s+la\\s+(manana|tarde|noche)\\b|\\s+del\\s+(mediodia)\\b|\\s*([ap])\\.?m\\b\\.?)?';
/** Detrás de «el lunes 5» o «el 5», delata que el número no era un día del mes. */
const NO_ES_DIA =
  '(?!\\s*(?:[:.]\\d|h\\b|horas|[ap]\\.?m\\b|(?:y|menos) (?:media|cuarto|cinco|diez|veinte)|de la (?:manana|tarde|noche)|en punto|euros?|€|%|minutos|bicis?))';
/** Lo que puede seguir a «las dos» cuando es una hora: evita leer una en «las dos ruedas». */
const TRAS_HORA =
  '(?=\\s*(?:$|[^\\s\\p{L}\\p{N}]|(?:y|o|u|a|de|del|el|en|para|por|manana|hoy|pasado|esta|este|mejor|si|pero|no|gracias|vale|estaria|me|va|puede|puedo|libre|soy|con|que)\\b|lunes|martes|miercoles|jueves|viernes|sabado))';

const NO_PUEDE =
  '(?:no|tampoco) (?:puedo|podre|podria|quiero|estoy|llego|salgo|(?:me |nos )?(?:va|viene))(?: bien)?(?: (?:ir|venir|llegar|pasar(?:me)?))?';
/** Detrás de un día, una hora o un rato, dice que no vale. */
const NO_VALE =
  /^,? (?:ya |pues |es que )?(?:no (?:puedo|podre|podria|nos|va|viene|quiero|estoy|llego|salgo|tengo|creo)\b|no me (?!importa)|tampoco\b|(?:me |nos )?(?:es |va a ser )?imposible\b|(?:me |nos )(?:va|viene) (?:muy |bastante )?(?:mal|fatal)\b|trabajo\b|estoy (?:fuera|trabajando)\b|no(?=$|[,.;]))/;
/** Delante, lo mismo. */
const SALVO = `(?:${NO_PUEDE}|en vez del?|en lugar del?|menos|excepto|salvo|tampoco|ni|que no sean?|evit\\p{L}+|quit\\p{L}+)`;

/** «Cámbiame del jueves al viernes» deja el segundo; sin el verbo podría ser un intervalo. */
const PASA_DE_UNO_A_OTRO = /\b(?:cambi|muev|mover|pas[ae]|pon)\p{L}*\b/u;

type Contexto = {
  hoy: string;
  espera?: Espera;
  /** El rato del que se venía hablando y los días que se acaban de proponer. */
  periodo?: Periodo;
  ofrecidas?: string[];
  /** El día y la hora que la cita ya tiene: «de las 10 a las 12» la cambia si era a las 10. */
  elegidas?: string[];
};
type Mencion = {
  valor: string[];
  inicio: number;
  fin: number;
  /** Si solo dijo el nombre del día, cuál es: rechazarlo vale para todas las semanas. */
  dia?: number;
};

export function leer(
  mensaje: string,
  { hoy, espera, periodo: hablado, ofrecidas = [], elegidas = [] }: Contexto,
): Lectura {
  const original = normalizar(mensaje);
  let resto = original;
  const fechas: Mencion[] = [];
  const horas: Mencion[] = [];
  const lectura: Lectura = {
    fechas: [],
    horas: [],
    descarta: [],
    rechaza: [],
    rechazaDias: [],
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
    new RegExp(`\\b${loQueNiega}\\s*$`).test(original.slice(0, inicio));
  const negadoDespues = (fin: number) => NO_VALE.test(original.slice(fin));

  // «Ninguna de las dos» no son las dos en punto.
  cada('\\bningun[oa]? de (?:las|los|ell[ao]s)(?: \\p{L}+)?', () => true);
  leerTelefono();
  leerOrdinales();
  leerFechasConNumero();
  leerHoras();
  leerFechasConNombre();
  leerPeriodos();

  const dias = quedarse(original, fechas, elegidas);
  const momentos = quedarse(original, horas, elegidas);
  lectura.fechas = dias.quedan;
  lectura.horas = momentos.quedan;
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
  lectura.resto = resto.replaceAll('·', ' ').replace(/\s+/g, ' ').trim();
  return lectura;

  function leerTelefono(): void {
    const guardar = (m: RegExpMatchArray) => {
      const limpio = m[0].replace(/[\s().-]/g, '').replace(/^00/, '+');
      if (!/^\+?\d{9,15}$/.test(limpio)) return false;
      lectura.telefono = limpio;
      return true;
    };
    // Primero como se agrupa en España, para no tragarse la hora en «a las 10 600 000 001».
    const PREFIJO = '(?<![\\d+])(?:(?:\\+|00)\\d{1,3}[\\s.-]?)?';
    cada(`${PREFIJO}\\d{3}(?:[\\s.-]?\\d{3}){2}(?!\\d)`, guardar);
    cada(`${PREFIJO}\\d{3}(?:[\\s.-]?\\d{2}){3}(?!\\d)`, guardar);
    cada(`${PREFIJO}\\d{2}[\\s.-]\\d{3}(?:[\\s.-]?\\d{2}){2}(?!\\d)`, guardar);
    cada('(?<![\\d+])\\+?\\d{9,15}(?!\\d)', guardar);
    cada('(?<![\\d+])(?:\\+|\\()?\\d{2,4}\\)?(?:[\\s-]\\d{3,4}){2,3}(?!\\d)', guardar);
    if (lectura.telefono) return;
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
      negadoAntes(inicio, `${SALVO}(?: ningun dia)?(?: (?:de|en|para))?`);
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
    cada('^(?:el|para el|mejor el) (primero|segundo|tercero|ultimo)\\b', (m) => {
      const n = ['primero', 'segundo', 'tercero'].indexOf(m[1] ?? '');
      const fecha = ofrecidas.at(n);
      if (!fecha) return false;
      esElDia(m, fecha);
      return true;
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
      if (detras) tarde = !['manana', 'a'].includes(detras);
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
        /\b(?:(a partir de|despues de|desde|mas tarde de)|(hasta|antes de))(?: las?)?\s*$/,
      );
      if (!limite) {
        apuntar(horas, m, valores);
        return true;
      }
      // «No puedo antes de las 6» y «hasta las 6 no puedo» son «a partir de las 6».
      const corto = /^(?:antes|despues)/.test(limite[0]) ? `(?:no|${NO_PUEDE})` : NO_PUEDE;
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
          negadoAntes(m.index ?? 0) || negadoDespues(fin)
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
    const HORA = `${NUM}\\b${Y_MEDIA}${DETRAS}`;
    cada(`(?<=\\blas? )${HORA}${TRAS_HORA}`, conNombre);
    // «A las 10 quiero…»: con la preposición y en cifras no hay duda.
    cada(`(?<=\\b(?:a|sobre|hacia|para|desde|hasta) las )(?=\\d)${HORA}`, conNombre);
    cada(`\\b(?=\\S+ (?:y|menos) (?:media|cuarto))${HORA}`, conNombre);
    cada(
      `(?<![\\d/.,:])\\b${NUM}\\s*(?:h\\b|de la (manana|tarde|noche)\\b|([ap])\\.?m\\b)`,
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
        negadoAntes(inicio) ||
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
    cada('\\bpasado manana\\b', (m) => esElDia(m, sumarDias(hoy, 2)));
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
    cada('\\b(?:al? )?mediodia\\b', (m) => franja(m, 'mediodia'));
    cada('\\bdespues de comer\\b', (m) => franja(m, 'tarde'));
    cada('\\bhoy\\b', (m) => esElDia(m, hoy));
    cada('\\bmanana\\b', (m) => esElDia(m, sumarDias(hoy, 1)));

    const SEMANA = '(?:la )?(?:semana que viene|proxima semana|semana proxima|semana siguiente)';
    const lunes = sumarDias(hoy, 7 - diaSemana(hoy));
    const enSemana = (m: RegExpMatchArray) => esElDia(m, sumarDias(lunes, indiceDia(m[1] ?? '')));
    cada(`\\b${DIA} (?:de )?${SEMANA}\\b`, enSemana);
    cada(`\\b${SEMANA},? (?:(?:el|al) )?${DIA}\\b`, enSemana);
    cada(`\\b${SEMANA}\\b`, (m) => hablaDe(m, { desde: lunes, hasta: sumarDias(lunes, 6) }));
    cada('\\b(?:el )?(?:mes que viene|proximo mes)\\b', (m) =>
      hablaDe(m, mesDe((Number(hoy.slice(5, 7)) % 12) + 1)),
    );
    cada(`\\b(principios|mediados|finales) de ${MES}\\b`, (m) => {
      const { desde, hasta } = mesDe(numeroMes(m[2] ?? ''));
      if (m[1] === 'principios') hablaDe(m, { desde, hasta: sumarDias(desde, 9) });
      else if (m[1] === 'mediados')
        hablaDe(m, { desde: sumarDias(desde, 10), hasta: sumarDias(desde, 19) });
      else hablaDe(m, { desde: sumarDias(desde, 20), hasta });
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
      if (!NO_VALE.test(detras) && !new RegExp(`\\b${SALVO} (?:\\p{L}+ )?$`, 'u').test(delante))
        return false;
      lectura.rechazaDias.push(indiceDia(m[1] ?? ''));
      return true;
    });
  }

  function leerPeriodos(): void {
    const domingo = sumarDias(hoy, 6 - diaSemana(hoy));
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

/** «…no puedo, a las 12 sí»: detrás del «no» hay otra hora, así que el «no» era de la primera. */
function sigueConOtraHora(detras: string): boolean {
  return (
    NO_VALE.test(detras) &&
    /^[^.;]*?\b(?:no|tampoco|imposible|mal|fatal)\b.*?\b(?:a las? \S|por la (?:manana|tarde|noche)|al? mediodia|a partir de|despues de las|antes de las)/.test(
      detras,
    )
  );
}

/** Separa lo que se quiere de lo que se nombra para decir que no: «el lunes no puedo». */
function quedarse(
  texto: string,
  menciones: Mencion[],
  elegidas: string[],
): { quedan: string[]; negadas: Mencion[] } {
  const enOrden = [...menciones].sort((a, b) => a.inicio - b.inicio);
  const HORA =
    '(?:a|sobre) las? \\S+(?: (?:y|menos) (?:media|cuarto))?(?: de la (?:manana|tarde|noche))?';
  const UN_DIA = `(?:(?:el|este) )?(?:${DIA}|hoy|manana|\\d{1,2})`;
  const delante = new RegExp(`\\b${SALVO}(?: (?:a|para|por|de))?(?: (?:el|la|las|los))?\\s*$`, 'u');
  const delanteConDia = new RegExp(`\\b${NO_PUEDE} ${UN_DIA} (?:a|sobre) las? $`);
  const esDia = (mencion: Mencion) => mencion.valor.some((una) => una.includes('-'));

  const niega = (mencion: Mencion, i: number): boolean => {
    const { inicio, fin } = mencion;
    const antes = texto.slice(0, inicio);
    const detras = texto.slice(fin);
    if (/^,? (?:si|sin problema|perfecto|bien)\b(?! no\b)/.test(detras)) return false;
    // «Mañana a las 10 no puedo» habla de la hora, salvo que después proponga otro día.
    const conHora = detras.match(new RegExp(`^,? ${HORA}(?=,? |$)`))?.[0];
    if (esDia(mencion) && conHora) {
      const niegaLaHora = NO_VALE.test(detras.slice(conHora.length)) || delante.test(antes);
      return niegaLaHora && enOrden.slice(i + 1).some((otra) => esDia(otra));
    }
    if (delante.test(antes) || (!esDia(mencion) && delanteConDia.test(antes))) return true;
    // «El jueves no puedo antes de las 6» no descarta el jueves, sino esas horas.
    const niegaOtraCosa =
      /^,?[^,.;]*?\b(?:no|tampoco) (?:[^\s,.;]+ ){1,4}?(?:antes de|despues de|hasta|a partir de|desde las|entre|(?:por|de) la (?:manana|tarde|noche)|de (?:las )?\d|a las?) /;
    if (NO_VALE.test(detras)) return !niegaOtraCosa.test(`${detras} `);
    const rato = detras.match(/^ (?:por|de) la (?:manana|tarde|noche)/)?.[0];
    if (!rato || !NO_VALE.test(detras.slice(rato.length))) return false;
    return !sigueConOtraHora(detras.slice(rato.length)) || enOrden.slice(i + 1).some(esDia);
  };

  const negada = enOrden.map(niega);
  /** Lo que une dos menciones de una misma lista: «ni el lunes ni el martes». */
  const entre = (i: number) =>
    texto
      .slice(enOrden[i]?.fin ?? 0, enOrden[i + 1]?.inicio ?? 0)
      .replace(/ (?:el|las?|a las?)(?= $)/, '');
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
    if (negada[i] && !negada[i + 1] && !quiereSi(i + 1) && (/^ (?:y|ni) $/.test(une) || coma)) {
      negada[i + 1] = Boolean(porDelante[i]);
      porDelante[i + 1] = Boolean(porDelante[i]);
    }
  }

  const queridas = enOrden.filter((_, i) => !negada[i]);
  const definitivas = queridas.filter((mencion, i) => {
    // «El martes, no, mejor el jueves»; «cambia el lunes por el martes».
    const siguiente = queridas[i + 1];
    if (!siguiente) return true;
    const enMedio = texto.slice(mencion.fin, siguiente.inicio);
    // «Cámbiala del jueves al viernes». La mención de un día con número ya incluye el «al».
    const antes = texto.slice(0, mencion.inicio);
    const hacia = `${enMedio}${texto.slice(siguiente.inicio).match(/^al /)?.[0] ?? ''}`;
    const cambia =
      PASA_DE_UNO_A_OTRO.test(antes) ||
      (/\bdel?(?: las?)? $/.test(antes) && mencion.valor.some((una) => elegidas.includes(una)));
    if (cambia && /^(?:(?!\b[yo]\b)[^,.;])* (?:al|a|para)(?: (?:el|las?))? $/.test(hacia))
      return false;
    return !/\b(?:mejor|sino|perdon|digo|al final|no)\b|^ por (?:el|las?)? ?$/.test(enMedio);
  });
  return {
    quedan: [...new Set(definitivas.flatMap((mencion) => mencion.valor))],
    // «En vez del martes» cambia el martes por otro, pero no dice que no pueda.
    negadas: enOrden.filter(
      ({ inicio }, i) =>
        negada[i] && !/\ben (?:vez|lugar) del?(?: a)?(?: las?)? $/.test(texto.slice(0, inicio)),
    ),
  };
}

const SI_CLARO =
  /\b(?:si|sip|vale|ok|okey|okay|oki|perfecto|correcto|exacto|confirm(?:o|ado|ada|a|ar|amos|ala|alo)|adelante|claro|dale|venga|genial|estupendo|hazlo|reserva(?:la|lo|mela|melo|r|rla)?|apunta(?:la|lo|mela|melo)|de acuerdo|eso es|por supuesto|esta bien|todo bien|me parece bien|asi es)\b|^(?:muy )?bien\b|👍/;
const ACOMPANAN = new Set(
  'si sip ahora vale ok okey okay oki perfecto correcto exacto confirmo confirmado confirmada confirma confirmar confirmamos confirmala confirmalo adelante claro dale venga genial estupendo hazlo reserva reservala reservalo reservamela reservamelo reservar reservarla apuntala apuntalo apuntamela apuntamelo de acuerdo eso es por supuesto esta bien todo me parece asi favor porfa porfavor gracias muchas mil la lo pues bueno muy que ya mismo ahi nos vemos entonces va viene tal cual cita quiero hola buenas senor senora los datos son correctos estan'.split(
    ' ',
  ),
);

/**
 * Un «sí» sin nada más. Lo decide esta función y no el modelo: si el mensaje trae una palabra
 * que no se espera, una pregunta o un «no», no vale para reservar.
 */
export function esSi(mensaje: string): boolean {
  const texto = normalizar(mensaje).replace(/\bsi+\b/g, 'si');
  if (/[?¿]/.test(texto) || !SI_CLARO.test(texto)) return false;
  return palabrasDe(texto).every((palabra) => ACOMPANAN.has(palabra));
}
