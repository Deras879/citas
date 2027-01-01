import assert from 'node:assert/strict';
import test from 'node:test';
import { empezar } from './charla.ts';

const CLAVES: [RegExp, string][] = [
  [/parking|patinetes/, 'sin_dato'],
  [/mi cita|código/, 'cita_existente'],
  [/avisa/i, 'persona'],
  [/^sí/i, 'confirmar'],
];

/** Una conversación ya empezada, y el motivo con el que se guarda su aviso. */
function charlar(...mensajes: string[]) {
  const charla = empezar();
  let dicho = '';
  const decir = (mensaje: string) => {
    const clave = CLAVES.find(([patron]) => patron.test(mensaje))?.[1] ?? 'reservar';
    dicho = charla.di(mensaje, { claves: [clave] });
    return dicho;
  };
  mensajes.forEach(decir);
  return { decir, dicho: () => dicho, motivo: () => charla.agenda.avisos()[0]?.motivo };
}

const SIN_CODIGO = ['Quiero mover mi cita', 'No tengo el código'];
const HASTA_EL_RESUMEN = [
  'Quiero una cita nueva',
  'Arreglo de pinchazo',
  'El miércoles 3 de febrero a las 11:30',
  'Pau Coll 600000501',
];

test('tras pasar a otra cosa, el aviso pregunta qué necesita y no guarda lo de antes', () => {
  for (const antes of [
    [...SIN_CODIGO, ...HASTA_EL_RESUMEN, 'Sí, resérvala'],
    [...SIN_CODIGO, 'Quiero una cita nueva'],
    [...SIN_CODIGO, 'Quiero una cita'],
    [...SIN_CODIGO, 'Quiero una cita nueva', 'Arreglo de pinchazo'],
    [...SIN_CODIGO, ...HASTA_EL_RESUMEN],
    ['¿Arregláis patinetes?', 'Quiero una cita'],
    [...HASTA_EL_RESUMEN, '¿tenéis parking?', 'Sí, resérvala'],
    [...HASTA_EL_RESUMEN, '¿tenéis parking?', 'No, déjalo'],
    [...HASTA_EL_RESUMEN, 'Sí, resérvala', '¿tenéis parking?', 'Quiero cancelar mi cita', 'sí'],
    [...HASTA_EL_RESUMEN, 'mejor llamadme al 600000501 por la tarde', 'Sí, resérvala'],
  ]) {
    const { decir, motivo } = charlar(...antes);
    const caso = antes.join(' | ');
    assert.match(decir('Avisa al dueño'), /¿Qué necesitas/, caso);
    decir('la rueda de atrás hace ruido al girar');
    decir('600000501');
    assert.equal(motivo(), 'la rueda de atrás hace ruido al girar', caso);
  }
});

test('pedir cita con un aviso sin guardar empieza la cita, y no se suma al motivo', () => {
  for (const pide of ['cita para un pinchazo', 'Quiero una cita']) {
    const { dicho, motivo } = charlar('quiero dejar un aviso: el sillín hace ruido', pide);
    assert.match(dicho(), /¿Qué (?:servicio|día)/, pide);
    assert.equal(motivo(), undefined);
  }
});

test('de mover a cancelar, el motivo es el de ahora', () => {
  const { decir, motivo } = charlar(...SIN_CODIGO, 'Quiero cancelar mi cita', 'No tengo el código');
  assert.match(decir('Avisa al dueño'), /«Quiero cancelar mi cita \/ No tengo el código»/);
  decir('600000501');
  assert.equal(motivo(), 'Quiero cancelar mi cita\nNo tengo el código');
});

test('pedir que le llamen es el motivo, y no lo que se habló antes', () => {
  for (const antes of [[], SIN_CODIGO]) {
    const { decir, motivo } = charlar(...antes, ...HASTA_EL_RESUMEN);
    const pide = 'sí, y llamadme antes de ir';
    assert.match(decir(pide), /«sí, y llamadme antes de ir».*600000501/);
    assert.match(decir('sí'), /Aviso guardado.*«sí, y llamadme antes de ir».*¿La reservo\?/s);
    assert.equal(motivo(), pide);
  }
  // Lo que se acaba de preguntar sigue contando, y la llamada también.
  const { decir, motivo } = charlar('¿Arregláis patinetes?');
  decir('llamadme mañana al 600 000 501');
  assert.equal(motivo(), '¿Arregláis patinetes?\nllamadme mañana al 600 000 501');
});

