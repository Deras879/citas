import assert from 'node:assert/strict';
import test from 'node:test';
import { CITA_DE_ANA, DE_ANA, empezar, TODO } from './charla.ts';

const DUENO = { claves: ['persona'] };
const NADA = { claves: ['sin_dato'] };
const CONTACTOS = ['600000103', '600 000 103', '+34 600 000 103', 'ana@correo.example'];

/** Con «#» en el sitio del contacto. */
const RECHAZOS = [
  'no me llaméis al #',
  'no me llaméis al #, por favor',
  'no quiero que me llaméis al #',
  'por favor, no me escribáis a #',
  'prefiero que no me contestéis en #',
  'que no me llamen al #',
  'no uséis #',
  'no pongáis #',
  'nunca me llaméis al #',
  'ni se os ocurra llamarme al #',
  'dejad de llamarme al #',
  'al # no',
  'al # no me llaméis',
  'a # ya no me escribáis',
  '# no',
  'el # ya no lo uso',
  'el # no es mío',
  'el # ya no funciona',
  'el # está equivocado',
  '#, ese no',
  '#, ese ya no lo uso',
  '#. A ese no me llaméis',
  '# pero ahí no me llaméis',
  'tampoco al #',
  'cualquiera menos #',
  'borrad el #',
  'NO ME LLAMÉIS AL #',
  'es que la rueda sigue floja, pero no me llaméis al #',
  'la rueda sigue floja y no me llaméis al #',
];

test('un contacto rechazado no se guarda nunca, se diga como se diga y cuando se diga', () => {
  const momentos: string[][] = [
    ['quiero hablar con el mecánico'],
    ['quiero dejar un aviso: la rueda sigue floja'],
    ['¿arregláis patinetes?'],
    [],
  ];
  for (const rechazo of RECHAZOS) {
    for (const contacto of CONTACTOS) {
      for (const antes of momentos) {
        const { di, agenda } = empezar();
        for (const uno of antes) di(uno, /\?/.test(uno) ? NADA : DUENO);
        const mensaje = rechazo.replace('#', contacto);
        const caso = `${antes.join(' | ')} | ${mensaje}`;
        const respuesta = di(mensaje, NADA);
        assert.deepEqual(agenda.avisos(), [], caso);
        assert.doesNotMatch(respuesta, /Aviso guardado/, caso);
        if (!antes[0]?.includes('aviso')) continue;
        // Es el único que hay: se pide otro, y vale el que dé.
        assert.match(respuesta, /teléfono o (?:un )?correo/, caso);
        assert.match(di('600 000 200', NADA), /^Aviso guardado/, caso);
        assert.equal(agenda.avisos()[0]?.contacto, '600000200', caso);
      }
    }
  }
});

test('lo que se rechaza al pedir el aviso tampoco se guarda', () => {
  for (const contacto of CONTACTOS) {
    for (const mensaje of [
      `dile al dueño que la rueda sigue floja y que no me llame al ${contacto}`,
      `avisa al dueño de que la rueda sigue floja, pero al ${contacto} no`,
      `quiero hablar con el dueño, la rueda sigue floja, el ${contacto} ya no lo uso`,
    ]) {
      const { di, agenda } = empezar();
      assert.match(di(mensaje, DUENO), /¿En qué teléfono o correo/, mensaje);
      assert.doesNotMatch(di('sí', DUENO), /Aviso guardado/, mensaje);
      assert.deepEqual(agenda.avisos(), [], mensaje);
    }
  }
});

