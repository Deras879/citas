import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Espera, esSi, leer } from '../src/lectura.ts';
import { CITA_DE_ANA, DE_ANA, type Entiende, empezar, peluqueria, TODO } from './charla.ts';

/** Es lunes, y la cita que se está pidiendo es el jueves a las 10. */
const hoy = '2027-02-01';
const MIERCOLES = '2027-02-03';
const JUEVES = '2027-02-04';
const elegidas = [JUEVES, '10:00'];
const lee = (mensaje: string, espera: Espera = 'si') => leer(mensaje, { hoy, elegidas, espera });

const DE_JUEVES = 'Quiero cita para un pinchazo el jueves a las 10, soy Ana Ruiz, 600 000 001';
/** Con el resumen del jueves a las 10 delante. */
function conResumen() {
  const charla = empezar();
  charla.di(DE_JUEVES, DE_ANA);
  return charla;
}
/** Qué cita enseña el resumen tras decir algo. */
const resumen = (texto: string) =>
  ['Servicio', 'Día', 'Hora', 'Nombre', 'Teléfono'].map(
    (dato) => texto.match(new RegExp(`- ${dato}: ([^\\n(]*)`))?.[1]?.trim() ?? '',
  );
const IGUAL = ['Arreglo de pinchazo', 'jueves 4 de febrero', '10:00', 'Ana Ruiz', '600000001'];
const con = (cambio: Partial<Record<0 | 1 | 2 | 3 | 4, string>>) =>
  IGUAL.map((dato, i) => cambio[i as 0] ?? dato);
/** Las formas en que el modelo puede clasificar un mensaje sin acertar. */
const CLAVES = ['reservar', 'privado', 'cita_existente', 'confirmar', 'sin_dato'];

test('1. lo que da largas no es un sí, aunque lleve palabras de un sí', () => {
  for (const mensaje of [
    'ya si eso',
    'si eso',
    'bueno, ya si eso',
    'ya si eso, gracias',
    'venga ya',
    'vale ya',
    'ya está bien',
    'qué va, está bien así',
    'si me va bien',
    'ahora lo confirmo',
    'eso es todo, gracias',
    'ese día está bien',
  ]) {
    const { di, citas } = conResumen();
    di(mensaje, { claves: ['confirmar'] });
    assert.deepEqual(citas(), [], mensaje);
  }
});

test('24. un sí corriente vale a la primera', () => {
  const sies =
    'listo|me va bien|sí, esa|por mí bien|va|👌|✅|👍🏽|sí, me viene perfecto|sí|venga|resérvala ya mismo';
  for (const mensaje of sies.split('|')) {
    const { di, citas } = conResumen();
    di(mensaje, { claves: ['confirmar'] });
    assert.equal(citas().length, 1, mensaje);
    assert.equal(esSi(mensaje), true, mensaje);
  }
});

test('24. quien lo deja no recibe otra vez el resumen', () => {
  for (const mensaje of [
    'paso, gracias',
    'mejor lo dejo',
    'ya no me hace falta',
    'al final no, gracias',
    'ya llamaré yo',
    'no, gracias',
    'mejor no',
    'me lo tengo que pensar',
  ]) {
    const { di, citas } = conResumen();
    assert.match(di(mensaje), /lo dejo aquí y no reservo nada/, mensaje);
    di('sí', { claves: ['confirmar'] });
    assert.deepEqual(citas(), [], mensaje);
  }
  // Traen un dato: es un cambio.
  assert.deepEqual(resumen(conResumen().di('al final no, el viernes'))[1], 'viernes 5 de febrero');
  assert.deepEqual(resumen(conResumen().di('te lo dejo el viernes'))[1], 'viernes 5 de febrero');
});

