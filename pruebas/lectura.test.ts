import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Espera, esSi, leer } from '../src/lectura.ts';

/** Es lunes. */
const hoy = '2027-02-01';
const fechas = (mensaje: string, espera?: Espera) => leer(mensaje, { hoy, espera }).fechas;
const horas = (mensaje: string, espera?: Espera) => leer(mensaje, { hoy, espera }).horas;

test('entiende los días como se dicen', () => {
  const casos: [string, string[]][] = [
    ['hoy', ['2027-02-01']],
    ['mañana por la tarde', ['2027-02-02']],
    ['mañana por la mañana', ['2027-02-02']],
    ['por la mañana', []],
    ['pasado mañana', ['2027-02-03']],
    ['el lunes', ['2027-02-08']],
    ['el juebes', ['2027-02-04']],
    ['el jueves de la semana que viene', ['2027-02-11']],
    ['el 5', ['2027-02-05']],
    ['el lunes a las 5', ['2027-02-08']],
    ['el martes 9 de febrero', ['2027-02-09']],
    ['5/3', ['2027-03-05']],
    ['el 15 de enero', ['2028-01-15']],
    ['dentro de dos días', ['2027-02-03']],
    ['los sábados', []],
    ['el lunes o el martes', ['2027-02-08', '2027-02-02']],
    ['el lunes no puedo, mejor el martes', ['2027-02-02']],
    ['no puedo el lunes', []],
    ['cambia el lunes por el miércoles', ['2027-02-03']],
  ];
  for (const [mensaje, esperado] of casos) assert.deepEqual(fechas(mensaje), esperado, mensaje);
  assert.deepEqual(fechas('5', 'dia'), ['2027-02-05']);
  assert.deepEqual(leer('no puedo el lunes', { hoy }).descarta, ['2027-02-08']);
});

test('tras hablar de la semana que viene, un día es el de esa semana', () => {
  const { periodo } = leer('la semana que viene', { hoy });
  assert.deepEqual(periodo, { desde: '2027-02-08', hasta: '2027-02-14' });
  assert.deepEqual(leer('el miércoles', { hoy, periodo }).fechas, ['2027-02-10']);
});

test('una fecha imposible o contradictoria no se adivina', () => {
  for (const mensaje of ['el 31 de febrero', 'el martes 10 de febrero', '5/13']) {
    const { fechas: leidas, fechaRara } = leer(mensaje, { hoy });
    assert.deepEqual(leidas, [], mensaje);
    assert.ok(fechaRara, mensaje);
  }
});

test('una hora sin mañana ni tarde deja las dos posibilidades', () => {
  const casos: [string, string[]][] = [
    ['a las 5', ['05:00', '17:00']],
    ['a las 5 de la tarde', ['17:00']],
    ['por la tarde, a las cinco y media', ['17:30']],
    ['a las diez menos cuarto de la mañana', ['09:45']],
    ['a las 09:30', ['09:30']],
    ['a las 18:15', ['18:15']],
    ['17h', ['17:00']],
    ['las dos ruedas', []],
    ['64,50 €', []],
    ['en 2 horas', []],
    ['a las 11 no, a las 12', ['12:00']],
  ];
  for (const [mensaje, esperado] of casos) assert.deepEqual(horas(mensaje), esperado, mensaje);
  assert.deepEqual(horas('10', 'hora'), ['10:00', '22:00']);
  assert.deepEqual(horas('10'), []);
});

test('los ratos y los límites se guardan aparte de las horas', () => {
  const rango = (mensaje: string) => leer(mensaje, { hoy }).rango;
  assert.deepEqual(rango('a partir de las 5'), { desde: '17:00', hasta: '24:00' });
  assert.deepEqual(rango('entre las 10 y las 12'), { desde: '10:00', hasta: '12:00' });
  assert.deepEqual(rango('mañana por la tarde'), { desde: '14:00', hasta: '24:00' });
});

test('reconoce teléfonos sin confundirlos con horas ni días', () => {
  const todo = leer('Soy Ana, 600 000 001, el 5 a las 10', { hoy });
  assert.equal(todo.telefono, '600000001');
  assert.deepEqual(todo.fechas, ['2027-02-05']);
  assert.deepEqual(todo.horas, ['10:00', '22:00']);
  assert.equal(leer('a las 10 600 000 001', { hoy }).telefono, '600000001');
  assert.equal(leer('+34 600.000.001', { hoy }).telefono, '+34600000001');
  assert.equal(leer('mi número es 612 34', { hoy }).telefonoMal, true);
});

test('solo es un sí lo que no trae nada más', () => {
  for (const si of [
    'sí',
    'SI!!',
    'Vale, gracias',
    'Sí, resérvala por favor',
    'ok',
    '👍',
    'Perfecto',
  ]) {
    assert.equal(esSi(si), true, si);
  }
  const noes =
    'no|¿sí?|sí pero a las 11|sí quiero cambiar la hora|vale, ¿y cuánto dura?|si puedes el martes|gracias|no está bien|sí, a nombre de Luis|todo mal';
  for (const no of noes.split('|')) assert.equal(esSi(no), false, no);
});
