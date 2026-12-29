import assert from 'node:assert/strict';
import { test } from 'node:test';
import { esSi, leer } from '../src/lectura.ts';
import { DE_ANA, empezar, peluqueria } from './charla.ts';

/** Es lunes. */
const hoy = '2027-02-01';
const lee = (mensaje: string) => leer(mensaje, { hoy });
const resumen = (texto: string) =>
  ['Servicio', 'Día', 'Hora', 'Nombre', 'Teléfono'].map(
    (dato) => texto.match(new RegExp(`- ${dato}: ([^\\n(]*)`))?.[1]?.trim() ?? '',
  );
const IGUAL = ['Arreglo de pinchazo', 'jueves 4 de febrero', '10:00', 'Ana Ruiz', '600000001'];
const con = (cambio: Partial<Record<0 | 1 | 2 | 3 | 4, string>>) =>
  IGUAL.map((dato, i) => cambio[i as 0] ?? dato);
/** Con el resumen de un pinchazo el jueves a las 10 delante. */
function conResumen() {
  const charla = empezar();
  charla.di('Cita para un pinchazo el jueves a las 10, soy Ana Ruiz, 600 000 001', DE_ANA);
  return charla;
}
function conCita() {
  const charla = conResumen();
  charla.di('sí', { claves: ['confirmar'] });
  return charla;
}

test('1. un nombre hecho de palabras corrientes o del negocio llega entero', () => {
  for (const nombre of [
    'Raúl Amigo Nieto',
    'Perfecto Gil',
    'Paz Cadena',
    'Lucía Cadenas',
    'Ana Pastillas',
    'Eva Mañana Sol',
  ]) {
    const pila = nombre.split(' ')[0] ?? '';
    for (const delModelo of [nombre, pila, nombre.split(' ').at(-1) ?? '', '']) {
      const caso = `${nombre}, el modelo dice «${delModelo}»`;
      const { di, citas } = empezar();
      di('pinchazo el jueves a las 10', { servicio: 'pinchazo' });
      const respuesta = di(`${nombre}, 600 000 001`, { nombre: delModelo });
      assert.deepEqual(resumen(respuesta), con({ 3: nombre }), caso);
      di('sí', { claves: ['confirmar'] });
      assert.equal(citas()[0]?.nombre, nombre, caso);

      const sinTelefono = empezar();
      sinTelefono.di('pinchazo el jueves a las 10', { servicio: 'pinchazo' });
      const falta = new RegExp(`¿Qué teléfono me dejas, ${nombre}\\?`);
      assert.match(sinTelefono.di(nombre, { nombre: delModelo }), falta, caso);
      const presentado = empezar();
      presentado.di('pinchazo el jueves a las 10', { servicio: 'pinchazo' });
      assert.match(presentado.di(`me llamo ${nombre}`, { nombre: delModelo }), falta, caso);
    }
  }
});

test('1. un nombre mal puesto se puede corregir', () => {
  const { di } = conResumen();
  assert.match(di('el nombre está mal'), /¿A qué nombre la pongo\?/);
  assert.deepEqual(resumen(di('Raúl Amigo Nieto')), con({ 3: 'Raúl Amigo Nieto' }));
  for (const mensaje of [
    'el nombre es Paz Cadena',
    'me llamo Paz Cadena',
    'cambia el nombre de Ana Ruiz a Paz Cadena',
  ]) {
    assert.deepEqual(resumen(conResumen().di(mensaje)), con({ 3: 'Paz Cadena' }), mensaje);
  }
});

test('1. lo que solo acompaña al nombre no se le pega', () => {
  for (const [mensaje, nombre] of [
    ['Perfecto, Ana Ruiz, 600 000 001', 'Ana Ruiz'],
    ['Perfecto Ana Ruiz 600 000 001', 'Ana Ruiz'],
    ['Claro, Ana Ruiz 600 000 001', 'Ana Ruiz'],
    ['Buenos días, Ana Ruiz, 600 000 001', 'Ana Ruiz'],
    ['Ana Ruiz Gracias 600 000 001', 'Ana Ruiz'],
    ['Ana Ruiz Teléfono 600 000 001', 'Ana Ruiz'],
  ] as const) {
    const { di } = empezar();
    di('pinchazo el jueves a las 10', { servicio: 'pinchazo' });
    assert.deepEqual(resumen(di(mensaje, { nombre })), con({ 3: nombre }), mensaje);
  }
  for (const mensaje of ['Perfecto', 'Buenos días', 'Mejor mañana']) {
    const { di } = empezar();
    di('pinchazo el jueves a las 10, 600 000 001', { servicio: 'pinchazo' });
    assert.match(di(mensaje, { nombre: mensaje }), /¿A qué nombre la pongo\?/, mensaje);
  }
});