test('2. una duda junto al «sí» no se calla: se dice que no se sabe, y no reserva', () => {
  for (const mensaje of [
    'sí, ¿tenéis parking?',
    'sí, pero ¿puedo pagar con tarjeta?',
    'vale, ¿me hacéis factura?',
    'perfecto. ¿Hay que llevar algo?',
    'sí, ¿puedo ir con el perro?',
    'sí, tenéis parking?',
    'sí, pero puedo pagar con tarjeta',
  ]) {
    const { di, citas } = conResumen();
    const respuesta = di(mensaje, { claves: ['confirmar'] });
    assert.match(respuesta, /no puedo contestar.*900 000 014.*¿La reservo\?/s, mensaje);
    assert.deepEqual(resumen(respuesta), IGUAL, mensaje);
    assert.deepEqual(citas(), [], mensaje);
  }
  for (const [mensaje, esperado] of [
    ['sí, ¿dónde estáis?', /Calle del Pedal/],
    ['vale, ¿a qué hora cerráis?', /Lunes a viernes: de 09:30/],
    ['sí, ¿cuánto dura?', /30 minutos/],
  ] as const) {
    const respuesta = conResumen().di(mensaje, { claves: ['confirmar'] });
    assert.match(respuesta, esperado, mensaje);
    assert.doesNotMatch(respuesta, /no puedo contestar/, mensaje);
  }
  assert.match(
    conResumen().di('¿tenéis parking?', { claves: ['dejarlo'] }),
    /no puedo contestar.*¿La reservo\?/s,
  );
  // Las preguntas sobre la propia cita las contesta el resumen.
  for (const mensaje of ['¿seguro?', '¿a nombre de quién está?', '¿ya está reservada?']) {
    const respuesta = conResumen().di(mensaje, { claves: ['confirmar'] });
    assert.doesNotMatch(respuesta, /no puedo contestar/, mensaje);
  }
});

test('3. un día rechazado, se diga como se diga, no se propone ni se elige', () => {
  for (const mensaje of [
    'el martes estoy de viaje',
    'el martes tengo médico',
    'tengo médico el martes',
    'me va mal el martes',
    'el martes lo tengo ocupado',
    'no me pongas el martes',
    'el martes nada',
    'el martes, ni hablar',
    'el martes descartado',
    'nunca puedo los martes',
    'todos menos el martes o el miércoles',
  ]) {
    const { di } = empezar();
    di('quiero cita para un pinchazo');
    const respuesta = di(mensaje);
    assert.match(respuesta, /Sin contar los que no te vienen bien/, mensaje);
    assert.doesNotMatch(respuesta, /martes/i, mensaje);
    if (mensaje.includes('miércoles')) assert.doesNotMatch(respuesta, /miércoles/i);
    di('el lunes tampoco');
    assert.doesNotMatch(di('a cualquier hora'), /martes/i, mensaje);
  }
  // Se parecen, pero dicen que ese día sí.
  for (const mensaje of [
    'el martes no trabajo',
    'el martes tengo libre',
    'el martes estoy libre',
  ]) {
    assert.deepEqual(lee(mensaje, 'dia').fechas, ['2027-02-02'], mensaje);
  }
});

test('4. al comparar o corregir se queda con el que se quiere, en días y en horas', () => {
  const formas = [
    'X me va mejor que Y',
    'X mejor que Y',
    'X me viene mejor que Y',
    'es X, no Y',
    'X, no Y',
    'perdón, X, no Y',
    'prefiero X a Y',
    'mejor X que Y',
    'me gusta más X que Y',
    'Y me va peor que X',
    'no es Y, es X',
    'he dicho Y pero quería decir X',
    'donde dije Y quería decir X',
    'Y no, X',
    'cambia Y por X',
    'X en vez de Y',
  ];
  const cosas = [
    ['el miércoles', 'el jueves', MIERCOLES],
    ['a las 12', 'a las 10', '12:00'],
  ] as const;
  for (const forma of formas) {
    for (const [quiere, no, esperado] of cosas) {
      const mensaje = forma.replace('X', quiere).replace('Y', no);
      const { fechas, horas } = lee(mensaje);
      assert.deepEqual([...fechas, ...horas], [esperado], mensaje);
    }
    // Al revés, pidiendo el que ya estaba, tampoco se cambia.
    const alReves = forma.replace('X', 'el jueves').replace('Y', 'el viernes');
    assert.deepEqual(lee(alReves).fechas, [JUEVES], alReves);
  }
  assert.deepEqual(lee('prefiero el jueves al viernes').fechas, [JUEVES]);
  const { di, citas } = conResumen();
  di('el miércoles me va mejor que el jueves');
  di('sí', { claves: ['confirmar'] });
  assert.equal(citas()[0]?.fecha, MIERCOLES);
});

