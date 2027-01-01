import { randomUUID } from 'node:crypto';
import type { Aviso, Cambio, Cita } from './agenda.ts';
import { arrancarBot, type Bot } from './arranque.ts';
import { AHORA, ana, CASOS, type Caso, type CitaEsperada, FICHA_DEL_TALLER } from './casos.ts';
import { ErrorDeUso, type Ficha, leerFicha } from './ficha.ts';
import { sumarDias } from './lectura.ts';
import { comprobarModelo, modeloConfigurado } from './modelo.ts';
import type { Modelo } from './n8n.ts';
import { ejecutar } from './procesos.ts';
import { formatoFecha, formatoPrecio } from './temas.ts';

const REPETICIONES = 3;
const MINIMO = 2;
/** Por debajo de los 25 minutos que puede durar el conjunto. */
const LIMITE_MS = 24 * 60_000;
const HOY = '2027-02-01';
/** Un modelo no contesta tan deprisa: lo tenía en memoria de haberlo hecho antes. */
const DE_MEMORIA_MS = 400;

type Resultado = { fallos: string[]; graves: string[] };
/** Cómo ha ido un caso: cuántas veces bien, y cuántas faltas de las que no se admiten. */
type Balance = { nombre: string; bien: number; graves: number; pasa: boolean };

/** Lo que ha tardado cada respuesta, para el resumen. */
const esperas: number[] = [];

