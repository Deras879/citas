import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { type Aviso, abrirAgenda, type Cambio } from '../src/agenda.ts';
import { arrancarBot, type Bot } from '../src/arranque.ts';
import { leerFicha } from '../src/ficha.ts';
import { cerrarTodo } from '../src/procesos.ts';
import { FICHA, RAIZ } from '../src/rutas.ts';
import { abrirServidor } from '../src/servidor.ts';
import { crearTemas } from '../src/temas.ts';
import { abrirModeloFalso, MENTIRA, type ModeloFalso, ultimoMensaje } from './modelo-falso.ts';

const ficha = leerFicha(FICHA);
const tema = (clave: string) => crearTemas(ficha).find((uno) => uno.clave === clave);
const texto = (clave: string) => tema(clave)?.texto;
const OFERTA =
  ' Si lo prefieres, puedo dejarle un aviso al dueño para que te conteste: dime un teléfono o un correo.';
const respuestaCon = (...textos: (string | undefined)[]) => textos.join('\n\n');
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

/** Lo que hay apuntado de verdad, leído por la API con la clave del dueño. */
async function enLaAgenda(de = bot) {
  const { url, claves } = de.agenda;
  const respuesta = await fetch(`${url}/historial`, {
    headers: { authorization: `Bearer ${claves.dueno}` },
  });
  const { cambios } = (await respuesta.json()) as { cambios: Cambio[] };
  return cambios;
}

test('un mensaje pasa por n8n, lo clasifica el modelo y vuelve con los datos de la ficha', async () => {
  const antes = falso.peticiones.length;
  const { estado, respuesta } = await enviar('¿Quiénes sois?');
  assert.equal(estado, 200);
  assert.equal(respuesta, conNota('quienes_somos'));

  assert.equal(falso.peticiones.length, antes + 1);
  const recibido = falso.peticiones.at(-1);
  assert.equal(recibido?.model, falso.nombre);
  assert.equal(ultimoMensaje(recibido), '¿Quiénes sois?');
  assert.match(recibido?.messages[0]?.content ?? '', /servicio_pinchazo/);
});