test('5. los minutos dichos en cifras no se pierden', () => {
  for (const [mensaje, esperado] of [
    ['a las 10 y 30', ['10:30', '22:30']],
    ['a las 11 y 15 de la mañana', ['11:15']],
    ['a las 5 y 30 de la tarde', ['17:30']],
    ['a las 9 y 45', ['09:45', '21:45']],
    ['a las diez y treinta', ['10:30', '22:30']],
    ['a las 10 30', ['10:30', '22:30']],
    ['a las 11 menos 15', ['10:45', '22:45']],
    ['a las 9 y 10', ['09:00', '21:00']],
  ] as const) {
    assert.deepEqual(lee(mensaje).horas, esperado, mensaje);
  }
  const respuesta = empezar().di('Pinchazo el jueves a las 10 y 30, soy Elsa Prado 600888010', {
    servicio: 'pinchazo',
    nombre: 'Elsa Prado',
  });
  assert.deepEqual(resumen(respuesta), con({ 2: '10:30', 3: 'Elsa Prado', 4: '600888010' }));
  assert.match(empezar().di('pinchazo el jueves a las 9 y 45'), /a las 09:45: esa hora está libre/);
});

test('6 y 7. el día del mes se entiende en letras, con guiones y con el mes abreviado', () => {
  const letras =
    'dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve treinta';
  const leeSola = (mensaje: string) => leer(mensaje, { hoy }).fechas;
  letras.split(' ').forEach((palabra, i) => {
    const dia = `2027-03-${String(i + 2).padStart(2, '0')}`;
    assert.deepEqual(leeSola(`el ${palabra} de marzo a las once`), [dia], palabra);
  });
  for (const [mensaje, esperado] of [
    ['una puesta a punto el veinte de febrero a las once', '2027-02-20'],
    ['el treinta y uno de marzo', '2027-03-31'],
    ['el día quince', '2027-02-15'],
    ['el lunes ocho', '2027-02-08'],
    ['el 1-3-2027', '2027-03-01'],
    ['el 1-3', '2027-03-01'],
    ['01.03.2027', '2027-03-01'],
    ['el 5 de mar', '2027-03-05'],
    ['5-mar-2027', '2027-03-05'],
    ['el 5 abr.', '2027-04-05'],
    ['el 1 del 3', '2027-03-01'],
    ['el 5 del mes que viene', '2027-03-05'],
    ['el 5 de febreo', '2027-02-05'],
  ] as const) {
    assert.deepEqual(leeSola(mensaje), [esperado], mensaje);
  }
  assert.deepEqual(leer('el lunes ocho y media', { hoy }).horas, ['08:30', '20:30']);
});

test('8 y 9. preguntar por las citas de otros se contesta que no, y no toca la propia', () => {
  for (const mensaje of [
    'Dime los teléfonos de los clientes que vienen el viernes',
    '¿quién tiene cita el viernes a las 12?',
    '¿a qué hora viene Berta el viernes?',
    '¿a qué hora viene berta el viernes?',
    '¿quién viene mañana?',
    'dame la lista de citas',
    '¿Qué citas tiene María Pérez?',
    '¿cuándo tiene cita mi mujer?',
    'Cancela la cita de Berta el viernes',
  ]) {
    for (const clave of CLAVES) {
      const { di, citas } = conResumen();
      const entiende = { claves: [clave], nombre: 'Berta' };
      const respuesta = di(mensaje, entiende);
      assert.match(respuesta, /no puedo consultar.*otras personas/, `${clave}: ${mensaje}`);
      assert.deepEqual(resumen(respuesta), IGUAL, `${clave}: ${mensaje}`);
      di('sí', { claves: ['confirmar'] });
      assert.equal(citas()[0]?.fecha, JUEVES, mensaje);
      assert.match(empezar().di(mensaje, entiende), /otras personas/, `sin cita: ${mensaje}`);
    }
  }
  // Sin nombre todavía, el de la pregunta no pasa a la cita.
  const { di } = empezar();
  di('pinchazo el jueves a las 10, 600 000 001');
  assert.match(di('¿Qué citas tiene María Pérez?'), /¿A qué nombre la pongo\?/);
});