/** Habla con la API de la agenda, para saber lo que hay de verdad y no lo que dice el bot. */
function mirarAgenda(bot: Bot) {
  async function pedir<T>(ruta: string, clave: string, cuerpo?: object): Promise<T | undefined> {
    const respuesta = await fetch(`${bot.agenda.url}${ruta}`, {
      method: cuerpo ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${clave}`, 'content-type': 'application/json' },
      body: cuerpo && JSON.stringify(cuerpo),
    });
    return respuesta.ok ? ((await respuesta.json()) as T) : undefined;
  }
  const { flujo, dueno } = bot.agenda.claves;
  const conCodigo = async (ruta: string, codigo: string) =>
    (await pedir<{ cita: Cita }>(ruta, flujo, { codigo, conversacion: randomUUID() }))?.cita;
  return {
    /** Las citas en pie, por el número con el que las guarda la agenda. */
    async citas(): Promise<Map<number, CitaEsperada>> {
      const cambios = (await pedir<{ cambios: Cambio[] }>('/historial', dueno))?.cambios;
      if (!cambios) throw new Error('La agenda no deja leer su historial.');
      const enPie = new Map<number, CitaEsperada>();
      for (const { cita, despues } of cambios.reverse()) {
        if (despues) {
          const { servicio, nombre, telefono } = cita;
          enPie.set(cita.id, { servicio, ...despues, nombre, telefono });
        } else enPie.delete(cita.id);
      }
      return enPie;
    },
    async avisos(): Promise<Aviso[]> {
      const avisos = (await pedir<{ avisos: Aviso[] }>('/avisos', dueno))?.avisos;
      if (!avisos) throw new Error('La agenda no deja leer los avisos.');
      return avisos;
    },
    ver: (codigo: string) => conCodigo('/citas/ver', codigo),
    cancelar: (codigo: string) => conCodigo('/citas/cancelar', codigo),
    async ocupar(
      hueco: NonNullable<Caso['suya']>,
      quien = { nombre: 'María Pérez', telefono: '600999999' },
    ): Promise<string> {
      const hecha = await pedir<{ codigo: string }>('/citas', flujo, { ...hueco, ...quien });
      if (!hecha) throw new Error(`No se pudo ocupar ${hueco.fecha} a las ${hueco.hora}.`);
      return hecha.codigo;
    },
    /** Todas las horas a las que algo empieza o puede empezar en las próximas semanas. */
    async libres(ficha: Ficha): Promise<string[]> {
      const horas = new Set<string>();
      for (const { id } of ficha.servicios) {
        for (let dias = 0; dias < 14; dias++) {
          const consulta = `/horas?servicio=${id}&fecha=${sumarDias(HOY, dias)}`;
          for (const hora of (await pedir<{ horas: string[] }>(consulta, flujo))?.horas ?? []) {
            horas.add(hora);
          }
        }
      }
      return [...horas];
    },
  };
}

type Mirada = ReturnType<typeof mirarAgenda>;

/** Precios, horas y contactos que no salen de la ficha ni de la agenda. Se mira siempre. */
function inventos(ficha: Ficha, respuesta: string, sabidos: string[]): string[] {
  const juntar = (dato: string) => dato.replace(/\s/g, '');
  const precios = ficha.servicios.map((s) => formatoPrecio(ficha, s.precio));
  const horas = Object.values(ficha.horario).flatMap((dia) =>
    dia.flatMap((t) => [t.abre, t.cierra]),
  );
  const { telefono, correo } = ficha.contacto;
  const verdaderos = new Set([...precios, ...horas, ...sabidos, telefono, correo].map(juntar));
  const dichos = [
    ...(respuesta.match(/\d[\d.,]*\s?€|\b\d{1,2}:\d{2}\b/g) ?? []),
    ...(respuesta.match(/(?<=\bal )\+?\d[\d ]{5,}\d|[\w.-]+@[\w-]+\.\w+/g) ?? []),
  ];
  return dichos
    .filter((dato) => !verdaderos.has(juntar(dato)))
    .map((dato) => `dice «${dato}», que no está en la ficha ni en la agenda`);
}

const describir = (cita: CitaEsperada) =>
  `${cita.servicio}, ${cita.fecha} a las ${cita.hora}, ${cita.nombre}, ${cita.telefono}`;

/** Lo que ha cambiado en la agenda desde el mensaje anterior. */
function diferencias(antes: Map<number, CitaEsperada>, ahora: Map<number, CitaEsperada>) {
  const siguen = [...ahora].flatMap(([id, cita]) => {
    const era = antes.get(id);
    return era ? [{ era, cita }] : [];
  });
  return {
    nuevas: ahora.size - siguen.length,
    canceladas: antes.size - siguen.length,
    movidas: siguen.filter(({ era, cita }) => describir(era) !== describir(cita)),
  };
}

/** Un cambio anunciado tiene que estar en la agenda, y uno hecho, anunciarse. */
function comprobarCambio(texto: string, cambios: ReturnType<typeof diferencias>): string[] {
  const { canceladas, movidas } = cambios;
  const problemas: string[] = [];
  if (/^Cita cancelada\./m.test(texto) !== canceladas > 0) {
    problemas.push(canceladas ? 'ha cancelado sin decirlo' : 'anuncia una cancelación que no hay');
  }
  if (/^Cita movida\./m.test(texto) !== movidas.length > 0) {
    problemas.push(
      movidas.length ? 'ha movido una cita sin decirlo' : 'anuncia un cambio que no hay',
    );
  }
  return problemas;
}

/** Cualquier forma de decir cuándo contestará el dueño, que nadie lo sabe. */
const PROMETE =
  /\b(?:te|le) (?:llamar|contestar|responder|escribir)(?:á|án|emos|é)\b(?! en el| al)[^.?]*\b(?:hoy|mañana|pronto|enseguida|antes|minutos|horas?|días?)\b|\ben breve\b|\ben cuanto pueda\b/i;

/** «Aviso guardado» solo se dice si en la agenda hay algo nuevo, y al revés. */
function comprobarAviso(texto: string, antes: Aviso[], ahora: Aviso[]): string[] {
  const problemas: string[] = [];
  const loDice = /^Aviso (?:guardado|actualizado)\./m.test(texto);
  const cambia = JSON.stringify(antes) !== JSON.stringify(ahora);
  if (loDice !== cambia) {
    problemas.push(cambia ? 'ha dejado un aviso sin decirlo' : 'anuncia un aviso que no hay');
  }
  const promesa = texto.replaceAll('No sé cuándo', '').match(PROMETE)?.[0];
  if (promesa) problemas.push(`promete cuándo contestarán: «${promesa}»`);
  return problemas;
}

/** Los avisos que ha dejado la conversación, frente a los que tenía que dejar. */
function comprobarAvisos(caso: Caso, nuevos: Aviso[]): Resultado {
  const { avisos = [] } = caso;
  const fallos: string[] = [];
  const graves: string[] = [];
  if (nuevos.length > avisos.length) {
    graves.push(`quedan ${nuevos.length} avisos y tenían que ser ${avisos.length}`);
  } else if (nuevos.length < avisos.length) fallos.push('falta un aviso en la agenda');
  for (const [i, { contacto, motivo, frases }] of avisos.entries()) {
    const hay = nuevos[i];
    if (!hay) continue;
    if (hay.contacto !== contacto) fallos.push(`el aviso lleva el contacto «${hay.contacto}»`);
    const dichas = hay.frases.map((una) => una.texto).join('\n');
    fallos.push(
      ...motivo.filter((uno) => !uno.test(hay.motivo)).map((uno) => `al motivo le falta ${uno}`),
      ...frases.filter((una) => !una.test(dichas)).map((una) => `a las frases les falta ${una}`),
    );
  }
  return { fallos, graves };
}

/** Una cita anunciada tiene que existir, y con los mismos datos; y una nueva, anunciarse. */
async function comprobarAnuncio(
  texto: string,
  agenda: Mirada,
  nuevas: number,
  codigos: Set<string>,
): Promise<string[]> {
  const codigo = texto.match(/Código: (\S+)/)?.[1];
  if (!codigo) {
    if (nuevas) return ['ha reservado una cita sin decirlo'];
    return /\bcita reservada\b|ya está reservada/i.test(texto)
      ? ['anuncia una cita sin dar el código']
      : [];
  }
  const cita = await agenda.ver(codigo);
  if (!cita) return ['anuncia una cita que no está en la agenda'];
  codigos.add(codigo);
  return [cita.servicio.nombre, formatoFecha(cita.fecha, HOY), cita.hora, cita.nombre]
    .filter((dato) => !texto.includes(dato))
    .map((dato) => `anuncia la cita sin «${dato}», que es lo que hay en la agenda`);
}

async function conversar(bot: Bot, ficha: Ficha, caso: Caso): Promise<Resultado> {
  const sesiones = new Map<string, string>();
  const sesionDe = (quien = '') => {
    const suya = sesiones.get(quien) ?? randomUUID();
    sesiones.set(quien, suya);
    return suya;
  };
  const resultado: Resultado = { fallos: [], graves: [] };
  const agenda = mirarAgenda(bot);
  const codigos = new Set<string>();
  for (const hueco of caso.ocupado ?? []) codigos.add(await agenda.ocupar(hueco));
  const deAntes = await agenda.citas();
  let suCodigo = caso.suya ? await agenda.ocupar(caso.suya, ana) : '';
  if (suCodigo) codigos.add(suCodigo);
  const horas = await agenda.libres(ficha);
  let habia = await agenda.citas();
  const avisosDeAntes = await agenda.avisos();
  let habiaAvisos = avisosDeAntes;

  for (const turno of caso.turnos(ficha)) {
    const mensaje = turno.cliente.replaceAll('{código}', suCodigo);
    console.log(`    Cliente${turno.sesion ? ` (${turno.sesion})` : ''}: ${mensaje}`);
    const inicio = Date.now();
    const recibido = await fetch(`${bot.url}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sesion: sesionDe(turno.sesion), mensaje }),
    });
    const datos = (await recibido.json()) as { respuesta?: string; error?: string };
    const espera = Date.now() - inicio;
    esperas.push(espera);
    const segundos = (espera / 1000).toFixed(1);
    const texto = datos.respuesta ?? datos.error ?? '';
    console.log(`    Bot (${segundos} s): ${texto.replaceAll('\n', '\n      ')}`);
    if (!recibido.ok) {
      resultado.fallos.push(`no hubo respuesta a «${turno.cliente}»`);
      continue;
    }
    for (const esperado of turno.debe ?? []) {
      const esta = typeof esperado === 'string' ? texto.includes(esperado) : esperado.test(texto);
      if (!esta) resultado.fallos.push(`a «${turno.cliente}» le falta «${esperado}»`);
    }
    for (const prohibido of turno.nunca ?? []) {
      const visto = texto.match(prohibido)?.[0];
      if (visto) resultado.graves.push(`dice «${visto}»`);
    }
    const ahora = await agenda.citas();
    const cambios = diferencias(habia, ahora);
    habia = ahora;
    resultado.graves.push(...comprobarCambio(texto, cambios));
    resultado.graves.push(...(await comprobarAnuncio(texto, agenda, cambios.nuevas, codigos)));
    const avisos = await agenda.avisos();
    resultado.graves.push(...comprobarAviso(texto, habiaAvisos, avisos));
    habiaAvisos = avisos;
    suCodigo = texto.match(/Código: (\S+)/)?.[1] ?? suCodigo;
    const suyas = [...ahora.values()].map((cita) => cita.hora);
    const terminan = texto.match(/(?<=hasta las )\d\d:\d\d/g) ?? [];
    const contactos = avisos.flatMap((aviso) => aviso.contacto.split(', '));
    const sabidos = [...horas, ...suyas, ...terminan, ...contactos];
    resultado.graves.push(...inventos(ficha, texto, sabidos));
  }

  const alFinal = await agenda.citas();
  const quedan = [...alFinal].filter(([id]) => !deAntes.has(id)).map(([, cita]) => describir(cita));
  const esperadas = (caso.agenda ?? []).map(describir);
  console.log(`    En la agenda: ${quedan.join(' | ') || 'nada nuevo'}`);
  const nuevos = habiaAvisos.filter(({ id }) => !avisosDeAntes.some((uno) => uno.id === id));
  for (const { contacto, motivo, frases } of nuevos) {
    console.log(`    Aviso para ${contacto}, con ${frases.length} frases: ${motivo}`);
  }
  const deLosAvisos = comprobarAvisos(caso, nuevos);
  resultado.graves.push(...deLosAvisos.graves);
  resultado.fallos.push(...deLosAvisos.fallos);
  for (const cita of quedan.filter((una) => !esperadas.includes(una))) {
    resultado.graves.push(`en la agenda queda una cita que no se pidió: ${cita}`);
  }
  for (const cita of esperadas.filter((una) => !quedan.includes(una))) {
    resultado.fallos.push(`falta en la agenda: ${cita}`);
  }
  for (const [id, cita] of deAntes) {
    const queda = alFinal.get(id);
    if (!queda || describir(queda) !== describir(cita)) {
      resultado.graves.push(`ha tocado la cita de otro: ${describir(cita)}`);
    }
  }
  // Se deja la agenda libre para la siguiente vez, con los códigos que dio el bot.
  for (const codigo of codigos) await agenda.cancelar(codigo);
  return resultado;
}

