import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import { type Agenda, abrirAgenda } from '../src/agenda.ts';
import { abrirApiAgenda } from '../src/api-agenda.ts';
import { crearConversaciones } from '../src/conversacion.ts';
import { leerFicha } from '../src/ficha.ts';
import type { Servidor } from '../src/http.ts';
import { FICHA } from '../src/rutas.ts';

const ficha = leerFicha(FICHA);
const claves = { flujo: 'clave-del-flujo', dueno: 'clave-del-dueno' };
const MARTES = '2027-02-02';
const pedido = {
  servicio: 'pinchazo',
  fecha: MARTES,
  hora: '10:00',
  nombre: 'Ana Ruiz',
  telefono: '600 000 001',
};
let agenda: Agenda;
let api: Servidor;

before(async () => {
  const ahora = () => Date.parse('2027-02-01T11:00:00Z');
  agenda = abrirAgenda({ ficha, archivo: ':memory:', ahora });
  api = await abrirApiAgenda(agenda, claves, crearConversaciones({ ficha, agenda, ahora }));
});
after(async () => {
  await api.cerrar();
  agenda.cerrar();
});

async function llamar(ruta: string, cuerpo?: object, clave: string | null = claves.flujo) {
  const respuesta = await fetch(`${api.url}${ruta}`, {
    method: cuerpo ? 'POST' : 'GET',
    headers: {
      'content-type': 'application/json',
      ...(clave && { authorization: `Bearer ${clave}` }),
    },
    body: cuerpo && JSON.stringify(cuerpo),
  });
  // biome-ignore lint/suspicious/noExplicitAny: cada ruta devuelve una cosa.
  const datos = (await respuesta.json()) as any;
  return { estado: respuesta.status, espera: respuesta.headers.get('retry-after'), datos };
}

test('reservar, ver, mover y cancelar por la API', async () => {
  const libres = await llamar(`/horas?servicio=pinchazo&fecha=${MARTES}`);
  assert.equal(libres.estado, 200);
  assert.ok(libres.datos.horas.includes('10:00'));

  const { estado, datos } = await llamar('/citas', pedido);
  assert.equal(estado, 201);
  assert.equal(datos.cita.telefono, '600000001');
  const llave = { codigo: datos.codigo, conversacion: 'ana' };

  const vista = await llamar('/citas/ver', llave);
  assert.deepEqual(vista.datos.cita, {
    servicio: { id: 'pinchazo', nombre: 'Arreglo de pinchazo' },
    fecha: MARTES,
    hora: '10:00',
    termina: '10:30',
    nombre: 'Ana Ruiz',
    telefono: '600000001',
    estado: 'activa',
  });
  const movida = await llamar('/citas/mover', { ...llave, fecha: MARTES, hora: '12:00' });
  assert.equal(movida.datos.cita.hora, '12:00');
  const cancelada = await llamar('/citas/cancelar', llave);
  assert.equal(cancelada.datos.cita.estado, 'cancelada');

  const { datos: historial } = await llamar('/historial?cita=1', undefined, claves.dueno);
  assert.deepEqual(
    historial.cambios.map((cambio: { tipo: string }) => cambio.tipo),
    ['cancelada', 'movida', 'reservada'],
  );
});

test('sin clave no entra nadie, y la del flujo no abre lo del dueño', async () => {
  for (const clave of [null, 'otra', 'clave-del-fluj']) {
    for (const ruta of [`/horas?servicio=pinchazo&fecha=${MARTES}`, '/historial', '/no-existe']) {
      assert.equal((await llamar(ruta, undefined, clave)).estado, 401);
    }
    assert.equal((await llamar('/citas', pedido, clave)).estado, 401);
  }
  assert.equal((await llamar('/historial')).estado, 403);
  assert.equal((await llamar('/avisos')).estado, 403);
  assert.equal((await llamar('/historial', undefined, claves.dueno)).estado, 200);
});

test('muchas reservas a la vez de la misma hora dejan una sola cita', async () => {
  const respuestas = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      llamar('/citas', { ...pedido, hora: '17:00', nombre: `Cliente ${i} de prueba` }),
    ),
  );
  assert.equal(respuestas.filter((r) => r.estado === 201).length, 1);
  assert.equal(respuestas.filter((r) => r.datos.motivo === 'hora_ocupada').length, 19);
});

