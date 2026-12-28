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

test('un día dicho por su orden en el mes, o sin decir cuál, no se toma por el próximo', () => {
  const casos: [string, string[]][] = [
    ['el primer lunes de marzo', ['2027-03-01']],
    ['el último viernes del mes', ['2027-02-26']],
    ['el segundo martes del mes que viene', ['2027-03-09']],
    ['el penúltimo martes de abril', ['2027-04-20']],
    ['el 1er lunes de enero', ['2028-01-03']],
    ['el lunes de la primera semana de marzo', ['2027-03-01']],
    ['un lunes de marzo', ['2027-03-01', '2027-03-08', '2027-03-15', '2027-03-22', '2027-03-29']],
    ['el primer lunes que tengáis', ['2027-02-08']],
    ['el lunes, soy Julio Ríos', ['2027-02-08']],
  ];
  for (const [mensaje, esperado] of casos) assert.deepEqual(fechas(mensaje), esperado, mensaje);
  const propuesto = { hoy, ofrecidas: ['2027-02-01'] };
  assert.deepEqual(leer('el primer lunes de marzo', propuesto).fechas, ['2027-03-01']);
  for (const mensaje of ['el tercer jueves', 'el quinto lunes de febrero']) {
    assert.deepEqual(fechas(mensaje), [], mensaje);
    assert.ok(leer(mensaje, { hoy }).fechaRara, mensaje);
  }
});

test('un límite dicho en negativo es el contrario, y no descarta el día', () => {
  const desdeLas18 = { desde: '18:00', hasta: '24:00' };
  for (const mensaje of [
    'no puedo antes de las 6',
    'antes de las 6 no puedo',
    'no puedo hasta las 6',
    'pero no antes de las 6',
  ]) {
    const { fechas: dias, rango } = leer(`el jueves, ${mensaje}`, { hoy });
    assert.deepEqual(rango, desdeLas18, mensaje);
    assert.deepEqual(dias, ['2027-02-04'], mensaje);
  }
  const rango = (mensaje: string) => leer(mensaje, { hoy }).rango;
  assert.deepEqual(rango('no puedo después de las 7'), { desde: '00:00', hasta: '19:00' });
  assert.deepEqual(rango('no puedo por la tarde'), { desde: '00:00', hasta: '14:00' });
  assert.deepEqual(rango('no puedo de 10 a 12')?.salvo, { desde: '10:00', hasta: '12:00' });
  const conDia = leer('el jueves por la tarde no puedo', { hoy });
  assert.deepEqual([conDia.fechas, conDia.rango], [[], undefined]);
});

test('«de X a Y» cambia una cosa por otra cuando lo dice o cuando X es lo que había', () => {
  assert.deepEqual(horas('cámbiame de las 10 a las 12'), ['12:00']);
  assert.deepEqual(fechas('cambia del jueves al viernes'), ['2027-02-05']);
  assert.deepEqual(fechas('pásala del 4 al 5'), ['2027-02-05']);
  const elegidas = ['2027-02-04', '10:00'];
  assert.deepEqual(leer('de las 10 a las 12', { hoy, elegidas }).horas, ['12:00']);
  assert.deepEqual(leer('del jueves al viernes', { hoy, elegidas }).fechas, ['2027-02-05']);
  assert.deepEqual(leer('de las 10 a las 12', { hoy }).rango, { desde: '10:00', hasta: '12:00' });
});

test('con la cita ya puesta, otro día se busca cerca de ella', () => {
  const elegidas = ['2027-03-15', '10:00'];
  const lee = (mensaje: string) => leer(mensaje, { hoy, elegidas }).fechas;
  assert.deepEqual(lee('mejor el martes'), ['2027-03-16']);
  assert.deepEqual(lee('cambia del lunes al martes'), ['2027-03-16']);
  assert.deepEqual(lee('el 19'), ['2027-03-19']);
  assert.deepEqual(lee('este martes'), ['2027-02-02']);
  assert.deepEqual(leer('el lunes', { hoy, elegidas: ['2027-02-04', ''] }).fechas, ['2027-02-08']);
});

test('lo que se rechaza no se confunde con lo que se pide', () => {
  const casos: [string, string[], number[]][] = [
    ['el martes no puedo', [], [1]],
    ['el miércoles tampoco', [], [2]],
    ['el miércoles tampoco puedo', [], [2]],
    ['tampoco puedo el miércoles', [], [2]],
    ['cualquier día menos el lunes', [], [0]],
    ['cualquier día menos el lunes, el martes y el jueves', [], [0, 1, 3]],
    ['los lunes y los martes no puedo', [], [0, 1]],
    ['ni el lunes ni el martes', [], [0, 1]],
    ['el lunes y el martes no puedo', [], [0, 1]],
    ['el martes me viene mal', [], [1]],
    ['no puedo el lunes, el martes sí', ['2027-02-02'], [0]],
    ['el lunes sí y el martes no', ['2027-02-08'], [1]],
    ['el lunes no me importa', ['2027-02-08'], []],
    ['mañana no puedo', [], []],
    ['no, el martes', ['2027-02-02'], []],
  ];
  for (const [mensaje, quiere, rechaza] of casos) {
    const leido = leer(mensaje, { hoy });
    assert.deepEqual(leido.fechas, quiere, mensaje);
    assert.deepEqual(leido.rechazaDias.toSorted(), rechaza, mensaje);
  }
  assert.deepEqual(leer('mañana no puedo', { hoy }).rechaza, ['2027-02-02']);
});

test('un «no» a la hora no descarta el día, salvo que después venga otro día', () => {
  for (const mensaje of [
    'mañana a las 10 no puedo, a las 12 sí',
    'no puedo mañana a las 10, a las 12 sí',
    'mañana no puedo a las 10, a las 12 sí',
  ]) {
    const leido = leer(mensaje, { hoy });
    assert.deepEqual([leido.fechas, leido.horas], [['2027-02-02'], ['12:00']], mensaje);
    assert.deepEqual(leido.rechaza, ['10:00', '22:00'], mensaje);
  }
  assert.deepEqual(fechas('el martes a las 10 no puedo, el miércoles sí'), ['2027-02-03']);
  const rato = leer('mañana por la tarde no puedo, por la mañana sí', { hoy });
  assert.deepEqual(rato.fechas, ['2027-02-02']);
  assert.deepEqual(rato.rango, { desde: '00:00', hasta: '14:00' });
});

test('una semana o un mes que se rechaza no es el que se pide', () => {
  for (const mensaje of ['esta semana no puedo', 'no puedo ningún día de esta semana']) {
    const leido = leer(mensaje, { hoy });
    assert.equal(leido.periodo, undefined, mensaje);
    assert.equal(leido.rechaza.length, 7, mensaje);
  }
  const otra = leer('esta semana no puedo, la semana que viene sí', { hoy });
  assert.deepEqual(otra.periodo, { desde: '2027-02-08', hasta: '2027-02-14' });
});
