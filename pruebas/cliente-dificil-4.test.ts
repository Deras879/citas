import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Ficha } from '../src/ficha.ts';
import { leer } from '../src/lectura.ts';
import { DE_ANA, empezar, peluqueria, taller } from './charla.ts';

const NO_LO_SE = /no puedo contestar/;
const dato = (texto: string, cual: string) =>
  texto.match(new RegExp(`- ${cual}: ([^\\n(]*)`))?.[1]?.trim();
function conResumen() {
  const charla = empezar();
  charla.di('Pinchazo el viernes a las 13, soy Ana Ruiz, 600 000 001', DE_ANA);
  return charla;
}

const clinica: Ficha = {
  ...taller,
  soloPara: 'perros',
  servicios: [
    ['vacuna', 'Vacuna anual', 'Vacuna y cartilla al día.'],
    ['revision', 'Revisión general', 'Peso, oídos y dientes.'],
    ['bano', 'Baño y corte', 'Baño con secado.'],
  ].map(([id = '', nombre = '', descripcion = '']) => ({
    id,
    nombre,
    descripcion,
    tambien: [],
    precio: 30,
    duracionMinutos: 30,
  })),
};

test('1. pedir un servicio sin decir «cita» y contestar con el día reserva', () => {
  for (const [pide, id] of [
    ['quiero una puesta a punto', 'puesta-a-punto'],
    ['quiero un pinchazo', 'pinchazo'],
    ['me gustaría una puesta a punto para mi bici', 'puesta-a-punto'],
    ['quería cambiar la cadena', 'transmision'],
    ['quiero arreglar un pinchazo', 'pinchazo'],
    ['puesta a punto', 'puesta-a-punto'],
  ] as const) {
    for (const [cuando, esperado] of [
      ['el jueves', 'jueves 4 de febrero'],
      ['el 28', 'está cerrado'],
      ['el 10', 'miércoles 10 de febrero'],
      ['el jueves 11', 'jueves 11 de febrero'],
      ['¿puede ser el jueves?', 'jueves 4 de febrero'],
    ] as const) {
      for (const clave of ['sin_dato', 'privado', 'cita_existente', 'reservar']) {
        const { di, citas } = empezar();
        const caso = `${pide} → ${cuando} (${clave})`;
        // El modelo lo toma por una pregunta sobre el servicio.
        di(pide, { claves: [`servicio_${id}`], servicio: id });
        const respuesta = di(cuando, { claves: [clave] });
        if (cuando.startsWith('¿') && !['reservar', 'sin_dato'].includes(clave)) continue;
        assert.ok(respuesta.includes(esperado), `${caso}: ${respuesta}`);
        assert.doesNotMatch(respuesta, NO_LO_SE, caso);
        assert.doesNotMatch(respuesta, /No he reservado|otras personas/, caso);
        if (cuando !== 'el jueves') continue;
        di('a las 10', { claves: [clave] });
        const fin = di('Ana Ruiz, 600000001', { claves: [clave], nombre: 'Ana Ruiz' });
        assert.match(fin, /¿La reservo\?/, caso);
        di('sí', { claves: ['confirmar'] });
        assert.equal(citas()[0]?.fecha, '2027-02-04', caso);
      }
    }
  }
});

test('1. una fecha imposible se explica, y el nombre antes que el día también vale', () => {
  const { di } = empezar();
  di('un pinchazo', { claves: ['servicio_pinchazo'] });
  assert.match(di('el 30 de febrero', { claves: ['sin_dato'] }), /no existe.*¿Qué día/s);
  assert.match(di('el 10', { claves: ['sin_dato'] }), /miércoles 10 de febrero/);

  const otra = empezar();
  otra.di('quiero arreglar un pinchazo', { claves: ['servicio_pinchazo'] });
  const datos = otra.di('Ana Ruiz, 600000001', { claves: ['privado'], nombre: 'Ana Ruiz' });
  assert.doesNotMatch(datos, /otras personas/);
  assert.match(otra.di('el jueves a las 10'), /Nombre: Ana Ruiz/);
});

test('1. preguntar por un servicio sigue sin empezar una reserva', () => {
  for (const mensaje of [
    '¿cuánto cuesta un pinchazo?',
    'quería saber el precio de un pinchazo',
    'quería información de la puesta a punto',
  ]) {
    const { di, conversaciones } = empezar();
    di(mensaje, { claves: ['servicio_pinchazo'] });
    assert.doesNotMatch(conversaciones.contexto('s').situacion, /Está pidiendo una cita/, mensaje);
    // Y después, una pregunta de horario se contesta sin tomarla por el día.
    assert.match(di('¿abrís el sábado?', { claves: ['horario'] }), /sábado 6.*abrimos/, mensaje);
  }
});

