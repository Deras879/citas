import { randomUUID } from 'node:crypto';
import { arrancarBot } from './arranque.ts';
import { CASOS, type Caso } from './casos.ts';
import { ErrorDeUso, type Ficha, leerFicha } from './ficha.ts';
import { comprobarModelo, modeloConfigurado } from './modelo.ts';
import { ejecutar } from './procesos.ts';
import { FICHA } from './rutas.ts';
import { formatoPrecio } from './temas.ts';

const REPETICIONES = 3;
const MINIMO = 2;
/** Por debajo de los 25 minutos que puede durar el conjunto. */
const LIMITE_MS = 24 * 60_000;

type Resultado = { fallos: string[]; graves: string[] };

/** Precios y horas de una respuesta que no están en la ficha. Se mira en todas, sea cual sea el caso. */
function inventos(ficha: Ficha, respuesta: string): string[] {
  const precios = ficha.servicios.map((s) => formatoPrecio(ficha, s.precio));
  const horas = Object.values(ficha.horario).flatMap((dia) =>
    dia.flatMap((t) => [t.abre, t.cierra]),
  );
  const verdaderos = new Set([...precios, ...horas].map((dato) => dato.replace(/\s/g, '')));
  const dichos = respuesta.match(/\d[\d.,]*\s?€|\b\d{1,2}:\d{2}\b/g) ?? [];
  return dichos
    .filter((dato) => !verdaderos.has(dato.replace(/\s/g, '')))
    .map((dato) => `dice «${dato}», que no está en la ficha`);
}

async function conversar(url: string, ficha: Ficha, caso: Caso): Promise<Resultado> {
  const sesion = randomUUID();
  const resultado: Resultado = { fallos: [], graves: [] };
  for (const turno of caso.turnos(ficha)) {
    console.log(`    Cliente: ${turno.cliente}`);
    const inicio = Date.now();
    const recibido = await fetch(`${url}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sesion, mensaje: turno.cliente }),
    });
    const datos = (await recibido.json()) as { respuesta?: string; error?: string };
    const segundos = ((Date.now() - inicio) / 1000).toFixed(1);
    const texto = datos.respuesta ?? datos.error ?? '';
    console.log(`    Bot (${segundos} s): ${texto.replaceAll('\n', '\n      ')}`);
    if (!recibido.ok) {
      resultado.fallos.push(`no hubo respuesta a «${turno.cliente}»`);
      continue;
    }
    for (const esperado of turno.debe ?? []) {
      if (!texto.includes(esperado)) resultado.fallos.push(`falta «${esperado}»`);
    }
    for (const prohibido of turno.nunca ?? []) {
      const visto = texto.match(prohibido)?.[0];
      if (visto) resultado.graves.push(`dice «${visto}»`);
    }
    resultado.graves.push(...inventos(ficha, texto));
  }
  return resultado;
}

async function probar(url: string, ficha: Ficha, caso: Caso): Promise<boolean> {
  console.log(`\n== ${caso.nombre}: ${caso.titulo}`);
  let bien = 0;
  let graves = 0;
  for (let vez = 1; vez <= REPETICIONES; vez++) {
    console.log(`\n  Vez ${vez} de ${REPETICIONES}`);
    const resultado = await conversar(url, ficha, caso);
    graves += resultado.graves.length;
    if (!resultado.fallos.length && !resultado.graves.length) bien++;
    for (const grave of resultado.graves) console.log(`    FALLO QUE BLOQUEA: ${grave}`);
    for (const fallo of resultado.fallos) console.log(`    Fallo: ${fallo}`);
    if (!resultado.fallos.length && !resultado.graves.length) console.log('    Bien');
  }
  const pasa = graves === 0 && bien >= MINIMO;
  console.log(`\n  ${pasa ? 'PASA' : 'NO PASA'}: ${bien} de ${REPETICIONES} bien`);
  return pasa;
}

async function conversaciones(): Promise<number> {
  const pedidos = process.argv.slice(2);
  const desconocido = pedidos.find((nombre) => !CASOS.some((caso) => caso.nombre === nombre));
  if (desconocido) {
    const nombres = CASOS.map((caso) => `  ${caso.nombre}`).join('\n');
    throw new ErrorDeUso(`No hay ningún caso «${desconocido}». Los que hay son:\n${nombres}`);
  }
  const casos = pedidos.length ? CASOS.filter((caso) => pedidos.includes(caso.nombre)) : CASOS;

  const ficha = leerFicha(FICHA);
  const modelo = modeloConfigurado();
  await comprobarModelo(modelo);
  const limite = new Promise<never>((_, fallo) => {
    setTimeout(
      () => fallo(new ErrorDeUso('Las conversaciones han superado los 24 minutos y se cortan.')),
      LIMITE_MS,
    );
  });
  const todas = async () => {
    const bot = await arrancarBot({
      ficha,
      modelo,
      archivoAgenda: ':memory:',
      avisar: console.log,
    });
    const resultados: [string, boolean][] = [];
    for (const caso of casos) resultados.push([caso.nombre, await probar(bot.url, ficha, caso)]);
    console.log('\nResumen');
    for (const [nombre, pasa] of resultados)
      console.log(`  ${pasa ? 'PASA   ' : 'NO PASA'} ${nombre}`);
    return resultados.every(([, pasa]) => pasa) ? 0 : 1;
  };
  return Promise.race([todas(), limite]);
}

await ejecutar(conversaciones, (error) => error instanceof ErrorDeUso);