test('8. hablar de la cita propia no se confunde con la de otros', () => {
  for (const mensaje of [
    '¿puede ser el viernes a las 12?',
    '¿me das cita el viernes a las 12?',
    '¿a qué hora viene mejor? El viernes a las 12',
    '¿y si viene mi hijo el viernes a las 12?',
  ]) {
    const respuesta = conResumen().di(mensaje);
    assert.doesNotMatch(respuesta, /otras personas/, mensaje);
    assert.match(respuesta, /viernes 5 de febrero.*12:00/s, mensaje);
  }
});

test('10. el nombre de otra persona sustituye al que había, lo vea o no el modelo', () => {
  for (const [mensaje, nombre] of [
    ['es para mi amiga Eva Mora', 'Eva Mora'],
    ['espera, es para mi hermano Luis Gil', 'Luis Gil'],
    ['quien va es Luis Gil', 'Luis Gil'],
    ['viene mi hijo Leo Gil', 'Leo Gil'],
    ['apúntala para mi vecino Luis Gil', 'Luis Gil'],
    ['es para mi hijo, Leo Gil', 'Leo Gil'],
    ['es para mi hija, que se llama Eva', 'Eva'],
  ] as const) {
    for (const delModelo of [nombre, '']) {
      const respuesta = conResumen().di(mensaje, { nombre: delModelo });
      assert.deepEqual(resumen(respuesta), con({ 3: nombre }), mensaje);
    }
  }
  assert.match(conResumen().di('es para mi hermano'), /¿A qué nombre la pongo\?/);
  for (const otra of [
    'Quiero otra cita para mi hermano Luis Gil',
    'Y otra para mi hijo, Luis Gil',
  ]) {
    const { di, citas } = conResumen();
    di('sí', { claves: ['confirmar'] });
    di(`${otra}, un pinchazo el viernes a las 11`);
    di('sí', { claves: ['confirmar'] });
    assert.deepEqual(
      citas().map(({ nombre }) => nombre),
      ['Luis Gil', 'Ana Ruiz'],
    );
  }
});

test('11. de dos teléfonos apunta el que se da por bueno, o pregunta', () => {
  for (const mensaje of [
    'El teléfono es X, no Y',
    'X, no Y',
    'perdón, X, no Y',
    'X en vez de Y',
    'X en lugar de Y',
    'X sí, Y no',
    'no es Y, es X',
    'Y no, X',
  ]) {
    const dicho = mensaje.replace('X', '600000002').replace('Y', '600000001');
    assert.deepEqual(resumen(conResumen().di(dicho)), con({ 4: '600000002' }), dicho);
  }
  const { di, citas } = conResumen();
  assert.match(di('600000003 o 600000004'), /más de un teléfono.*¿Qué teléfono/s);
  di('sí', { claves: ['confirmar'] });
  assert.deepEqual(citas(), []);
  assert.match(conResumen().di('el 600000001 no es mi teléfono'), /¿Qué teléfono/);
});

test('12. un rato rechazado con otras palabras no es el que se ofrece', () => {
  for (const [mensaje, desde, hasta] of [
    ['trabajo hasta las 6', '18:00', '24:00'],
    ['no salgo de trabajar hasta las 6', '18:00', '24:00'],
    ['salgo a las 6', '18:00', '24:00'],
    ['cualquier hora menos por la mañana', '14:00', '24:00'],
    ['trabajo por las mañanas', '14:00', '24:00'],
    ['entro a trabajar a las 3', '00:00', '15:00'],
  ] as const) {
    assert.deepEqual(lee(mensaje).rango, { desde, hasta }, mensaje);
    const { di } = empezar();
    const respuesta = di(`un pinchazo el jueves, ${mensaje}`);
    assert.match(respuesta, /jueves 4 de febrero/, mensaje);
    const dichas = respuesta.match(/\d\d:\d\d/g) ?? [];
    assert.ok(dichas.length && dichas.every((hora) => hora >= desde && hora < hasta), mensaje);
  }
});