test('si rechaza uno y da otro, se guarda solo el otro', () => {
  const pares: [string, string][] = [
    ['600000103', '600000200'],
    ['600000103', 'eva@correo.example'],
    ['ana@correo.example', '600000200'],
    ['ana@correo.example', 'eva@correo.example'],
  ];
  for (const [malo, bueno] of pares) {
    for (const mensaje of [
      `no me llaméis al ${malo}, llamadme al ${bueno}`,
      `no me llaméis al ${malo} sino al ${bueno}`,
      `no al ${malo}, mejor al ${bueno}`,
      `el ${malo} ya no lo uso, apunta ${bueno}`,
      `llamadme al ${bueno}, al ${malo} no`,
      `mi contacto es ${bueno}, no ${malo}`,
    ]) {
      const { di, agenda } = empezar();
      di('quiero dejar un aviso: la rueda sigue floja', DUENO);
      assert.match(di(mensaje, NADA), /^Aviso guardado/, mensaje);
      assert.equal(agenda.avisos()[0]?.contacto, bueno, mensaje);
    }
    // El «no» del primero alcanza a los dos.
    for (const mensaje of [
      `no me llaméis al ${malo} ni al ${bueno}`,
      `no me llaméis al ${malo} y al ${bueno}`,
      `no me llaméis al ${malo}, ${bueno}`,
      `el ${malo} y el ${bueno} ya no los uso`,
    ]) {
      const { di, agenda } = empezar();
      di('quiero dejar un aviso: la rueda sigue floja', DUENO);
      di(mensaje, NADA);
      assert.deepEqual(agenda.avisos(), [], mensaje);
    }
  }
});

test('con un «no» que puede ser de otra cosa, se pregunta antes de guardarlo', () => {
  for (const mensaje of [
    '600000103, pero no me llaméis por la mañana',
    'no dudéis en llamarme al 600000103',
    'la rueda no frena llamadme al 600000103',
    '¿no me podéis llamar al 600000103?',
  ]) {
    const { di, agenda } = empezar();
    di('quiero dejar un aviso: la rueda sigue floja', DUENO);
    assert.match(di(mensaje, NADA), /¿Puede contestarte en el 600000103\?/, mensaje);
    assert.deepEqual(agenda.avisos(), [], mensaje);
    assert.match(di('sí', { claves: ['confirmar'] }), /^Aviso guardado/, mensaje);
  }
});

test('un contacto dado sin más se guarda sin preguntar', () => {
  for (const mensaje of [
    '600000103',
    'llamadme al 600000103, gracias',
    'el sillín no se sujeta, mi móvil es 600000103',
    'no tengo correo, 600000103',
  ]) {
    const { di, agenda } = empezar();
    di('quiero dejar un aviso: la rueda sigue floja', DUENO);
    assert.match(di(mensaje, NADA), /^Aviso guardado/, mensaje);
    assert.equal(agenda.avisos()[0]?.contacto, '600000103');
  }
});

test('el teléfono de su cita, si lo rechaza, ni se propone ni se guarda', () => {
  for (const mensaje of ['no me llaméis al 600 000 001', 'al 600000001 no']) {
    const { di, agenda, citas } = empezar();
    di(TODO, DE_ANA);
    di('sí');
    assert.match(di('dile al dueño que la rueda sigue floja', DUENO), /en el 600000001\?/);
    assert.match(di(mensaje, NADA), /¿En qué teléfono o correo/, mensaje);
    for (const insiste of ['sí', 'el de la cita', 'el mismo']) {
      assert.doesNotMatch(di(insiste, NADA), /Aviso guardado|en el 600000001/, insiste);
    }
    assert.deepEqual(agenda.avisos(), []);
    assert.deepEqual(citas(), [CITA_DE_ANA]);
  }
  const { di, agenda } = empezar();
  di(TODO, DE_ANA);
  di('sí');
  di('dile al dueño que la rueda sigue floja', DUENO);
  di('el de la cita no', NADA);
  assert.deepEqual(agenda.avisos(), []);
});

test('rechazar el contacto de un aviso ya guardado pide otro y lo cambia', () => {
  const { di, agenda } = empezar();
  di('dile al dueño que la rueda sigue floja, 600000103', DUENO);
  assert.match(di('al 600000103 ya no me llaméis', NADA), /600000103 no\..*¿En qué teléfono/);
  assert.match(di('600000200', NADA), /^Aviso actualizado/);
  assert.equal(agenda.avisos()[0]?.contacto, '600000200');
});