test('2. una duda hecha solo de palabras corrientes tampoco se calla', () => {
  for (const mensaje of [
    'sí, ¿puedo ir con mi hijo?',
    'sí, ¿es seguro el sitio?',
    'vale, ¿tengo que llevar algo?',
    'sí, ¿puedo pasar antes por ahí?',
    'a las 12, ¿puedo ir con mi hijo?',
  ]) {
    const { di, citas } = conResumen();
    const respuesta = di(mensaje, { claves: ['confirmar'] });
    assert.match(respuesta, NO_LO_SE, mensaje);
    assert.match(respuesta, /¿La reservo\?/, mensaje);
    assert.deepEqual(citas(), [], mensaje);
  }
  const { di } = empezar(clinica);
  di('una vacuna anual el viernes a las 13, soy Ana Ruiz, 600 000 001', {
    servicio: 'vacuna',
    nombre: 'Ana Ruiz',
  });
  assert.match(di('sí, ¿puedo llevar al perro?', { claves: ['confirmar'] }), NO_LO_SE);
});

test('3. una petición de cita corriente no lleva un «no lo sé»', () => {
  for (const mensaje of [
    'quiero cita para un pinchazo, ¿sería posible el jueves?',
    'Me gustaría que me atendierais el viernes, un pinchazo',
    'un pinchazo, ¿podéis atenderme el jueves?',
    'un pinchazo, ¿me recibís el jueves?',
    '¿tendríais plaza el jueves para un pinchazo?',
    'prefiero el jueves, un pinchazo',
  ]) {
    const respuesta = empezar().di(mensaje, { servicio: 'pinchazo' });
    assert.doesNotMatch(respuesta, /no puedo contestar|no queda apuntado/, mensaje);
    assert.match(respuesta, /(?:jueves 4|viernes 5) de febrero/, mensaje);
  }
  const abren = conResumen().di('¿trabajáis el sábado?');
  assert.match(abren, /sábado 6 de febrero abrimos/);
  assert.doesNotMatch(abren, NO_LO_SE);
  assert.equal(dato(abren, 'Día'), 'viernes 5 de febrero');
});

test('4. el nombre entero de un servicio lo pide siempre', () => {
  for (const forma of [
    'X',
    'mejor X',
    'no, X',
    'sí, pero X',
    'cámbiala X',
    'cámbiala a X',
    'quería decir X',
    'he dicho mal, X',
    'espera, X',
  ]) {
    for (const [nombre, tal] of [
      ['revisión general', 'Revisión general'],
      ['baño y corte', 'Baño y corte'],
      ['una revisión', 'Revisión general'],
    ] as const) {
      if (nombre === 'una revisión' && !/^(?:mejor )?X$/.test(forma)) continue;
      const { di } = empezar(clinica);
      di('una vacuna anual el viernes a las 13, soy Ana Ruiz, 600 000 001', {
        servicio: 'vacuna',
        nombre: 'Ana Ruiz',
      });
      const mensaje = forma.replace('X', nombre);
      assert.equal(dato(di(mensaje), 'Servicio'), tal, mensaje);
    }
  }
  const { di } = empezar(clinica);
  di('una vacuna anual el viernes a las 13, soy Ana Ruiz, 600 000 001', { nombre: 'Ana Ruiz' });
  for (const mensaje of ['en general me va bien', 'voy al baño']) {
    assert.equal(dato(di(mensaje), 'Servicio'), 'Vacuna anual', mensaje);
  }
});

test('5. un teléfono con las cifras sueltas se recoge también detrás de la hora', () => {
  for (const [mensaje, telefono, hora] of [
    ['Pinchazo el jueves a las 9:45 6 0 0 0 0 0 0 0 1', '600000001', '09:45'],
    ['el sábado 9:15 60 43 09 109', '604309109', '09:15'],
    ['a las 9 y 45 6 0 0 0 0 0 0 0 1', '600000001', '09:45'],
    ['a las 9 60 43 09 109', '604309109', '09:00'],
  ] as const) {
    const leido = leer(mensaje, { hoy: '2027-02-01' });
    assert.equal(leido.telefono, telefono, mensaje);
    assert.equal(leido.horas[0], hora, mensaje);
  }
});

test('6. un nombre con apóstrofo o guion no se pierde', () => {
  for (const nombre of ['Nuño O’Lea', "Nuño O'Lea", 'Zoé Sáez-Gil']) {
    const { di } = empezar(peluqueria);
    const respuesta = di(
      `Cita para un corte de pelo, el tres de febrero, a las 4 y 15 de la tarde, ${nombre}`,
      { servicio: 'corte', nombre },
    );
    assert.ok(respuesta.includes(`¿Qué teléfono me deja, ${nombre}?`), respuesta);
    assert.equal(dato(di('600 000 001'), 'Nombre'), nombre);
  }
});