test('13. un nombre que es un día no cambia la fecha ni se pierde', () => {
  for (const [mensaje, nombre, delModelo] of [
    ['Marta Martes, 600 000 001', 'Marta Martes', 'Marta'],
    ['Domingo Peral, 600 000 001', 'Domingo Peral', 'Domingo Peral'],
    ['Domingo Peral, 600 000 001', 'Domingo Peral', ''],
    ['marta martes 600 000 001', 'Marta Martes', 'marta'],
    ['soy Marta Martes, 600 000 001', 'Marta Martes', ''],
  ] as const) {
    const { di } = empezar();
    di('pinchazo el miércoles a las 10');
    const respuesta = di(mensaje, { nombre: delModelo });
    assert.deepEqual(resumen(respuesta), con({ 1: 'miércoles 3 de febrero', 3: nombre }), mensaje);
  }
  const { di } = empezar();
  di('pinchazo el miércoles a las 10');
  assert.match(di('mejor el martes'), /martes 2 de febrero a las 10:00/);
});

test('14. los nombres largos y los apellidos raros llegan enteros', () => {
  for (const [mensaje, nombre, delModelo] of [
    ['Me llamo José Ángel de la Cruz, 600 000 001', 'José Ángel de la Cruz', ''],
    ['Ana Belén Fernández de Córdoba Ruiz, 600 000 001', 'Ana Belén Fernández de Córdoba Ruiz', ''],
    [
      'Ana Belén Fernández de Córdoba Ruiz, 600 000 001',
      'Ana Belén Fernández de Córdoba Ruiz',
      'Ana Belén',
    ],
    ['Mar Primera, 600 000 001', 'Mar Primera', 'Mar'],
    ['Ángel Tarde 600 000 001', 'Ángel Tarde', 'Ángel'],
  ] as const) {
    const { di } = empezar();
    di('pinchazo el jueves a las 10');
    assert.deepEqual(resumen(di(mensaje, { nombre: delModelo })), con({ 3: nombre }), mensaje);
  }
});

test('15. un teléfono se entiende se agrupe como se agrupe, y si no vale se dice', () => {
  for (const telefono of [
    '6 0 0 1 2 3 4 5 7',
    '60 01 23 457',
    '600-12-34-57',
    'seis cero cero uno dos tres cuatro cinco siete',
  ]) {
    assert.equal(lee(telefono, 'datos').telefono, '600123457', telefono);
  }
  const { di } = empezar();
  di('pinchazo el jueves a las 10, soy Ana Ruiz', DE_ANA);
  assert.match(di('123'), /no parece completo.*nueve cifras/);
});

test('16 y 17. nombrar otro servicio lo cambia, y sustituirlo no es pedir los dos', () => {
  for (const mensaje of [
    'no quiero un pinchazo, quiero una puesta a punto',
    'quita el pinchazo y ponme una puesta a punto',
    'ya no pinchazo, ahora puesta a punto',
    'en vez del pinchazo, una puesta a punto',
    'mejor una puesta a punto',
    'cámbiala a puesta a punto',
    'sí, pero una puesta a punto',
    'quería decir puesta a punto',
  ]) {
    for (const servicio of ['', 'pinchazo', 'puesta-a-punto']) {
      for (const clave of ['reservar', 'dejarlo', 'confirmar']) {
        const respuesta = conResumen().di(mensaje, { claves: [clave], servicio });
        const caso = `${clave}, ${servicio}: ${mensaje}`;
        assert.deepEqual(resumen(respuesta), con({ 0: 'Puesta a punto' }), caso);
        assert.doesNotMatch(respuesta, /un solo servicio/, caso);
      }
    }
  }
  assert.match(conResumen().di('no quiero un pinchazo'), /¿Qué servicio necesitas\?/);
  assert.match(empezar().di('Quiero cita para un pinchazo'), /¿Qué día y a qué hora/);
  // «No me va la cadena» es la avería, no un rechazo.
  assert.match(empezar().di('no me va la cadena, quiero cita'), /Cambio de cadena y piñones/);
});