test('el motivo se enseña antes de guardarlo, y se puede decir que es otro', () => {
  for (const [corrige, queda] of [
    ['no es eso', undefined],
    ['es por otra cosa', undefined],
    ['no es por eso, es por una factura', 'no es por eso, es por una factura'],
  ] as const) {
    const { decir, dicho, motivo } = charlar('¿Arregláis patinetes?', 'Avisa al dueño');
    assert.match(dicho(), /«¿Arregláis patinetes\?».*Si es por otra cosa, dímela/);
    if (queda) assert.ok(decir(corrige).includes(`«${queda}»`));
    else {
      assert.match(decir(corrige), /¿Qué necesitas\?/);
      decir('una factura equivocada');
    }
    assert.match(decir('600 000 501'), /^Aviso guardado/);
    assert.equal(motivo(), queda ?? 'una factura equivocada');
  }
});

const DE_MAS = 'me cobrasteis de más la última vez';

test('lo que ha contado no se cambia por otra frase que lleva «eso no» o «esto no»', () => {
  for (const dice of [
    'por eso no te preocupes',
    'esto no funciona',
    'es que eso no es lo que me prometisteis',
    'esto no puede ser',
    'eso no lo sé',
    'eso no',
    'no es eso lo que te he preguntado',
    'no es eso lo que me dijisteis',
    'esto ya no es normal',
    'eso ya está pagado',
    'no quiero eso otra vez',
    'para otra cosa sí que sois rápidos',
    'y otra cosa, la rueda chirría',
    'no era para esto para lo que pagué',
    'era el mismo problema de siempre',
    'y encima no me cogéis el teléfono',
    'no me habéis dado ninguna solución',
  ]) {
    // Con el teléfono en la misma frase, y en la siguiente.
    const junto = charlar(DE_MAS);
    assert.match(junto.decir(`${dice}, 600000001`), /^Aviso guardado.*me cobrasteis de más/s, dice);
    assert.ok(junto.motivo()?.startsWith(DE_MAS), dice);
    const aparte = charlar(DE_MAS);
    assert.doesNotMatch(aparte.decir(dice), /¿Qué necesitas|De acuerdo/, dice);
    assert.match(aparte.decir('600000001'), /^Aviso guardado/, dice);
    assert.ok(aparte.motivo()?.startsWith(DE_MAS), dice);
  }
});

test('no dar el contacto no cambia el motivo ni guarda nada', () => {
  for (const no of ['eso no te lo doy', 'no es por eso, es que no quiero dar mi teléfono']) {
    const { decir, motivo } = charlar(DE_MAS);
    assert.match(decir(no), /no he guardado ningún aviso/, no);
    assert.equal(motivo(), undefined);
  }
});

test('con el teléfono de su cita propuesto, una queja que empieza por «no» se suma', () => {
  const { decir, motivo } = charlar(...HASTA_EL_RESUMEN, 'Sí, resérvala', DE_MAS);
  assert.match(decir('no me habéis devuelto el dinero'), /Se lo diré también.*600000501/);
  assert.match(decir('sí'), /^Aviso guardado/);
  assert.equal(motivo(), `${DE_MAS}\nno me habéis devuelto el dinero`);
});

test('otro motivo se enseña antes de guardarlo, aunque venga con el teléfono', () => {
  for (const dice of [
    'no es eso, es por una factura perdida, 600000001',
    'no es por eso, quiero alquilar una bici, 600000001',
    'es por otra cosa: una factura, 600000001',
  ]) {
    const { decir, motivo } = charlar(DE_MAS);
    const respuesta = decir(dice);
    assert.ok(respuesta.includes(`«${dice}»`), dice);
    assert.match(respuesta, /en el 600000001\?.*Todavía no he guardado/, dice);
    assert.match(decir('sí'), /^Aviso guardado/, dice);
    assert.equal(motivo(), dice);
  }
});

test('repetir el motivo no se confunde con el resumen de una cita', () => {
  const { dicho } = charlar(...HASTA_EL_RESUMEN, 'avisa al dueño: ¿La reservo? no sé qué hacer');
  assert.match(dicho(), /«avisa al dueño: La reservo\? no sé qué hacer»/);
  assert.doesNotMatch(dicho(), /¿La reservo\?/);
});