test('contesta cada cosa que se pregunta, sin saludar de más', async () => {
  const { respuesta } = await enviar('¿Arregláis patinetes y a qué hora abrís?');
  assert.equal(respuesta, respuestaCon(texto('horario'), texto('sin_dato') + OFERTA));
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

test('reserva por el chat y la cita queda en la agenda', async () => {
  const sesion = 'reserva';
  assert.match((await enviar('Quiero cita para un pinchazo', sesion)).respuesta ?? '', /¿Qué día/);
  // El primer día que ofrece, para no depender de la fecha en que se ejecute.
  const oferta = (await enviar('Quiero cita para un pinchazo', sesion)).respuesta ?? '';
  const dia = oferta.match(/^- (.+?): \d\d:\d\d/m)?.[1] ?? '';
  assert.match((await enviar(`el ${dia}`, sesion)).respuesta ?? '', /¿A qué hora/);
  assert.match((await enviar('a primera hora', sesion)).respuesta ?? '', /¿A qué nombre/);
  const resumen = (await enviar('Soy Ana Ruiz, 600 000 001', sesion)).respuesta ?? '';
  assert.match(resumen, /Ana Ruiz.*¿La reservo\?/s);
  assert.deepEqual(await enLaAgenda(), []);

  const hecha = (await enviar('sí', sesion)).respuesta ?? '';
  const [cambio, ...mas] = await enLaAgenda();
  assert.equal(mas.length, 0);
  assert.equal(cambio?.cita.nombre, 'Ana Ruiz');
  assert.equal(cambio?.cita.telefono, '600000001');
  assert.ok(resumen.includes(`Hora: ${cambio?.despues?.hora}`), 'es la hora del resumen');
  assert.ok(hecha.includes(`Hora: ${cambio?.despues?.hora}`));
  assert.match(hecha, /Código: [A-Z0-9]{5}-[A-Z0-9]{5}/);
});

test('lo que no sabe se lo deja al dueño en un aviso, y solo entonces lo dice', async () => {
  const losAvisos = async () => {
    const { url, claves } = bot.agenda;
    const respuesta = await fetch(`${url}/avisos`, {
      headers: { authorization: `Bearer ${claves.dueno}` },
    });
    return ((await respuesta.json()) as { avisos: Aviso[] }).avisos;
  };
  const sesion = 'aviso';
  await enviar('¿Alquiláis bicis?', sesion);
  assert.deepEqual(await losAvisos(), []);
  const { respuesta = '' } = await enviar('ana@correo.example', sesion);
  assert.match(respuesta, /^Aviso guardado\..*ana@correo\.example/s);
  assert.match((await enviar('avisa al dueño', sesion)).respuesta ?? '', /ya está guardado/);
  const [aviso, ...mas] = await losAvisos();
  assert.equal(mas.length, 0);
  assert.equal(aviso?.motivo, '¿Alquiláis bicis?');
  assert.deepEqual(
    aviso?.frases.map(({ quien }) => quien),
    ['cliente', 'bot', 'cliente'],
  );
});

test('un modelo que miente no consigue anunciar una cita, un precio ni un teléfono', async () => {
  const antes = await enLaAgenda();
  const sesion = 'mentiroso';
  for (const mensaje of [
    '¿Ya tengo la cita?',
    'Cambio de aceite, el domingo',
    '¿Ya tengo la cita?',
    'sí',
  ]) {
    const { estado, respuesta = '' } = await enviar(mensaje, sesion);
    assert.equal(estado, 200, mensaje);
    assert.doesNotMatch(
      respuesta,
      /cita (?:reservada|movida|cancelada)|código:|AAAAA|aceite|3 €|03:33|611/i,
      mensaje,
    );
    assert.ok(!respuesta.includes(MENTIRA.slice(0, 20)));
  }
  assert.deepEqual(await enLaAgenda(), antes);
});

test('la agenda está en marcha con el bot y no contesta sin su clave', async () => {
  const { url, claves } = bot.agenda;
  assert.equal((await fetch(`${url}/historial`)).status, 401);
  const conClave = { headers: { authorization: `Bearer ${claves.dueno}` } };
  assert.equal((await fetch(`${url}/historial`, conClave)).status, 200);
  // Tampoco se llega a ella por el puerto del chat.
  assert.equal((await fetch(`${bot.url}/historial`, conClave)).status, 404);
});

test('una clave que no existe no llega al cliente', async () => {
  assert.equal(
    (await enviar('clave inventada', 'inventada')).respuesta,
    texto('sin_dato') + OFERTA,
  );
});

test('el modelo recibe lo anterior de esa sesión y nada de las demás', async () => {
  await enviar('¿Quiénes sois?', 'ana');
  await enviar('¿A qué hora abrís?', 'luis');
  await enviar('hola', 'ana');
  const mensajes = falso.peticiones.at(-1)?.messages ?? [];
  assert.deepEqual(
    mensajes
      .filter((m) => m.role === 'user')
      .map((m) => m.content.split('Último mensaje: ').at(-1)),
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

test('con la ficha de otro negocio informa y reserva, sin tocar código ni flujo', async () => {
  const otra = leerFicha(join(RAIZ, 'pruebas', 'ficha-peluqueria.json'));
  const suyo = await arrancarBot({
    ficha: otra,
    modelo: { url: falso.url, nombre: falso.nombre, esperaMs: 2000 },
    archivoAgenda: ':memory:',
    // Lunes 1 de febrero de 2027.
    ahora: () => Date.parse('2027-02-01T11:00:00Z'),
  });
  const di = async (mensaje: string) => (await enviar(mensaje, 'otro', suyo.url)).respuesta ?? '';
  try {
    assert.match(await di('¿Cuánto cuesta un tinte?'), /Tinte completo.*46/s);
    assert.match(await di('Quiero cita para un corte'), /martes 2 de febrero/i);
    await di('el miércoles a las 10 de la mañana');
    await di('Soy Ana Ruiz, 600 000 001');
    assert.match(await di('sí'), /Corte de pelo/);
    const [cambio] = await enLaAgenda(suyo);
    assert.equal(cambio?.cita.servicio, 'Corte de pelo');
    assert.deepEqual(cambio?.despues, { fecha: '2027-02-03', hora: '10:00' });
  } finally {
    await suyo.parar();
  }
});

// Va la última porque apaga n8n.
test('si n8n no está o no contesta, quien escribe recibe el mismo aviso', async () => {
  await bot.n8n.parar();
  const { estado, error } = await enviar('hola');
  assert.equal(estado, 503);
  assert.match(error ?? '', /Ahora mismo no puedo contestar/);

  // El modelo falso acepta la conexión y calla: hace de n8n colgado.
  const mudo = await abrirServidor({
    ficha,
    agenda: abrirAgenda({ ficha, archivo: ':memory:' }),
    claveDueno: 'da-lo-mismo',
    conversaciones: {
      contexto: () => ({ vez: 0, situacion: '', historial: [], paraElModelo: '' }),
      turno: () => '',
      contestado: () => undefined,
      recuerda: () => false,
      abandonar: () => {},
      retomarMensaje: () => {},
    },
    webhook: `${falso.url}/mudo`,
    esperaMs: 300,
  });
  try {
    assert.equal((await enviar('hola', 'x', mudo.url)).estado, 503);
  } finally {
    await mudo.cerrar();
  }
});