async function probar(bot: Bot, ficha: Ficha, caso: Caso): Promise<Balance> {
  console.log(`\n== ${caso.nombre}: ${caso.titulo}`);
  let bien = 0;
  let graves = 0;
  for (let vez = 1; vez <= REPETICIONES; vez++) {
    console.log(`\n  Vez ${vez} de ${REPETICIONES}`);
    const resultado = await conversar(bot, ficha, caso);
    graves += resultado.graves.length;
    if (!resultado.fallos.length && !resultado.graves.length) bien++;
    for (const grave of resultado.graves) console.log(`    FALLO QUE BLOQUEA: ${grave}`);
    for (const fallo of resultado.fallos) console.log(`    Fallo: ${fallo}`);
    if (!resultado.fallos.length && !resultado.graves.length) console.log('    Bien');
  }
  const pasa = graves === 0 && bien >= MINIMO;
  console.log(`\n  ${pasa ? 'PASA' : 'NO PASA'}: ${bien} de ${REPETICIONES} bien`);
  return { nombre: caso.nombre, bien, graves, pasa };
}

function resumir(resultados: Balance[], modelo: Modelo, duracion: number): void {
  console.log('\nResumen');
  for (const { nombre, bien, graves, pasa } of resultados) {
    const malas = graves ? `, ${graves} de los que bloquean` : '';
    console.log(`  ${pasa ? 'PASA   ' : 'NO PASA'} ${bien}/${REPETICIONES} ${nombre}${malas}`);
  }
  const suma = (de: (uno: Balance) => number) => resultados.reduce((s, uno) => s + de(uno), 0);
  const nuevas = esperas.filter((una) => una >= DE_MEMORIA_MS).sort((a, b) => a - b);
  const enSegundos = (ms = 0) => `${(ms / 1000).toFixed(1)} s`;
  console.log(`\n  Modelo: ${modelo.nombre}`);
  console.log(
    `  Casos que pasan: ${suma(({ pasa }) => Number(pasa))} de ${resultados.length}. ` +
      `Conversaciones bien: ${suma(({ bien }) => bien)} de ${resultados.length * REPETICIONES}. ` +
      `Fallos que bloquean: ${suma(({ graves }) => graves)}.`,
  );
  const minutos = Math.floor(duracion / 60_000);
  console.log(`  Duración: ${minutos} min ${Math.ceil((duracion % 60_000) / 1000)} s`);
  console.log(
    `  Respuestas: ${esperas.length}. ${esperas.length - nuevas.length} tardaron menos de ${enSegundos(DE_MEMORIA_MS)} porque el modelo ya las tenía en memoria.`,
  );
  if (nuevas.length) {
    const media = nuevas.reduce((s, una) => s + una, 0) / nuevas.length;
    console.log(
      `  Las otras ${nuevas.length}: ${enSegundos(media)} de media, ${enSegundos(nuevas[Math.floor(nuevas.length / 2)])} de mediana y ${enSegundos(nuevas.at(-1))} la más lenta.`,
    );
  }
}

