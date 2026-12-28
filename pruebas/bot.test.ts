import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { arrancarBot, type Bot } from '../src/arranque.ts';
import { leerFicha } from '../src/ficha.ts';
import { cerrarTodo } from '../src/procesos.ts';
import { FICHA } from '../src/rutas.ts';
import { abrirServidor } from '../src/servidor.ts';
import { AVISO_CITAS, crearTemas } from '../src/temas.ts';
import { abrirModeloFalso, type ModeloFalso } from './modelo-falso.ts';

const ficha = leerFicha(FICHA);
const tema = (clave: string) => crearTemas(ficha).find((uno) => uno.clave === clave);
const texto = (clave: string) => tema(clave)?.texto;
/** Lo que se contesta: los textos y, siempre al final, que no se ha tocado ninguna cita. */
const respuestaCon = (...textos: (string | undefined)[]) => [...textos, AVISO_CITAS].join('\n\n');
const conNota = (clave: string) => respuestaCon(texto(clave), tema(clave)?.nota);
let falso: ModeloFalso;
let bot: Bot;

before(async () => {
  falso = await abrirModeloFalso();
  bot = await arrancarBot({
    ficha,
    modelo: { url: falso.url, nombre: falso.nombre, esperaMs: 2000 },
    archivoAgenda: ':memory:',
    precargar: [join(import.meta.dirname, 'apuntar-conexiones.cjs')],
  });
});

after(async () => {
  await cerrarTodo();
  await falso.cerrar();
});