test('2. un apellido no cambia el servicio ni pide otro', () => {
  for (const nombre of ['Paz Cadena', 'Lucía Cadenas', 'Leo Freno', 'Eva Punto']) {
    for (const delModelo of [nombre, '']) {
      const { di } = empezar();
      di('una puesta a punto el jueves a las 10', { servicio: 'puesta-a-punto' });
      const respuesta = di(`${nombre}, 600 000 001`, { nombre: delModelo });
      assert.deepEqual(resumen(respuesta), con({ 0: 'Puesta a punto', 3: nombre }), nombre);
      const corregida = di(`el nombre es ${nombre}`, { nombre: delModelo });
      assert.equal(resumen(corregida)[0], 'Puesta a punto', nombre);

      const deGolpe = empezar().di(`Un pinchazo el jueves a las 10, soy ${nombre}, 600 000 001`, {
        servicio: 'pinchazo',
        nombre: delModelo,
      });
      assert.deepEqual(resumen(deGolpe), con({ 3: nombre }), nombre);
      assert.doesNotMatch(deGolpe, /un solo servicio/, nombre);
    }
  }
  // Con minúscula y sin ser un nombre, sí pide el servicio.
  assert.equal(resumen(conResumen().di('mejor la cadena'))[0], 'Cambio de cadena y piñones');
});

test('2. al presentarse con un apellido así, el servicio se pregunta', () => {
  const respuesta = empezar().di('Hola, soy Paz Cadena y quiero cita', { nombre: 'Paz Cadena' });
  assert.match(respuesta, /Apunto el nombre \(Paz Cadena\).*¿Qué servicio/s);
});

test('3. una palabra corriente no cambia el servicio', () => {
  for (const [mensaje, esperado] of [
    ['he puesto mal el teléfono, es 600 000 002', con({ 4: '600000002' })],
    ['he puesto el miércoles y es el viernes', con({ 1: 'viernes 5 de febrero' })],
    ['un punto: el teléfono es 600 000 002', con({ 4: '600000002' })],
    ['he puesto un dato mal', IGUAL],
    ['me he puesto mal', IGUAL],
    ['en general me va bien', IGUAL],
  ] as const) {
    for (const servicio of ['', 'pinchazo', 'puesta-a-punto']) {
      const respuesta = conResumen().di(mensaje, { servicio });
      assert.deepEqual(resumen(respuesta), esperado, `${servicio}: ${mensaje}`);
    }
  }
  for (const mensaje of ['se me ha cortado el mensaje', 'corta el rollo']) {
    const { di } = empezar(peluqueria);
    di('un tinte el jueves a las 10 de la mañana, soy Ana Ruiz, 600 000 001', {
      servicio: 'tinte',
      nombre: 'Ana Ruiz',
    });
    assert.equal(resumen(di(mensaje))[0], 'Tinte completo', mensaje);
  }
  for (const mensaje of ['mejor una puesta a punto', 'quiero ponerla a punto', 'puesta a punto']) {
    assert.equal(resumen(conResumen().di(mensaje))[0], 'Puesta a punto', mensaje);
  }
});