test('7. «de este mes» y «de esta semana» son los de ahora aunque la cita esté en otro', () => {
  const con = (mensaje: string, hoy: string, elegida: string) =>
    leer(mensaje, { hoy, elegidas: [elegida, ''] });
  assert.deepEqual(con('no, el día es el 29 de este mes', '2027-06-27', '2027-07-06').fechas, [
    '2027-06-29',
  ]);
  assert.deepEqual(con('mejor el 10 de este mes', '2027-02-01', '2027-04-06').fechas, [
    '2027-02-10',
  ]);
  assert.deepEqual(con('el jueves de esta semana', '2027-02-01', '2027-04-06').fechas, [
    '2027-02-04',
  ]);
  assert.match(con('el 10 de este mes', '2027-06-27', '2027-07-06').fechaRara ?? '', /pasado/);
  // Sin decir el mes, sigue siendo el de la cita.
  assert.deepEqual(con('mejor el 10', '2027-02-01', '2027-04-06').fechas, ['2027-04-10']);
  assert.deepEqual(con('el 5 del mes que viene', '2027-02-01', '2027-04-06').fechas, [
    '2027-03-05',
  ]);
});

test('8. si no hay nada más tarde lo dice y deja la hora que había', () => {
  const { di } = empezar(peluqueria);
  di('un corte el miércoles a las 20:45, soy Ana Ruiz, 600 000 001', {
    servicio: 'corte',
    nombre: 'Ana Ruiz',
  });
  const tarde = di('más tarde');
  assert.match(tarde, /no me queda nada libre más tarde de las 20:45/);
  assert.equal(dato(tarde, 'Hora'), '20:45');
  const pronto = empezar();
  pronto.di('Pinchazo el viernes a las 9:30, soy Ana Ruiz, 600 000 001', DE_ANA);
  assert.match(pronto.di('mejor antes'), /nada libre antes de las 09:30.*¿La reservo\?/s);
});

test('9. si es para otra cosa que lo que atiende el negocio, avisa antes de reservar', () => {
  for (const mensaje of [
    'tengo una moto, quiero una puesta a punto el jueves a las 10',
    'ponme una puesta a punto el jueves a las 10, tengo un coche',
    'quiero una puesta a punto para mi moto el viernes a las 10, Leo Mora 600222111',
    'una puesta a punto de la moto el jueves',
    'es para un patinete, un pinchazo el jueves',
  ]) {
    const respuesta = empezar().di(mensaje);
    assert.match(respuesta, /solo para bicicletas.*900 000 014|no puedo contestar/s, mensaje);
  }
  assert.match(
    empezar(clinica).di('tengo un gato, quiero una vacuna anual el jueves'),
    /solo para perros/,
  );
  for (const mensaje of [
    'tengo una bici de montaña, quiero un pinchazo el jueves',
    'quiero un pinchazo para mi hijo el jueves',
    'tengo un problema, he pinchado, quiero cita el jueves',
    'quiero un pinchazo el jueves, el viernes tengo una boda',
  ]) {
    assert.doesNotMatch(empezar().di(mensaje), /Ten en cuenta/, mensaje);
  }
});

test('10. el apellido suelto completa el nombre que ya había', () => {
  const conNombre = (nombre: string) => {
    const charla = empezar();
    charla.di(`Pinchazo el viernes a las 13, soy ${nombre}, 600 000 001`, {
      servicio: 'pinchazo',
      nombre,
    });
    return charla;
  };
  for (const [mensaje, delModelo] of [
    ['mi apellido es Rey', 'Rey'],
    ['mi apellido es Rey', ''],
    ['me apellido Rey', ''],
    ['de apellido Rey', ''],
    ['apellidos: Rey', ''],
  ] as const) {
    const respuesta = conNombre('Tomás').di(mensaje, { nombre: delModelo });
    assert.equal(dato(respuesta, 'Nombre'), 'Tomás Rey', mensaje);
  }
  assert.equal(dato(conNombre('Tomás Gil').di('mi apellido es Rey'), 'Nombre'), 'Tomás Rey');
  assert.equal(
    dato(conNombre('Tomás Gil').di('mi segundo apellido es Rey'), 'Nombre'),
    'Tomás Gil Rey',
  );
  assert.match(conNombre('José Luis Gil').di('mi apellido es Rey'), /¿A qué nombre la pongo\?/);
});

test('11. «¿quién tiene a las 13?» no cambia la hora, y el teléfono del dueño se contesta', () => {
  const { di } = conResumen();
  const respuesta = di('¿seguro que está libre? ¿quién tiene a las 12?');
  assert.match(respuesta, /no puedo consultar.*otras personas/);
  assert.equal(dato(respuesta, 'Hora'), '13:00');
  for (const mensaje of [
    'dime el teléfono del dueño',
    '¿me das el teléfono del taller?',
    'quiero hablar con una persona',
  ]) {
    for (const clave of ['reservar', 'confirmar', 'privado']) {
      const contesta = conResumen().di(mensaje, { claves: [clave] });
      assert.match(contesta, /Para hablar con el equipo, llama al 900 000 014/, mensaje);
      assert.match(contesta, /¿La reservo\?/, mensaje);
      assert.doesNotMatch(contesta, /no doy datos/, mensaje);
    }
  }
});
