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
export type Rango = { desde: string; hasta: string };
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

type Contexto = {
  hoy: string;
  espera?: Espera;
  /** El rato del que se venía hablando y los días que se acaban de proponer. */
  periodo?: Periodo;
  ofrecidas?: string[];
};
type Mencion = { valor: string[]; inicio: number; fin: number };

export function leer(
  mensaje: string,
  { hoy, espera, periodo: hablado, ofrecidas = [] }: Contexto,
): Lectura {
  const original = normalizar(mensaje);
  let resto = original;
  const fechas: Mencion[] = [];
  const horas: Mencion[] = [];
  const lectura: Lectura = { fechas: [], horas: [], descarta: [], telefonoMal: false, resto: '' };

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
  const esElDia = (m: RegExpMatchArray, fecha: string) => apuntar(fechas, m, [fecha]);
  const rara = (texto: string) => {
    lectura.fechaRara ??= texto;
  };

  leerTelefono();
  leerFechasConNumero();
  leerHoras();
  leerFechasConNombre();
  leerPeriodos();

  lectura.fechas = quedarse(original, fechas);
  lectura.horas = quedarse(original, horas);
  const nombradas = [...fechas, ...horas].flatMap((mencion) => mencion.valor);
  const queridas = [...lectura.fechas, ...lectura.horas];
  lectura.descarta = nombradas.filter((una) => !queridas.includes(una));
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
    if (espera === 'dia') cada('^(\\d{1,2})[.!]?$', (m) => soloDia(m, undefined, Number(m[1])));
  }

  function leerHoras(): void {
    /** Si dice «por la tarde» en otro punto del mensaje, también vale para la hora. */
    const deTarde = /\b(?:por|de|a|esta) (?:la )?(?:tarde|noche)\b|\bmanana (?:tarde|noche)\b/;
    const deManana = /\b(?:por|a|en) la manana\b/;

    const posibles = (h: number, minutos: number, detras?: string): string[] => {
      let tarde: boolean | undefined;
      if (detras) tarde = !['manana', 'a'].includes(detras);
      else if (deTarde.test(original)) tarde = true;
      else if (deManana.test(original)) tarde = false;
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
      const rango = lectura.rango ?? { desde: '00:00', hasta: '24:00' };
      if (limite?.[1]) lectura.rango = { ...rango, desde: elegida };
      else if (limite?.[2]) lectura.rango = { ...rango, hasta: elegida };
      else apuntar(horas, m, valores);
      return true;
    };

    const CIFRAS = '(\\d{1,2})(?::(\\d{2}))?';
    cada(
      `\\b(?:de|entre)\\s+(?:las\\s+)?${CIFRAS}\\s+(?:a|y)\\s+(?:las\\s+)?${CIFRAS}\\b(?!\\s*(?:min|euro|€|dia))`,
      (m) => {
        const limite = (h: string | undefined, minutos: string | undefined) =>
          Number(h) < 24 ? deDia(posibles(Number(h), Number(minutos ?? 0))) : undefined;
        const desde = limite(m[1], m[2]);
        const hasta = limite(m[3], m[4]);
        if (!desde || !hasta || desde >= hasta) return false;
        lectura.rango = { desde, hasta };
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
    if (espera === 'hora') cada(`(?<=^(?:[a-z]+ )?)${HORA}[.!]?$`, conNombre);
  }

  function leerFechasConNombre(): void {
    // «Mañana» es un día y «por la mañana» un rato: el rato se tacha antes.
    const franja = (cual: string | undefined) => {
      lectura.rango ??= FRANJAS[cual ?? ''];
    };
    cada('\\bpasado manana\\b', (m) => esElDia(m, sumarDias(hoy, 2)));
    cada('\\besta (manana|tarde|noche)\\b', (m) => {
      franja(m[1]);
      esElDia(m, hoy);
    });
    cada('\\b(primera|ultima) hora(?: de la (manana|tarde))?\\b', (m) => {
      lectura.elige = m[1] === 'primera' ? 'primera' : 'ultima';
      franja(m[2]);
    });
    cada('\\b(?:(?:por|de|a|en) )?(?:las?|una|de) (manana|tarde|noche)s?\\b', (m) => franja(m[1]));
    cada('\\bmanana (tarde|noche)\\b', (m) => {
      franja(m[1]);
      esElDia(m, sumarDias(hoy, 1));
    });
    cada('\\b(?:al? )?mediodia\\b', () => franja('mediodia'));
    cada('\\bdespues de comer\\b', () => franja('tarde'));
    cada('\\bhoy\\b', (m) => esElDia(m, hoy));
    cada('\\bmanana\\b', (m) => esElDia(m, sumarDias(hoy, 1)));

    const SEMANA = '(?:la )?(?:semana que viene|proxima semana|semana proxima|semana siguiente)';
    const lunes = sumarDias(hoy, 7 - diaSemana(hoy));
    const enSemana = (m: RegExpMatchArray) => esElDia(m, sumarDias(lunes, indiceDia(m[1] ?? '')));
    cada(`\\b${DIA} (?:de )?${SEMANA}\\b`, enSemana);
    cada(`\\b${SEMANA},? (?:(?:el|al) )?${DIA}\\b`, enSemana);
    cada(`\\b${SEMANA}\\b`, () => {
      lectura.periodo = { desde: lunes, hasta: sumarDias(lunes, 6) };
    });
    // Si se hablaba de la semana que viene, «el martes» es el de esa semana.
    const desde = lectura.periodo?.desde ?? hablado?.desde ?? hoy;
    const origen = desde > hoy ? sumarDias(desde, -1) : hoy;
    // «Los lunes» es una costumbre, no un día. «El lunes», dicho en lunes, es el siguiente.
    cada(`(?<!\\blos )\\b${DIA}\\b`, (m) => {
      const ofrecida = ofrecidas.find((fecha) => diaSemana(fecha) === indiceDia(m[1] ?? ''));
      if (ofrecida) return esElDia(m, ofrecida);
      const faltan = (indiceDia(m[1] ?? '') - diaSemana(origen) + 7) % 7 || 7;
      esElDia(m, sumarDias(origen, faltan));
    });
  }

  function leerPeriodos(): void {
    const domingo = sumarDias(hoy, 6 - diaSemana(hoy));
    const periodo = (desde: string, hasta: string) => {
      lectura.periodo ??= { desde: desde < hoy ? hoy : desde, hasta };
    };
    const mesEntero = (mes: number) => {
      const [ano = 0, actual = 0] = hoy.split('-').map(Number);
      const suAno = mes < actual ? ano + 1 : ano;
      const primero = crearFecha(suAno, mes, 1) ?? hoy;
      const siguiente = crearFecha(mes === 12 ? suAno + 1 : suAno, (mes % 12) + 1, 1) ?? hoy;
      periodo(primero, sumarDias(siguiente, -1));
    };
    cada('\\besta semana\\b', () => periodo(hoy, domingo));
    cada('\\b(?:fin de semana|finde)\\b', () => periodo(sumarDias(domingo, -1), domingo));
    cada('\\bmes que viene\\b', () => mesEntero((Number(hoy.slice(5, 7)) % 12) + 1));
    cada(`\\b(?:en|para|(?:principios|mediados|finales) de) ${MES}\\b`, (m) =>
      mesEntero(numeroMes(m[1] ?? '')),
    );
    cada(
      '\\b(?:cuanto antes|lo antes posible|primer hueco|cualquier dia|cuando (?:podais|pueda|puedan|tengais|tengan|sea|haya))\\b',
      () => periodo(hoy, sumarDias(hoy, 60)),
    );
    if (espera === 'hora' || espera === 'dia') {
      cada('\\b(?:me da igual|cualquiera|la que sea|a cualquier hora|la primera)\\b', () => {
        if (espera === 'dia') lectura.cualquierDia = true;
        lectura.elige = 'primera';
      });
    }
  }
}

/** Descarta lo que se nombra para decir que no: «el lunes no puedo», «en vez del martes». */
function quedarse(texto: string, menciones: Mencion[]): string[] {
  const queridas = menciones
    .sort((a, b) => a.inicio - b.inicio)
    .filter(({ inicio, fin }) => {
      const negadoDespues =
        /^(?: (?:por|a|de) [^,.;]{0,18})?,? (?:ya )?(?:no (?:puedo|podre|me|nos|va|viene|quiero|estoy)\b|no(?=$|[,.;])|imposible)/;
      const negadoAntes =
        /\b(?:en vez del?|en lugar del?|no (?:puedo|podre|quiero|me va(?: bien)?|me viene(?: bien)?)|menos|excepto)(?: (?:a|para|por))?(?: (?:el|la|las|los))?\s*$/;
      return !negadoDespues.test(texto.slice(fin)) && !negadoAntes.test(texto.slice(0, inicio));
    });
  const elegidas = queridas.filter((mencion, i) => {
    // «El martes, no, mejor el jueves»; «cambia el lunes por el martes».
    const siguiente = queridas[i + 1];
    if (!siguiente) return true;
    const entre = texto.slice(mencion.fin, siguiente.inicio);
    return !/\b(?:mejor|sino|perdon|digo|al final|no)\b|^ por (?:el|las?)? ?$/.test(entre);
  });
  return [...new Set(elegidas.flatMap((mencion) => mencion.valor))];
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