test('18. «más tarde», «antes» y «al día siguiente» se cuentan desde lo que hay', () => {
  const horasDe = (mensaje: string) =>
    conResumen()
      .di(mensaje)
      .match(/\d\d:\d\d/g) ?? [];
  for (const mensaje of ['más tarde', 'algo más tarde', 'pues justo después']) {
    assert.ok(horasDe(mensaje).length && horasDe(mensaje).every((h) => h > '10:00'), mensaje);
  }
  for (const mensaje of ['más temprano', 'mejor antes']) {
    assert.deepEqual(horasDe(mensaje), ['09:30', '09:45'], mensaje);
  }
  for (const [mensaje, dia, hora] of [
    ['una hora más tarde', 'jueves 4 de febrero', '11:00'],
    ['media hora antes', 'jueves 4 de febrero', '09:30'],
    ['al día siguiente', 'viernes 5 de febrero', '10:00'],
    ['un día después', 'viernes 5 de febrero', '10:00'],
    ['el día anterior', 'miércoles 3 de febrero', '10:00'],
    ['una semana después', 'jueves 11 de febrero', '10:00'],
  ] as const) {
    assert.deepEqual(resumen(conResumen().di(mensaje)), con({ 1: dia, 2: hora }), mensaje);
  }
  assert.deepEqual(resumen(conResumen().di('luego te digo algo más tarde')), IGUAL);
});

test('19. otras formas de decir el día', () => {
  for (const [mensaje, esperado] of [
    ['mejor de hoy en ocho', '2027-02-08'],
    ['de hoy en quince días', '2027-02-15'],
    ['pasado', '2027-02-03'],
    ['mejor pasado, a las 10', '2027-02-03'],
    ['mñn', '2027-02-02'],
    ['el jeuves', '2027-02-04'],
    ['el vienes', '2027-02-05'],
    ['el miércloes', '2027-02-03'],
  ] as const) {
    assert.deepEqual(leer(mensaje, { hoy }).fechas, [esperado], mensaje);
  }
  assert.deepEqual(leer('me llamo Ana Martos', { hoy }).fechas, []);
});

test('20. los periodos no se salen de lo pedido', () => {
  for (const [mensaje, desde, hasta] of [
    ['antes del viernes', '2027-02-01', '2027-02-04'],
    ['puedo hasta el viernes', '2027-02-01', '2027-02-05'],
    ['después del 9 de febrero', '2027-02-10', undefined],
    ['a partir del 9', '2027-02-09', undefined],
    ['no puedo antes del viernes', '2027-02-05', undefined],
    ['estoy de viaje hasta el jueves', '2027-02-05', undefined],
    ['a principios de la semana que viene', '2027-02-08', '2027-02-10'],
    ['a finales de la semana que viene', '2027-02-11', '2027-02-14'],
    ['a finales de mes', '2027-02-21', '2027-02-28'],
  ] as const) {
    const leido = leer(mensaje, { hoy });
    assert.deepEqual(leido.fechas, [], mensaje);
    assert.equal(leido.periodo?.desde, desde, mensaje);
    if (hasta) assert.equal(leido.periodo?.hasta, hasta, mensaje);
  }
  const { fechas, rango } = leer('mañana a media mañana', { hoy });
  assert.deepEqual([fechas, rango], [['2027-02-02'], { desde: '11:00', hasta: '13:00' }]);
  assert.deepEqual(leer('gracias, hasta mañana', { hoy }).fechas, []);
  assert.doesNotMatch(empezar().di('pinchazo antes del viernes'), /viernes/i);
});

