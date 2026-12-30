import assert from 'node:assert/strict';
import test from 'node:test';
import { empezar } from './charla.ts';

const SIN_HORA = 'quiero cita para un pinchazo';
const CON_HORA = `${SIN_HORA} el miércoles a las 11`;

test('«llamadme al…» da el teléfono de la cita: ni guarda un aviso ni cambia la hora', () => {
  for (const mensaje of [
    'Sara Mora, llamadme al 600 000 041',
    'sara mora llamadme al 600000041',
    'SARA MORA, LLAMADME AL 600 000 041',
    'Sara Mora y podéis llamarme al 600 000 041',
    'Sara Mora, prefiero que me llaméis al 600 000 041',
    'Sara Mora, ¿me podéis llamar al 600 000 041?',
    'Sara Mora, llamad al 600 000 041',
    'Llamadme al 600 000 041, soy Sara Mora',
    'Llamadme al 600 000 041 y preguntad por Sara Mora',
    'Llamadme al trabajo, 600 000 041, Sara Mora',
    'Sara Mora, mi número para que me llaméis es 600 000 041',
    'Soy Sara Mora, si me tenéis que llamar es el 600 000 041',
    'Sara Mora, si pasa algo me llamáis al 600 000 041',
    'Sara Mora, si hay algún problema, llamadme al 600 000 041',
    'Sara Mora, mandadme un whatsapp al 600 000 041',
    'Sara Mora, podéis dejar un recado en el 600 000 041',
    'Sara Mora, dejadme un mensaje en el 600 000 041',
    'Sara Mora, avisadme al 600 000 041 cuando esté',
    'Sara Mora, contactad conmigo en el 600 000 041',
    'Sara Mora, el 600 000 041, pero prefiero whatsapp',
    'Sara Mora, 600 000 041, pero llamadme por la tarde',
    'Sara Mora, 600 000 041, por la tarde me podéis llamar',
    'Sara Mora, 600 000 041, no me llaméis por la mañana',
    'Sara Mora, llamadme a partir de las 5 al 600 000 041',
    'Sara Mora 600000041 llamadme entre las 4 y las 6',
    'Sara Mora, llamadme al 600 000 041, mejor por la tarde',
    'Sara Mora, 600 000 041, prefiero que me llaméis por la tarde, que por la mañana trabajo',
    'Sara Mora, llamadme al trabajo, 600 000 041, pero por la tarde',
    'Llamadme al 600 000 041, Sara Mora, a partir de las 5',
    'es para mi hija Sara Mora, 600 000 041, llamadla por la tarde',
    'Sara Mora, 600 000 041, llamadme mañana si hay que cambiar algo',
    'Sara Mora, 600 000 041, llamadme y os cuento',
    'Sara Mora, no me llaméis al 600 000 040, llamadme al 600 000 041',
  ]) {
    for (const clave of ['reservar', 'persona', 'contacto', 'queja', 'sin_dato']) {
      const { di, agenda, citas } = empezar();
      di(CON_HORA);
      const respuesta = di(mensaje, { claves: [clave] });
      const caso = `${clave}: ${mensaje}`;
      assert.match(respuesta, /miércoles 3 .*11:00.*Sara Mora.*600000041.*¿La reservo\?/is, caso);
      assert.match(di('sí'), /^Cita reservada\./, caso);
      assert.equal(citas().length, 1);
      assert.deepEqual(agenda.avisos(), [], caso);
    }
  }
});

test('«llamadme al…» sirve para la cita también antes y después de que se pidan los datos', () => {
  const datos = 'Sara Mora, llamadme al 600 000 041';
  const casos: [antes: string[], mensaje: string, sigue: RegExp][] = [
    [[CON_HORA, 'Sara Mora'], 'mejor llamadme al trabajo, 600 000 047', /600000047.*¿La reservo/s],
    [[CON_HORA, datos], 'mejor llamadme al trabajo, 600 000 047', /600000047.*¿La reservo/s],
    [[], `${CON_HORA}, ${datos}`, /11:00.*Sara Mora.*600000041.*¿La reservo/s],
    [[SIN_HORA], 'el miércoles a las 11 y llamadme al 600 000 041', /11:00.*¿A qué nombre/s],
    [[SIN_HORA], 'llamadme al 600 000 041', /600000041.*saber cuándo/s],
    [['quiero una cita'], datos, /Sara Mora.*600000041.*qué servicio/s],
    [[CON_HORA], 'Sara Mora, llamadme al 60000004', /no parece completo.*Sara Mora/s],
  ];
  for (const [antes, mensaje, sigue] of casos) {
    const { di, agenda } = empezar();
    for (const uno of antes) di(uno);
    assert.match(di(mensaje, { claves: ['persona'] }), sigue, mensaje);
    assert.deepEqual(agenda.avisos(), [], mensaje);
  }
});

test('la llamada que se pide con los datos de la cita se puede dejar en un aviso', () => {
  const { di, agenda } = empezar();
  di(CON_HORA);
  const pide = 'Sara Mora, 600 000 041, pero llamadme por la tarde';
  assert.match(di(pide), /que te llamen, dime «avisa al dueño»/);
  assert.match(di('avisa al dueño'), /en el 600000041\?/);
  assert.match(di('sí'), /Aviso guardado.*¿La reservo\?/s);
  assert.equal(agenda.avisos()[0]?.motivo, pide);
});

test('quien da sus datos y pide algo para el equipo tiene el aviso, y la cita no los pierde', () => {
  for (const mensaje of [
    'Sara Mora, 600 000 041, y dile al mecánico que la rueda es de 29',
    'Sara Mora, que me llame el mecánico al 600 000 041',
  ]) {
    const { di, agenda } = empezar();
    di(CON_HORA);
    assert.match(di(mensaje), /Aviso guardado.*11:00.*Sara Mora.*600000041.*¿La reservo\?/s);
    assert.equal(agenda.avisos().length, 1);
  }
});
