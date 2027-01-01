import assert from 'node:assert/strict';
import { test } from 'node:test';
import { esSi } from '../src/lectura.ts';
import { DE_ANA, empezar, peluqueria, TODO } from './charla.ts';

/** Un sí que no lo era deja apuntada una cita que nadie quería. */
const SIES =
  'sí|si|SI|Sí.|¡Sí!|vale|ok|de acuerdo|perfecto|correcto|claro que sí|confirmo|resérvala|sí, resérvala|ahora sí|vale, perfecto|vale, listo|me va bien|sí, gracias|vale, muchas gracias|sí, por favor|buenísimo|👍|👍🏽|✅';

/** Con lo que la gente matiza, condiciona, retrasa o pregunta. */
const COLETILLAS =
  'si tal|si eso|si me lo confirma|si todo va bien|si me parece bien|si los datos son correctos|si puedo|si no llueve|si está bien|si va|si queréis|ya|ya si eso|ya veré|luego|mañana|por ahora|de momento|casi|creo|supongo|quizá|a ver|espera|pero|pero no|pero a las 11|no|mejor no|o no|con descuento|con el descuento|y avisad|y otra|para mi hijo|a nombre de Luis|cuando puedas|en principio|según|depende|me lo pienso|eh|jaja|?|¿no?|...|…|👎|🤔|(o eso creo)|/ no|entonces|bien|la cita|los datos|a mí|que sí|eso|es';

test('un sí de la lista reserva, y una sola vez', () => {
  for (const si of SIES.split('|')) {
    const { di, citas } = empezar();
    di(TODO, DE_ANA);
    assert.match(di(si, { claves: ['confirmar'] }), /Cita reservada/, si);
    di(si, { claves: ['confirmar'] });
    assert.equal(citas().length, 1, si);
  }
});

test('ninguna coletilla, condición ni duda junto al sí reserva, diga lo que diga el modelo', () => {
  const frases = SIES.split('|').flatMap((si) =>
    COLETILLAS.split('|').flatMap((mas) => [
      `${si} ${mas}`,
      `${si}, ${mas}`,
      `${mas} ${si}`,
      `${mas}, ${si}`,
      `bueno, ${si}, ${mas}`,
    ]),
  );
  assert.deepEqual(frases.filter(esSi), []);
  // Y lo que cuenta: la agenda sigue vacía. Con una de cada siete basta, que son miles.
  const { di, citas } = empezar();
  for (const frase of frases.filter((_, i) => i % 7 === 0)) {
    di(TODO, DE_ANA);
    const respuesta = di(frase, { claves: ['confirmar'] });
    assert.doesNotMatch(respuesta, /Cita reservada|código:/i, frase);
    assert.deepEqual(citas(), [], frase);
  }
});

test('lo que se coló en rondas anteriores vuelve a preguntar', () => {
  for (const frase of [
    'vale, si tal',
    'si tal',
    'vale, si me lo confirma',
    'bueno, si todo va bien',
    'vale, si me parece bien',
    'vale si los datos son correctos',
    'por ahora está bien',
    'ya si eso',
    'venga ya',
    'qué va, está bien así',
    'ahora lo confirmo',
    'eso es todo, gracias',
    'ese día está bien',
    'no',
    'gracias',
    'sí, a nombre de Luis',
  ]) {
    const { di, citas } = empezar();
    di(TODO, DE_ANA);
    assert.doesNotMatch(di(frase, { claves: ['confirmar'] }), /Cita reservada/, frase);
    assert.deepEqual(citas(), [], frase);
  }
});

test('mezclando al azar las palabras de un sí no sale ninguno que no esté escrito', () => {
  const palabras =
    'si vale ok bien esta todo es eso va me lo la por mi claro que ahora ya perfecto confirmo reserva cita los datos son correctos tal gracias'.split(
      ' ',
    );
  // Siempre las mismas mezclas, para que un fallo se pueda repetir.
  let semilla = 7;
  const azar = (hasta: number) => {
    semilla = (semilla * 48_271) % 2_147_483_647;
    return semilla % hasta;
  };
  const { di, citas } = empezar();
  for (let i = 0; i < 800; i++) {
    const frase = Array.from({ length: 3 + azar(4) }, () => palabras[azar(palabras.length)]).join(
      ' ',
    );
    if (/gracias$|^claro que si$|^me va bien$/.test(frase)) continue;
    di(TODO, DE_ANA);
    di(frase, { claves: ['confirmar'] });
    assert.deepEqual(citas(), [], frase);
  }
});