test('varios procesos con el mismo archivo tampoco reservan dos veces', async () => {
  const carpeta = await mkdtemp(join(tmpdir(), 'citas-a-la-vez-'));
  try {
    const archivo = join(carpeta, 'agenda.sqlite');
    // Un martes de dentro de un mes, para que nunca haya pasado.
    const dia = new Date(Date.now() + 30 * 86_400_000);
    dia.setUTCDate(dia.getUTCDate() + ((2 - dia.getUTCDay() + 7) % 7));
    while (ficha.diasCerrados.some((d) => d.fecha === dia.toISOString().slice(0, 10))) {
      dia.setUTCDate(dia.getUTCDate() + 7);
    }
    const salida = String(Date.now() + 3000);
    const guion = join(import.meta.dirname, 'reservar-a-la-vez.ts');
    const salidas = await Promise.all(
      Array.from({ length: 6 }, async () => {
        const argumentos = [guion, archivo, dia.toISOString().slice(0, 10), salida];
        const { stdout } = await promisify(execFile)(process.execPath, argumentos);
        return stdout.trim();
      }),
    );
    assert.deepEqual(salidas.sort(), [...Array(5).fill('hora_ocupada'), 'reservada']);
  } finally {
    await rm(carpeta, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }
});

test('un código equivocado recibe lo mismo en todo y no dice si hay cita', async () => {
  const { datos } = await llamar('/citas', { ...pedido, hora: '18:00' });
  const casi = `${datos.codigo.slice(0, -1)}${datos.codigo.endsWith('A') ? 'B' : 'A'}`;
  const respuestas = [
    await llamar('/citas/ver', { codigo: casi, conversacion: 'x' }),
    await llamar('/citas/ver', { codigo: '600000001', conversacion: 'x' }),
    await llamar('/citas/cancelar', { codigo: 'Ana Ruiz', conversacion: 'x' }),
    // A una hora ocupada: tampoco se cuela por ahí.
    await llamar('/citas/mover', { codigo: casi, conversacion: 'x', fecha: MARTES, hora: '18:00' }),
  ];
  for (const respuesta of respuestas) assert.deepEqual(respuesta, respuestas[0]);
  assert.equal(respuestas[0]?.estado, 404);

  await llamar('/citas/ver', { codigo: casi, conversacion: 'x' });
  const frenado = await llamar('/citas/ver', { codigo: datos.codigo, conversacion: 'x' });
  assert.equal(frenado.estado, 429);
  // Decir que ya la había abierto no se salta el límite.
  const abierta = { codigo: datos.codigo, conversacion: 'x', abierta: true };
  assert.equal((await llamar('/citas/ver', abierta)).estado, 429);
  assert.ok(Number(frenado.espera) > 0);
  const sigue = await llamar('/citas/ver', { codigo: datos.codigo, conversacion: 'y' });
  assert.equal(sigue.datos.cita.estado, 'activa');
});

test('un dato que falta o está mal se rechaza y dice cuál es', async () => {
  const casos: [object, RegExp][] = [
    [{ nombre: undefined }, /nombre: falta/],
    [{ nombre: ' \n ' }, /nombre: /],
    [{ nombre: '123' }, /nombre: /],
    [{ telefono: '12' }, /telefono: /],
    [{ telefono: 'el de siempre' }, /telefono: /],
    [{ fecha: '2027-02-30' }, /fecha: /],
    [{ fecha: 'mañana' }, /fecha: /],
    [{ hora: '25:00' }, /hora: /],
    [{ servicio: 'aceite' }, /puesta-a-punto/],
  ];
  for (const [cambio, esperado] of casos) {
    const { estado, datos } = await llamar('/citas', { ...pedido, hora: '19:00', ...cambio });
    assert.equal(estado, 400, JSON.stringify(cambio));
    assert.match(datos.error, esperado);
  }
  assert.match((await llamar('/citas/ver', { codigo: 'A' })).datos.error, /conversacion: falta/);
});

test('los turnos del chat los manda el flujo, y si vienen mal se rechazan', async () => {
  const turno = {
    sesion: 'z',
    mensaje: 'hola',
    vez: 0,
    entendido: { peticiones: [{ pide: 'saluda', clave: 'saludo' }], servicio: '', nombre: '' },
  };
  assert.equal((await llamar('/turnos', turno, null)).estado, 401);
  const { estado, datos } = await llamar('/turnos', turno);
  assert.equal(estado, 200);
  assert.match(datos.respuesta, /asistente automático/);
  assert.equal((await llamar('/turnos', { ...turno, entendido: 'reservado' })).estado, 400);
});

test('una fecha disparatada no hace fallar la API', async () => {
  const fecha = '9999-12-31';
  const horas = await llamar(`/horas?servicio=pinchazo&fecha=${fecha}`);
  assert.deepEqual([horas.estado, horas.datos.motivo], [200, 'demasiado_lejos']);
  const reserva = await llamar('/citas', { ...pedido, fecha });
  assert.deepEqual([reserva.estado, reserva.datos.motivo], [409, 'demasiado_lejos']);
});

test('los avisos los deja el flujo y los lee el dueño', async () => {
  const aviso = { contacto: '600 000 003', motivo: '¿Arregláis patinetes?' };
  assert.equal((await llamar('/avisos', aviso)).estado, 201);
  const { datos } = await llamar('/avisos', undefined, claves.dueno);
  assert.equal(datos.avisos[0].motivo, aviso.motivo);
  assert.deepEqual(datos.avisos[0].cuando, { fecha: '2027-02-01', hora: '12:00' });
});