async function enviar(mensaje: unknown, sesion = 'prueba', url = bot.url) {
  const respuesta = await fetch(`${url}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sesion, mensaje }),
  });
  const datos = (await respuesta.json()) as { respuesta?: string; error?: string };
  return { estado: respuesta.status, ...datos };
}

test('un mensaje pasa por n8n, lo clasifica el modelo y vuelve con los datos de la ficha', async () => {
  const antes = falso.peticiones.length;
  const { estado, respuesta } = await enviar('¿Quiénes sois?');
  assert.equal(estado, 200);
  assert.equal(respuesta, conNota('quienes_somos'));

  assert.equal(falso.peticiones.length, antes + 1);
  const recibido = falso.peticiones.at(-1);
  assert.equal(recibido?.model, falso.nombre);
  assert.equal(recibido?.messages.at(-1)?.content, '¿Quiénes sois?');
  assert.match(recibido?.messages[0]?.content ?? '', /servicio_pinchazo/);
});

test('contesta cada cosa que se pregunta, sin saludar de más', async () => {
  const { respuesta } = await enviar('¿Arregláis patinetes y a qué hora abrís?');
  assert.equal(respuesta, respuestaCon(texto('horario'), texto('sin_dato')));
  assert.equal((await enviar('Hola, ¿dónde estáis?')).respuesta, conNota('direccion'));
  assert.equal((await enviar('hola')).respuesta, respuestaCon(texto('saludo')));
});

test('avisa, una sola vez, de que lo que no aparece no le consta', async () => {
  const { respuesta } = await enviar('¿Cuánto cuestan los frenos y un pinchazo?');
  const nota = tema('servicio_frenos')?.nota;
  assert.match(nota ?? '', /no tengo ese dato/);
  assert.equal(respuesta, respuestaCon(texto('servicio_pinchazo'), texto('servicio_frenos'), nota));
});

test('si el modelo toma el aparcamiento por la dirección, el cliente sabe que no consta', async () => {
  const { respuesta } = await enviar('¿Se puede aparcar?');
  assert.match(respuesta ?? '', /no tengo ese dato/);
  assert.ok(respuesta?.includes(ficha.contacto.telefono));
});

test('tras hablar de una cita, nada de lo que diga el bot suena a que está hecha', async () => {
  for (const mensaje of ['¿Ya está?', 'Vale, cancelada entonces', '¿Tenéis parking?']) {
    const sesion = `cita: ${mensaje}`;
    await enviar('Resérvame mañana a las 10', sesion);
    const { respuesta } = await enviar(mensaje, sesion);
    assert.match(respuesta ?? '', /no he apuntado, cambiado ni cancelado nada/, mensaje);
  }
  assert.equal((await enviar('¿Ya está?', 'sin cita')).respuesta, respuestaCon(texto('saludo')));
});

test('si el modelo no ve que le piden una cita, la respuesta avisa igual de que no la hay', async () => {
  for (const [mensaje, clave] of [
    ['Me pasáis la puesta a punto al jueves, ¿cuánto es?', 'servicio_puesta-a-punto'],
    ['perfecto, gracias', 'despedida'],
    ['Apúntame el jueves, ¿a qué hora abrís?', 'horario'],
  ] as const) {
    const { respuesta } = await enviar(mensaje, `sin verla: ${mensaje}`);
    assert.ok(respuesta?.startsWith(texto(clave) ?? '-'), mensaje);
    assert.ok(respuesta?.endsWith(AVISO_CITAS), mensaje);
  }
});

test('que se habló de una cita no se olvida aunque después se pregunten muchas cosas', async () => {
  const sesion = 'cita lejana';
  await enviar('Resérvame mañana a las 10', sesion);
  for (let i = 0; i < 6; i++) await enviar('¿A qué hora abrís?', sesion);
  // El modelo falso toma «¿Ya está?» por un saludo: se contesta sobre la cita igualmente.
  assert.equal((await enviar('¿Ya está?', sesion)).respuesta, respuestaCon(texto('cita')));
  const { respuesta } = await enviar('perfecto, gracias', sesion);
  assert.equal(respuesta, respuestaCon(texto('despedida')));
});

test('la agenda está en marcha con el bot y no contesta sin su clave', async () => {
  const { url, claves } = bot.agenda;
  assert.equal((await fetch(`${url}/historial`)).status, 401);
  const conClave = { headers: { authorization: `Bearer ${claves.dueno}` } };
  assert.deepEqual(await (await fetch(`${url}/historial`, conClave)).json(), { cambios: [] });
  // Tampoco se llega a ella por el puerto del chat.
  assert.equal((await fetch(`${bot.url}/historial`, conClave)).status, 404);
});

test('una clave que no existe no llega al cliente', async () => {
  assert.equal((await enviar('clave inventada')).respuesta, respuestaCon(texto('sin_dato')));
});

test('el modelo recibe lo anterior de esa sesión y nada de las demás', async () => {
  await enviar('¿Quiénes sois?', 'ana');
  await enviar('¿A qué hora abrís?', 'luis');
  await enviar('hola', 'ana');
  const mensajes = falso.peticiones.at(-1)?.messages ?? [];
  assert.deepEqual(
    mensajes.filter((m) => m.role === 'user').map((m) => m.content),
    ['¿Quiénes sois?', 'hola'],
  );
});

test('si el modelo calla, falla o desvaría, quien escribe recibe un aviso claro', async () => {
  for (const mensaje of ['no contestes', 'da un error', 'di cualquier cosa']) {
    const { estado, error } = await enviar(mensaje);
    assert.equal(estado, 503, mensaje);
    assert.match(error ?? '', /Ahora mismo no puedo contestar/);
    assert.ok(error?.includes(ficha.contacto.telefono));
  }
  assert.equal((await enviar('hola')).estado, 200, 'y después sigue funcionando');
});

test('un envío mal hecho se rechaza con su motivo', async () => {
  assert.equal((await enviar('   ')).estado, 400);
  assert.equal((await enviar(7)).estado, 400);
  assert.match((await enviar('a'.repeat(1001))).error ?? '', /demasiado largo/);
  assert.equal((await enviar('a'.repeat(20_000))).estado, 413);
  const deOtraWeb = await fetch(`${bot.url}/api/chat`, { method: 'POST', body: '{}' });
  assert.equal(deOtraWeb.status, 415);
});

test('la página lleva los datos de la ficha', async () => {
  const pagina = await (await fetch(bot.url)).text();
  assert.ok(pagina.includes(`<h1>${ficha.nombre}</h1>`));
  assert.doesNotMatch(pagina, /\{\{/);
});

test('n8n solo escucha en este equipo', async (t) => {
  const direcciones = Object.values(networkInterfaces())
    .flatMap((red) => red ?? [])
    .filter((direccion) => !direccion.internal && direccion.family === 'IPv4')
    .map((direccion) => direccion.address);
  if (!direcciones.length) return t.skip('este equipo no tiene red');
  const conecta = (host: string, port: number) =>
    new Promise<boolean>((listo) => {
      const conexion = createConnection({ host, port, timeout: 2000 });
      const acabar = (bien: boolean) => {
        conexion.destroy();
        listo(bien);
      };
      conexion.once('connect', () => acabar(true));
      conexion.once('error', () => acabar(false));
      conexion.once('timeout', () => acabar(false));
    });
  for (const puerto of bot.n8n.puertos) {
    assert.equal(await conecta('127.0.0.1', puerto), true);
    for (const direccion of direcciones) assert.equal(await conecta(direccion, puerto), false);
  }
});

test('n8n no intenta conectar con ningún otro equipo', () => {
  const vistas = readFileSync(join(bot.n8n.carpeta, 'conexiones.txt'), 'utf8').trim().split('\n');
  assert.ok(vistas.includes('127.0.0.1'), 'el vigilante ve las llamadas al modelo');
  const deFuera = vistas.filter(
    (equipo) => !['vigilando', '127.0.0.1', 'localhost', '::1'].includes(equipo),
  );
  assert.deepEqual([...new Set(deFuera)], []);
});

// Va la última porque apaga n8n.
test('si n8n no está o no contesta, quien escribe recibe el mismo aviso', async () => {
  await bot.n8n.parar();
  const { estado, error } = await enviar('hola');
  assert.equal(estado, 503);
  assert.match(error ?? '', /Ahora mismo no puedo contestar/);

  // El modelo falso acepta la conexión y calla: hace de n8n colgado.
  const mudo = await abrirServidor({ ficha, webhook: `${falso.url}/mudo`, esperaMs: 300 });
  try {
    assert.equal((await enviar('hola', 'x', mudo.url)).estado, 503);
  } finally {
    await mudo.cerrar();
  }
});