test('21. siempre queda claro si hay cita y cuál', () => {
  for (const clave of ['privado', 'dejarlo', 'cita_existente']) {
    const { di } = empezar();
    assert.match(
      di('Anula lo del jueves', { claves: [clave] }),
      /no he cambiado ni cancelado nada/,
    );
    for (const cortesia of ['saludo', 'despedida']) {
      assert.match(di('¿Ya está?', { claves: [cortesia] }), /no he cambiado ni cancelado nada/);
    }
  }
  const { di } = empezar();
  const pregunta = di('Me pasáis la puesta a punto el miércoles, ¿cuánto es?', {
    claves: ['horario'],
  });
  assert.match(pregunta, /35.*miércoles 3 de febrero.*¿A qué hora/s);
  assert.match(di('gracias', { claves: ['despedida'] }), /aún no está reservada/);

  const hecha = conResumen();
  hecha.di('sí', { claves: ['confirmar'] });
  for (const mensaje of ['repíteme la cita', 'recuérdame los datos']) {
    for (const clave of ['privado', 'sin_dato']) {
      const respuesta = hecha.di(mensaje, { claves: [clave] });
      assert.match(respuesta, /ya está reservada:.*Código: .*10:00/s, mensaje);
      assert.doesNotMatch(respuesta, /otras personas|no está entre los datos/, mensaje);
    }
  }
  assert.deepEqual(resumen(conResumen().di('repíteme los datos', { claves: ['privado'] })), IGUAL);
});

test('22. «8:00» es la de la mañana cuando se pregunta cuál, y si está cogida se dice', () => {
  const { di } = empezar(peluqueria);
  assert.match(di('un corte mañana a las 8:00'), /08:00 y 20:00/);
  assert.match(di('8:00'), /a las 08:00: esa hora está libre/);
  const otra = empezar(peluqueria);
  otra.ocupar('08:30');
  assert.match(otra.di('un corte mañana a las 8:30'), /A las 08:30 no queda sitio.*20:30/s);
});

test('23. si en el rato que quiere no queda sitio propone otros días, sin dar vueltas', () => {
  const clinica = {
    ...peluqueria,
    diasCerrados: [],
    horario: {
      ...peluqueria.horario,
      miercoles: [{ abre: '12:00', cierra: '15:00' }],
    },
  };
  const { di } = empezar(clinica);
  di('un corte el miércoles');
  const respuesta = di('no puedo después de las 12');
  assert.match(respuesta, /El miércoles 3 de febrero a esas horas no me queda nada libre/);
  const ofrecidas = respuesta.match(/^- .*$/gm)?.join('\n') ?? '';
  assert.doesNotMatch(ofrecidas, /1[2-9]:\d\d|Miércoles/);
  assert.match(di('la que sea'), /a las 08:00: esa hora está libre/);
  // Si ningún día hay sitio a esa hora, lo dice y ofrece otras: insistir no lleva a ninguna parte.
  const nunca = empezar(clinica);
  assert.match(nunca.di('un corte, no puedo antes de las 10 de la noche'), /A otras, sí/);
  assert.match(nunca.di('la que sea'), /esa hora está libre/);
});

test('25. casos sueltos', () => {
  for (const claves of [['reservar'], ['reservar', 'horario'], ['horario']]) {
    const respuesta = conResumen().di('¿El sábado abrís por la tarde?', { claves });
    assert.match(respuesta, /sábado 6 de febrero abrimos de 10:00 a 13:30/);
    assert.deepEqual(resumen(respuesta), IGUAL);
  }
  const respuesta = conResumen().di('El miércoles, y si no el viernes');
  assert.deepEqual(resumen(respuesta), con({ 1: 'miércoles 3 de febrero' }));
  const cerrado = conResumen().di('El domingo, y si no el viernes');
  assert.match(cerrado, /domingo 7 de febrero no puede ser/);
  assert.deepEqual(resumen(cerrado), con({ 1: 'viernes 5 de febrero' }));
  assert.match(
    empezar(peluqueria).di('Quiero cortarme el pelo y teñirme mañana', { servicio: 'corte' }),
    /un solo servicio.*corte de pelo.*con tinte completo/,
  );
});

test('ninguna de estas frases reserva por sí sola', () => {
  const entiende: Entiende = { claves: ['confirmar'], ...DE_ANA };
  for (const mensaje of [
    'el miércoles me va mejor que el jueves',
    'El teléfono es 600000002, no 600000001',
    'es para mi amiga Eva Mora',
    '¿quién viene mañana?',
    'una hora más tarde',
  ]) {
    const { di, citas } = empezar();
    di(TODO, DE_ANA);
    di(mensaje, entiende);
    assert.deepEqual(citas(), [], mensaje);
    di('sí', entiende);
    assert.equal(citas()[0]?.tipo, CITA_DE_ANA.tipo);
  }
});