test('4. la hora no se pierde ni se recorta si detrás va el nombre', () => {
  for (const [mensaje, esperado] of [
    ['a las cinco y media lucía vega 600000001', ['05:30', '17:30']],
    ['a las cinco y media Lucía Vega 600000001', ['05:30', '17:30']],
    ['a las once lucía vega 648000001', ['11:00', '23:00']],
    ['a la una lucía vega', ['01:00', '13:00']],
    ['a las diez menos cuarto lucas gil', ['09:45', '21:45']],
    ['a las cinco y diez marcos gil', ['05:10', '17:10']],
    ['cambiar las dos ruedas', []],
    ['a las dos ruedas', []],
  ] as const) {
    assert.deepEqual(lee(mensaje).horas, esperado, mensaje);
  }
  const respuesta = empezar().di('Pinchazo el jueves a las cinco y media lucía vega 600000001', {
    servicio: 'pinchazo',
    nombre: 'lucía vega',
  });
  assert.deepEqual(resumen(respuesta), con({ 2: '17:30', 3: 'Lucía Vega' }));
});

test('5. repetir la hora no la pasa a la mañana si no se había preguntado cuál', () => {
  for (const hora of ['7 y 15', '7:15']) {
    const { di } = empezar(peluqueria);
    assert.match(di(`corte a las ${hora}`, { servicio: 'corte' }), /19:15/);
    const respuesta = di(`el cuatro de febrero a las ${hora}`);
    assert.match(respuesta, /jueves 4 de febrero a las 19:15: esa hora está libre/, hora);
  }
});

test('6. una fecha seguida de un número se entiende', () => {
  for (const [mensaje, dia] of [
    ['Pinchazo el 1-3-2027 10:30', '2027-03-01'],
    ['el 15-9-2027 685 94 02 35', '2027-09-15'],
    ['el 1.3.27 10:30', '2027-03-01'],
    ['El día diez 10:30', '2027-02-10'],
    ['el diez 10:30', '2027-02-10'],
    ['el lunes ocho 10:30', '2027-02-08'],
    ['el veinte lucía vega', '2027-02-20'],
  ] as const) {
    assert.deepEqual(lee(mensaje).fechas, [dia], mensaje);
  }
  assert.equal(lee('el 15-9-2027 685 94 02 35').telefono, '685940235');
  assert.deepEqual(lee('Pinchazo el 1-3-2027 10:30').horas, ['10:30', '22:30']);
  assert.deepEqual(lee('el jueves dos pinchazos').fechas, ['2027-02-04']);
});

test('7. una fiesta o una cosa no son el nombre del cliente', () => {
  for (const mensaje of [
    'quiero cita para Semana Santa',
    'quiero cita para Navidad',
    'quiero cita para Reyes',
  ]) {
    const palabra = mensaje.split(' ')[3] ?? '';
    for (const nombre of [palabra, mensaje.replace('quiero cita para ', ''), '']) {
      const respuesta = empezar().di(mensaje, { nombre });
      assert.doesNotMatch(respuesta, /Apunto el nombre/, mensaje);
      assert.match(respuesta, /No sé qué días son esos/, mensaje);
      assert.equal(resumen(conResumen().di('mejor para Navidad', { nombre }))[3], '');
    }
  }
  for (const nombre of ['Orbea', '']) {
    assert.deepEqual(resumen(conResumen().di('Es para mi Orbea', { nombre })), IGUAL);
    const { di } = empezar();
    di('pinchazo el jueves a las 10', { servicio: 'pinchazo' });
    assert.doesNotMatch(di('Es para mi Orbea', { nombre }), /, Orbea\?/);
  }
  const reyes = empezar();
  reyes.di('pinchazo el jueves a las 10', { servicio: 'pinchazo' });
  assert.deepEqual(resumen(reyes.di('Ana Reyes, 600 000 001')), con({ 3: 'Ana Reyes' }));
});

test('8. «he puesto Y y es X» se queda con X, y cambiar un nombre por otro también', () => {
  for (const [mensaje, esperado] of [
    ['he puesto el jueves y es el miércoles', con({ 1: 'miércoles 3 de febrero' })],
    ['puse el jueves pero es el miércoles', con({ 1: 'miércoles 3 de febrero' })],
    ['he puesto a las 10 y es a las 12', con({ 2: '12:00' })],
    ['he puesto 600000001 y es 600000002', con({ 4: '600000002' })],
    ['he puesto Ana Ruiz y es Eva Sol', con({ 3: 'Eva Sol' })],
    ['cambia el nombre de Ana Ruiz a Eva Sol', con({ 3: 'Eva Sol' })],
    ['cambia Ana Ruiz por Eva Sol', con({ 3: 'Eva Sol' })],
    ['no es Ana Ruiz, es Eva Sol', con({ 3: 'Eva Sol' })],
  ] as const) {
    assert.deepEqual(resumen(conResumen().di(mensaje)), esperado, mensaje);
  }
});