test('5. con trato de usted, proponer otra hora no tutea', () => {
  const { di, ocupar } = empezar(peluqueria);
  ocupar('08:30');
  const respuesta = di('un corte mañana a las 8:30');
  assert.match(respuesta, /A las 08:30 no queda sitio: le propongo las 20:30/);
  // Un tinte dura dos horas y a las 21:00 no da tiempo.
  assert.match(empezar(peluqueria).di('un tinte mañana a las 9'), /le propongo las 09:00/);
});

test('3. la edad de un hijo no es su nombre', () => {
  for (const edad of ['5 años', 'cinco años', '5 añitos', '15 meses']) {
    const { di } = empezar();
    const respuesta = di(`Pinchazo el martes 16 a las 13, es para mi hijo de ${edad}, 600000601`);
    assert.match(respuesta, /¿A qué nombre la pongo\?/, edad);
  }
  const { di } = empezar();
  assert.match(
    di('Pinchazo el martes a las 13, es para mi hijo Leo Gil de 5 años, 600000601'),
    /Nombre: Leo Gil\n/,
  );
});

test('4. contar las averías empieza la reserva y no pierde ninguna', () => {
  for (const [mensaje, segundo] of [
    ['se me ha roto la cadena y también tengo un pinchazo', 'arreglo de pinchazo'],
    ['tengo la cadena rota y una rueda pinchada', 'arreglo de pinchazo'],
    ['tengo un pinchazo y los frenos no van, para el miércoles', 'cambio de pastillas de freno'],
  ] as const) {
    for (const claves of [['sin_dato'], ['servicio_pinchazo'], ['reservar']]) {
      const { di } = empezar();
      const respuesta = di(mensaje, { claves });
      assert.match(respuesta, new RegExp(`un solo servicio.*con ${segundo}`), mensaje);
      assert.doesNotMatch(respuesta, /no puedo contestar/, mensaje);
      assert.match(di('el jueves todo seguido', { claves: ['sin_dato'] }), /jueves 4 de febrero/);
      assert.match(di('a las 5', { claves: ['sin_dato'] }), /17:00: esa hora está libre/, mensaje);
    }
  }
});

test('7. un día señalado no es el próximo de ese nombre', () => {
  for (const cual of ['el Viernes Santo', 'el Jueves Santo', 'el lunes de Pascua']) {
    const respuesta = empezar().di(`¿Abrís ${cual}?`, { claves: ['horario'] });
    assert.match(respuesta, /No sé qué días son esos/, cual);
    assert.doesNotMatch(respuesta, /de febrero abrimos/, cual);
    assert.match(empezar().di(`un pinchazo ${cual}`), /No sé qué días son esos/, cual);
  }
});

test('8. «solo tardes» filtra, y «el siguiente» es el de después de la cita', () => {
  const { di } = empezar();
  di('un pinchazo');
  for (const mensaje of ['esta semana pero solo tardes', 'mejor tardes']) {
    const horas = di(mensaje).match(/\d\d:\d\d/g) ?? [];
    assert.ok(horas.length && horas.every((hora) => hora >= '16:30'), mensaje);
  }
  const otra = empezar();
  otra.di('Pinchazo el lunes 15 de febrero a las 10, soy Ana Ruiz, 600 000 001', DE_ANA);
  assert.match(
    otra.di('no, el lunes no me viene bien, mejor el siguiente'),
    /Día: lunes 22 de febrero/,
  );
  const lejos = empezar();
  lejos.di('Pinchazo el lunes 15 de febrero a las 10, soy Ana Ruiz, 600 000 001', DE_ANA);
  assert.match(lejos.di('el lunes no me viene bien'), /Martes 16 de febrero/);
});
