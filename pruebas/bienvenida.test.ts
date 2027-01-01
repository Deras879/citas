import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { entenderBoton } from '../src/opciones.ts';
import { RAIZ } from '../src/rutas.ts';
import { empezar, TODO, taller } from './charla.ts';

/** Los botones de la bienvenida se pueden pulsar siempre: aquí, en cada punto de la conversación. */

const EN_LA_PAGINA = [
  ...readFileSync(join(RAIZ, 'web', 'index.html'), 'utf8').matchAll(/data-dice="([^"]+)"/g),
].map((m) => m[1] ?? '');

/** Todo lo que el modelo puede creer al leer el texto de un botón. */
const CREE = 'reservar sin_dato privado ajeno persona queja dejarlo cita_existente saludo despedida'
  .split(' ')
  .concat('confirmar', 'horario', 'servicio_pinchazo');

type Charla = ReturnType<typeof empezar>;
const RESERVADA = [TODO, 'sí'];
/** Lo que se ha dicho antes de pulsar. `{código}` es el de la cita que se acaba de reservar. */
const MOMENTOS: Record<string, string[]> = {
  'al empezar': [],
  'pidiendo el servicio': ['Quiero una cita'],
  'pidiendo el día': ['Quiero cita para un pinchazo'],
  'pidiendo la hora': ['Quiero cita para un pinchazo mañana'],
  'pidiendo el nombre': ['Quiero cita para un pinchazo mañana a las 10'],
  'con el resumen delante': [TODO],
  'tras un «no» al resumen': [TODO, 'no'],
  'con la cita reservada': RESERVADA,
  'con la cita movida': [...RESERVADA, 'mueve mi cita al jueves a las 12:00', 'sí'],
  'con la cita cancelada': [...RESERVADA, 'cancela mi cita', 'sí'],
  'viendo su cita': [...RESERVADA, '{código}'],
  'con «¿La muevo?» delante': [...RESERVADA, 'mueve mi cita al jueves a las 12:00'],
  'con «¿La cancelo?» delante': [...RESERVADA, 'cancela mi cita'],
  'con dos citas': [
    ...RESERVADA,
    'Quiero otra cita para una puesta a punto el jueves a las 11',
    'sí',
  ],
  'esperando el código': ['Quiero mover mi cita'],
  'pidiendo el motivo del aviso': ['Avisa al dueño'],
  'con un aviso guardado': ['avisa al dueño de que la rueda cojea', '600 000 001'],
};

function llegarA(momento: string): Charla {
  const charla = empezar();
  let codigo = '';
  for (const mensaje of MOMENTOS[momento] ?? []) {
    const respuesta = charla.di(mensaje.replace('{código}', codigo), {
      claves: [/avisa/i.test(mensaje) ? 'persona' : 'reservar'],
      nombre: mensaje === TODO ? 'Ana Ruiz' : '',
    });
    codigo = respuesta.match(/Código: (\S+)/)?.[1] ?? codigo;
  }
  return charla;
}

/** Lo que tiene que contestar cada botón, esté donde esté la conversación. */
const CONTESTA: Record<string, (momento: string) => RegExp> = {
  '¿Qué servicios y precios hay?': () =>
    /Puesta a punto: 35\s€.*Cambio de cadena y piñones: 64,50/s,
  '¿Cuál es el horario?': () => /Lunes a viernes: de 09:30/,
  'Quiero una cita': (momento) => {
    if (/reservada|movida|dos citas/.test(momento)) return /«quiero otra cita»\.$/;
    return /¿Qué servicio|[Qq]ué servicio necesitas|¿Qué día|¿A qué hora|¿A qué nombre|¿La reservo\?|«quiero otra cita»/;
  },
  'Quiero mover mi cita': () =>
    /necesito su código|¿Qué día|¿A qué hora|¿Cuál quieres mover|¿La muevo\?/,
  'Quiero cancelar mi cita': () => /necesito su código|¿La cancelo\?|¿Cuál quieres cancelar/,
  'Avisa al dueño': () => /teléfono o correo|¿Puede contestarte|El aviso ya está guardado/,
};

test('todos los botones de la página se entienden sin el modelo', () => {
  assert.deepEqual(EN_LA_PAGINA.sort(), Object.keys(CONTESTA).sort());
  for (const dice of EN_LA_PAGINA) assert.ok(entenderBoton(dice, '', taller), dice);
  // Lo que escribe el cliente a su manera lo sigue entendiendo el modelo.
  assert.equal(entenderBoton('quiero una cita el martes', '', taller), undefined);
  assert.equal(entenderBoton('Otra hora', '', taller), undefined);
});

for (const [dice, contesta] of Object.entries(CONTESTA)) {
  test(`«${dice}» contesta lo suyo en cualquier momento, crea el modelo lo que crea`, () => {
    for (const momento of Object.keys(MOMENTOS)) {
      for (const clave of CREE) {
        const charla = llegarA(momento);
        const antes = charla.citas();
        const respuesta = charla.di(dice, { claves: [clave] });
        const donde = `${momento}, ${clave}: ${respuesta}`;
        assert.match(respuesta, contesta(momento), donde);
        assert.doesNotMatch(respuesta, /no está entre los datos|no nos entendemos/, donde);
        assert.deepEqual(charla.citas(), antes, 'pulsar un botón de la bienvenida no cambia nada');
      }
    }
  });
}

test('con una cita reservada se puede pedir otra con botones, o insistiendo', () => {
  for (const segundo of ['Quiero otra cita', 'Quiero una cita', 'quiero cita']) {
    const charla = llegarA('con la cita reservada');
    charla.di('Quiero una cita', { claves: ['cita_existente'] });
    assert.match(charla.di(segundo, { claves: ['reservar'] }), /¿Qué servicio/, segundo);
    charla.di('Puesta a punto');
    charla.di('El miércoles 3 de febrero a las 10:30');
    assert.match(charla.di('Sí, resérvala'), /^Cita reservada\./);
    assert.equal(charla.citas().length, 2);
  }
});

test('si la cita que tenía ya ha pasado, pedir una es pedir otra', () => {
  const charla = llegarA('con la cita reservada');
  charla.pasar(3 * 24 * 60);
  assert.match(charla.di('Quiero una cita'), /¿Qué servicio/);
});

test('el horario y los precios se contestan aunque se pregunten de otra forma y el modelo no lo vea', () => {
  for (const momento of ['al empezar', 'con la cita reservada', 'esperando el código']) {
    for (const [mensaje, contesta] of [
      ['¿qué precios tenéis?', /35\s€.*64,50/s],
      ['¿cuáles son los servicios?', /35\s€.*64,50/s],
      ['dime los precios', /35\s€.*64,50/s],
      ['¿a qué hora abrís?', /Lunes a viernes/],
    ] as const) {
      const respuesta = llegarA(momento).di(mensaje, { claves: ['sin_dato'] });
      assert.match(respuesta, contesta, `${momento}: ${mensaje}`);
      assert.doesNotMatch(respuesta, /Hay algo en tu mensaje/, `${momento}: ${mensaje}`);
    }
  }
});