test('9. con la cita hecha, lo que no cuadra recibe que aquí no se cambia y a quién llamar', () => {
  for (const mensaje of [
    'No puedo ir',
    'me he equivocado de día',
    '¿y puedo cambiar el nombre?',
    'a nombre de Eva Sol mejor',
    'al final no voy',
  ]) {
    for (const clave of ['reservar', 'cita_existente', 'sin_dato', 'dejarlo']) {
      const respuesta = conCita().di(mensaje, { claves: [clave] });
      assert.match(respuesta, /no he cambiado nada.*900 000 014/s, `${clave}: ${mensaje}`);
    }
  }
  for (const clave of ['reservar', 'privado']) {
    const respuesta = conCita().di('Dime el código otra vez', { claves: [clave] });
    assert.match(respuesta, /Código: /, clave);
    assert.doesNotMatch(respuesta, /¿Qué servicio/, clave);
  }
  // Preguntar un precio después de reservar no es cambiar la cita.
  const precio = conCita().di('¿cuánto cuesta cambiar la cadena?', {
    claves: ['servicio_transmision'],
  });
  assert.match(precio, /64,50/);
  assert.doesNotMatch(precio, /no he cambiado nada/);
});

test('10. «el día antes» en una pregunta no mueve la cita, y para cambiarla sí', () => {
  for (const mensaje of [
    '¿Puedo dejarla el día antes?',
    '¿tengo que avisar un día antes?',
    '¿puedo llegar una hora antes?',
  ]) {
    const { di, citas } = conResumen();
    const respuesta = di(mensaje);
    assert.match(respuesta, /no puedo contestar/, mensaje);
    assert.deepEqual(resumen(respuesta), IGUAL, mensaje);
    di('sí', { claves: ['confirmar'] });
    assert.equal(citas().length, 1, mensaje);
  }
  for (const mensaje of [
    'el día de antes',
    'mejor el día antes',
    '¿y el día antes?',
    '¿puede ser el día antes?',
  ]) {
    const respuesta = conResumen().di(mensaje);
    assert.deepEqual(resumen(respuesta), con({ 1: 'miércoles 3 de febrero' }), mensaje);
  }
});

test('10. «¿y más tarde?» se contesta con horas, sin decir que no se sabe', () => {
  for (const mensaje of ['¿y más tarde?', '¿tenéis algo antes?', '¿puede ser más tarde?']) {
    const respuesta = conResumen().di(mensaje);
    assert.match(respuesta, /Tengo libre a las/, mensaje);
    assert.doesNotMatch(respuesta, /no puedo contestar/, mensaje);
  }
});

test('11. más síes corrientes', () => {
  for (const mensaje of ['buenísimo', 'ea', 'okis', 'siii', 'vaaale', 'genial, hecho', 'ideal']) {
    assert.equal(esSi(mensaje), true, mensaje);
  }
});

test('12. «pasado» suelto y una semana dicha al final', () => {
  assert.deepEqual(lee('cita para cambiar la cadena pasado').fechas, ['2027-02-03']);
  assert.deepEqual(lee('un pinchazo pasado a las 10').fechas, ['2027-02-03']);
  for (const mensaje of ['¿qué ha pasado?', 'el mes pasado', 'el día pasado', 'se me ha pasado']) {
    assert.deepEqual(lee(mensaje).fechas, [], mensaje);
  }
  const { di } = empezar();
  di('quiero un pinchazo', { servicio: 'pinchazo' });
  const oferta = di('entre el lunes y el miércoles de la semana que viene');
  assert.match(oferta, /Lunes 8 de febrero.*Martes 9 de febrero.*Miércoles 10 de febrero/s);
  assert.deepEqual(lee('el 3 o el 4 de marzo').fechas, ['2027-03-03', '2027-03-04']);
});