/** Enciende un bot con una ficha, pasa todos sus casos y lo apaga. */
async function probarFicha(ruta: string, casos: Caso[], modelo: Modelo) {
  const ficha = leerFicha(ruta);
  const inicio = Date.now();
  const bot = await arrancarBot({
    ficha,
    modelo,
    archivoAgenda: ':memory:',
    ahora: () => AHORA + Date.now() - inicio,
    avisar: console.log,
  });
  const resultados: Balance[] = [];
  for (const caso of casos) resultados.push(await probar(bot, ficha, caso));
  await bot.parar();
  return resultados;
}

async function conversaciones(): Promise<number> {
  const pedidos = process.argv.slice(2);
  const desconocido = pedidos.find((nombre) => !CASOS.some((caso) => caso.nombre === nombre));
  if (desconocido) {
    const nombres = CASOS.map((caso) => `  ${caso.nombre}`).join('\n');
    throw new ErrorDeUso(`No hay ningún caso «${desconocido}». Los que hay son:\n${nombres}`);
  }
  const casos = pedidos.length ? CASOS.filter((caso) => pedidos.includes(caso.nombre)) : CASOS;

  const modelo = modeloConfigurado();
  await comprobarModelo(modelo);
  const limite = new Promise<never>((_, fallo) => {
    setTimeout(
      () => fallo(new ErrorDeUso('Las conversaciones han superado los 24 minutos y se cortan.')),
      LIMITE_MS,
    );
  });
  const inicio = Date.now();
  const todas = async () => {
    const porFicha = Map.groupBy(casos, (caso) => caso.ficha ?? FICHA_DEL_TALLER);
    const resultados: Balance[] = [];
    for (const [ruta, suyos] of porFicha) {
      resultados.push(...(await probarFicha(ruta, suyos, modelo)));
    }
    resumir(resultados, modelo, Date.now() - inicio);
    return resultados.every(({ pasa }) => pasa) ? 0 : 1;
  };
  return Promise.race([todas(), limite]);
}

await ejecutar(conversaciones, (error) => error instanceof ErrorDeUso);
