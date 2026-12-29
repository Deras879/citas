import assert from 'node:assert/strict';
import { test } from 'node:test';
import { empezar } from './charla.ts';

const nombreDe = (respuesta: string) => respuesta.match(/- Nombre: (.*)/)?.[1];

/** Con el pinchazo del viernes a las 11 y el nombre ya dichos. Falta el teléfono. */
function conNombre() {
  const charla = empezar();
  charla.di('pinchazo el viernes a las 11', { servicio: 'pinchazo' });
  charla.di('Sara Lino', { nombre: 'Sara Lino' });
  return charla;
}

test('«soy de fuera» cuenta algo de quien escribe, y no cómo se llama', () => {
  for (const [frase, delModelo] of [
    ['soy de fuera, mi numero es +351 912 000 054', 'fuera'],
    ['soy cliente vuestro, 600 000 054', 'cliente vuestro'],
    ['soy nuevo aqui 600 000 054', 'nuevo'],
    ['soy zurdo, 600 000 054', 'zurdo'],
    ['600 000 054, soy muy despistada', 'despistada'],
    ['soy de Villarrueda, 600 000 054', 'Villarrueda'],
    ['soy vegetariano y mi tel es 600 000 054', 'vegetariano'],
  ] as const) {
    for (const nombre of [delModelo, '']) {
      assert.equal(nombreDe(conNombre().di(frase, { nombre })), 'Sara Lino', frase);
    }
  }
  // Sin nombre todavía, se pregunta.
  for (const frase of ['soy nuevo aqui, 600 000 025', 'soy cliente vuestro 600 000 025']) {
    const { di } = empezar();
    di('pinchazo el viernes a las 11', { servicio: 'pinchazo' });
    assert.match(di(frase, { nombre: 'nuevo' }), /¿A qué nombre la pongo\?/, frase);
  }
});

test('un nombre dicho tras «soy» sigue valiendo, también en minúsculas', () => {
  for (const [frase, nombre, esperado] of [
    ['soy Luis Gil, 600 000 054', 'Luis Gil', 'Luis Gil'],
    ['soy luis gil, 600 000 054', 'luis gil', 'Luis Gil'],
    ['soy cliente vuestro, Luis Gil, 600 000 054', 'Luis Gil', 'Luis Gil'],
    ['Nadia El Amrani, 600 000 054', 'Nadia El Amrani', 'Nadia El Amrani'],
  ] as const) {
    assert.equal(nombreDe(conNombre().di(frase, { nombre })), esperado, frase);
  }
  const { di } = empezar();
  di('pinchazo el viernes a las 11', { servicio: 'pinchazo' });
  assert.equal(nombreDe(di('soy ana, 600 000 025', { nombre: 'ana' })), 'Ana');
});

test('dos averías contadas en forma de pregunta son dos citas, y la segunda se recuerda', () => {
  for (const frase of [
    'tengo dos bicis, una pinchada y otra sin frenos, puedo ir el 22 de enero por la mañana?',
    '¿puedo llevaros el viernes una rueda pinchada y los frenos?',
    '¿me podéis arreglar un pinchazo y cambiar los frenos el viernes?',
  ]) {
    for (const claves of [['servicio_pinchazo', 'servicio_frenos'], ['reservar'], ['sin_dato']]) {
      const { di } = empezar();
      assert.match(
        di(frase, { claves }),
        /Vamos con arreglo de pinchazo y, al terminar, con cambio de pastillas de freno/,
        frase,
      );
      di('a las 11, Ana Ruiz, 600 000 001', { nombre: 'Ana Ruiz' });
      assert.match(di('sí'), /Queda por reservar: cambio de pastillas de freno/, frase);
    }
  }
  // Preguntar dos precios no pide ninguna.
  const { di } = empezar();
  assert.doesNotMatch(
    di('¿cuánto cuestan un pinchazo y los frenos?', {
      claves: ['servicio_pinchazo', 'servicio_frenos'],
    }),
    /un solo servicio/,
  );
});

test('«quiero una yo», hablando de citas, empieza la reserva', () => {
  for (const frase of [
    'vale quiero una yo',
    'pues dame una',
    'Quiero una',
    'ponme una, por favor',
  ]) {
    for (const clave of ['sin_dato', 'cita_existente', 'reservar']) {
      const { di } = empezar();
      di('¿a qué hora viene Berta?', { claves: ['cita_existente'] });
      const respuesta = di(frase, { claves: [clave] });
      assert.match(respuesta, /¿Qué servicio necesitas\?/, `${clave}: ${frase}`);
      assert.doesNotMatch(respuesta, /no puedo contestar/, `${clave}: ${frase}`);
    }
  }
});

test('los datos que llegan antes que el día se reconocen, sin repetir la lista', () => {
  const { di } = empezar();
  const lista = di('un pinchazo', { servicio: 'pinchazo' });
  // Aunque el modelo no vea que es un nombre.
  const conSuNombre = di('Nadia El Amrani');
  assert.match(conSuNombre, /Apunto el nombre \(Nadia El Amrani\).*¿el lunes 1 de febrero/s);
  assert.doesNotMatch(conSuNombre, /\n- /);
  const conTelefono = di('600 000 025');
  assert.match(conTelefono, /Apunto el teléfono \(600000025\)/);
  assert.notEqual(conTelefono, lista);
  assert.match(di('el martes a las 10'), /Nadia El Amrani.*600000025.*¿La reservo\?/s);

  // También cuando lo que falta es la hora.
  const conDia = empezar();
  conDia.di('un pinchazo el jueves', { servicio: 'pinchazo' });
  assert.match(conDia.di('Ana Ruiz', { nombre: 'Ana Ruiz' }), /Apunto el nombre \(Ana Ruiz\)/);
});

test('«el siguiente» y «a primera hora» hablan de los días que se acaban de proponer', () => {
  for (const frase of ['el siguiente', '¿y los siguientes?', 'otro día', 'más adelante']) {
    const { di } = empezar();
    assert.match(di('un pinchazo', { servicio: 'pinchazo' }), /Miércoles 3 de febrero/);
    const respuesta = di(frase);
    assert.match(respuesta, /Jueves 4 de febrero.*Viernes 5.*Sábado 6/s, frase);
    assert.doesNotMatch(respuesta, /Miércoles 3/, frase);
  }
  const { di } = empezar();
  const lista = di('un pinchazo', { servicio: 'pinchazo' });
  const pronto = di('a primera hora');
  assert.notEqual(pronto, lista);
  assert.match(pronto, /primera hora libre.*Martes 2 de febrero: 09:30\n/s);
  assert.match(di('el martes'), /martes 2 de febrero a las 09:30/);
  const tarde = empezar();
  tarde.di('un pinchazo', { servicio: 'pinchazo' });
  assert.match(tarde.di('a última hora'), /Martes 2 de febrero: 19:30\n/);
});
