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

test('repetir el motivo no se confunde con el resumen de una cita', () => {
  const { dicho } = charlar(...HASTA_EL_RESUMEN, 'avisa al dueño: ¿La reservo? no sé qué hacer');
  assert.match(dicho(), /«avisa al dueño: La reservo\? no sé qué hacer»/);
  assert.doesNotMatch(dicho(), /¿La reservo\?/);
});
