import assert from 'node:assert/strict';
import { test } from 'node:test';
import { empezar } from './charla.ts';

const EXISTENTE = { claves: ['cita_existente'] };
const CLAVES = ['cita_existente', 'reservar', 'sin_dato', 'dejarlo', 'confirmar'];
const CIERRES = ['vale', 'ok, gracias', 'ok', 'sí', 'perfecto', 'cancélala', 'muévela'];

/** Quien tiene, de otro día, un pinchazo el viernes 5 a las 12:00. */
function conCita() {
  const charla = empezar();
  const { codigo } = charla.agenda.reservar({
    servicio: 'pinchazo',
    fecha: '2027-02-05',
    hora: '12:00',
    nombre: 'Ana Ruiz',
    telefono: '600000001',
  });
  const cambios = () =>
    charla
      .citas()
      .reverse()
      .slice(1)
      .map(({ tipo, fecha, hora }) => [tipo, fecha, hora].filter(Boolean).join(' '));
  return { ...charla, codigo, cambios };
}

test('1 y 2. tras dar otro código, aunque esté mal, ningún sí toca la primera cita', () => {
  for (const pide of ['cancela mi cita {c}', 'mueve mi cita {c} al lunes']) {
    for (const otro of [
      'perdona, esa no, el código bueno es ABCDE-FGHJ0',
      'perdona, el código era otro: KMPQ7-34R0',
      'ay no, es el KMPQ7-34R9W',
    ]) {
      for (const cierre of CIERRES) {
        const { di, codigo, cambios } = conCita();
        assert.match(di(pide.replace('{c}', codigo), EXISTENTE), /¿La (?:cancelo|muevo)\?/);
        assert.match(di(otro, EXISTENTE), /Ese código no/, otro);
        di(cierre, { claves: ['confirmar'] });
        di(cierre, { claves: ['confirmar'] });
        assert.deepEqual(cambios(), [], `${pide} / ${otro} / ${cierre}`);
      }
    }
  }
  // Con el código bueno sigue con lo que quería, y con la otra cita.
  const { di, codigo, agenda, cambios } = conCita();
  const buena = agenda.reservar({
    servicio: 'frenos',
    fecha: '2027-02-09',
    hora: '10:00',
    nombre: 'Ana Ruiz',
    telefono: '600000001',
  });
  di(`cancela mi cita ${codigo}`, EXISTENTE);
  di('esa no, es ABCDE-FGHJ0', EXISTENTE);
  assert.match(di(buena.codigo), /voy a cancelar.*Cambio de pastillas.*¿La cancelo\?/s);
  di('sí');
  assert.equal(cambios().at(-1), 'cancelada');
  assert.equal(agenda.ver({ codigo, conversacion: 'x' }).estado, 'activa');
});

test('1. nada que se diga ante el resumen deja un «vale» que lo ejecute', () => {
  const frases = [
    '¿y la de Leo Paz a qué hora es?',
    '¿a qué hora la tengo?',
    '¿está ya cancelada?',
    'quiero cambiar el nombre',
    'mejor unos frenos',
    '¿me cobráis algo?',
    '¿abrís los sábados?',
    'sí, bueno, no sé',
    'supongo que sí',
    'mi hermana tiene otra',
  ];
  for (const pide of ['cancela mi cita {c}', 'mueve mi cita {c} al lunes']) {
    for (const frase of frases) {
      for (const clave of CLAVES) {
        const { di, codigo, cambios } = conCita();
        di(pide.replace('{c}', codigo), EXISTENTE);
        di(frase, { claves: [clave] });
        di('vale, gracias', { claves: ['confirmar'] });
        assert.deepEqual(cambios(), [], `${pide} / ${clave}: ${frase}`);
      }
    }
  }
});

test('3. contar una avería o pedir hora empieza una reserva, sin pedir ningún código', () => {
  for (const [frase, servicio] of [
    ['se me ha movido el cambio, lo podeis ver el viernes?', 'transmision'],
    ['me han movido el manillar y no cambia bien, puesta a punto el jueves', 'puesta-a-punto'],
    ['se me ha complicado la bici, no frena, me dais hora?', 'frenos'],
    ['quiero otra hora para un pinchazo', 'pinchazo'],
    ['la rueda se mueve mucho, ¿me dais cita?', ''],
    ['no puedo mover el sillín, quiero cita', ''],
    ['no llego a los pedales, ¿me dais hora?', ''],
    ['me ha surgido un ruido en los frenos, ¿los miráis el jueves?', 'frenos'],
  ] as const) {
    const dia = frase.match(/viernes|jueves/)?.[0];
    // Con «movido», el modelo real marca a veces una cita que ya existe.
    for (const claves of [['reservar'], ['cita_existente']]) {
      const respuesta = empezar().di(frase, { claves, servicio });
      assert.doesNotMatch(respuesta, /código/, `${claves}: ${frase}`);
      if (dia) assert.match(respuesta, new RegExp(`${dia} [45] de febrero`), `${claves}: ${frase}`);
      assert.match(respuesta, /servicio necesitas|¿A qué hora|¿Qué día/, `${claves}: ${frase}`);
    }
  }
});

test('3. a quien no tiene ninguna cita se le deja pedir una', () => {
  for (const frase of [
    'no tengo ninguna cita',
    'no tengo cita, quiero pedirla',
    'me dais hora?',
    'todavía no tengo cita',
    'es la primera vez que escribo',
    'no he pedido ninguna cita',
    'no, quiero una nueva',
    'no tengo nada reservado',
    'soy cliente nuevo',
    '¿cómo pido cita?',
  ]) {
    for (const clave of CLAVES) {
      const { di } = empezar();
      assert.match(di('no puedo ir', EXISTENTE), /código/);
      const respuesta = di(frase, { claves: [clave] });
      assert.match(respuesta, /¿Qué servicio necesitas\?/, `${clave}: ${frase}`);
    }
  }
  // Quien no tiene el código sí tiene cita.
  for (const frase of ['no tengo el código de la cita', 'no tengo ningún código']) {
    const { di } = empezar();
    di('quiero mover mi cita', EXISTENTE);
    assert.match(di(frase, { claves: ['reservar'] }), /Sin el código no puedo/, frase);
  }
});

test('4. nombrar la hora no es pedir que se cambie', () => {
  for (const frase of [
    'no no, solo quería mirar la hora',
    'solo quería saber la hora',
    'no, era por saber la hora',
  ]) {
    for (const clave of CLAVES) {
      const { di, codigo, cambios } = conCita();
      di(`cancela ${codigo}`, EXISTENTE);
      const respuesta = di(frase, { claves: [clave] });
      assert.doesNotMatch(respuesta, /Vamos a mover|¿A qué hora/, `${clave}: ${frase}`);
      assert.match(respuesta, /12:00/, frase);
      di('vale');
      assert.deepEqual(cambios(), [], frase);
    }
  }
  const { di, codigo } = conCita();
  di(`cancela ${codigo}`, EXISTENTE);
  assert.match(di('no, cambia la hora'), /Vamos a mover tu cita.*viernes 5.*¿A qué hora/s);
});

test('5. asegurarse de cuándo es la cita no abre otro cambio', () => {
  const movida = () => {
    const charla = conCita();
    charla.di(`mueve ${charla.codigo} al viernes a las 18:00`, EXISTENTE);
    charla.di('sí');
    return charla;
  };
  for (const clave of [...CLAVES, 'despedida']) {
    for (const frase of [
      'muchas gracias, quedo a las 6 entonces?',
      'entonces el viernes a las 6, no?',
      '¿es el viernes entonces?',
      '¿el viernes a las 18:00, verdad?',
    ]) {
      const respuesta = movida().di(frase, { claves: [clave] });
      assert.equal(respuesta, 'Sí, tu cita es el viernes 5 de febrero a las 18:00.', frase);
    }
    const no = movida().di('quedo a las 5 entonces?', { claves: [clave] });
    assert.match(no, /^No, tu cita es el viernes 5 de febrero a las 18:00/, clave);
  }
  // Pedir otra hora sigue siendo pedirla.
  assert.match(movida().di('¿puede ser a las 5?'), /Pasa a: el viernes 5 de febrero a las 17:00/);
  assert.match(movida().di('mejor a las 5'), /Pasa a: el viernes 5 de febrero a las 17:00/);
});

test('6. «¿puedo ir una hora después?» pide moverla', () => {
  for (const [frase, hora] of [
    ['puedo ir una hora después?', '13:00'],
    ['¿podría ir una hora más tarde?', '13:00'],
    ['¿puedo pasarme media hora antes?', '11:30'],
    ['¿podemos ir una hora antes?', '11:00'],
  ] as const) {
    for (const clave of CLAVES) {
      const { di, codigo } = conCita();
      assert.match(
        di(`no llego a mi cita de las 12, ${codigo}`, EXISTENTE),
        /moverla o cancelarla/,
      );
      assert.match(
        di(frase, { claves: [clave] }),
        new RegExp(`Pasa a: el viernes 5 de febrero a las ${hora}`),
        `${clave}: ${frase}`,
      );
    }
  }
});

test('7. preguntar por la de otra persona o cancelarla no toca ni ofrece la propia', () => {
  for (const frase of [
    'y la de Leo Paz a qué hora es?',
    'cancela la de Leo',
    'cancela la de leo',
    'mueve la de Leo Paz al lunes',
    'quiero ver la de Leo',
    '¿y Leo Paz cuándo tiene?',
  ]) {
    for (const clave of CLAVES) {
      const { di, codigo, cambios } = conCita();
      di(codigo);
      const respuesta = di(frase, { claves: [clave] });
      assert.match(respuesta, /otras personas/, `${clave}: ${frase}`);
      assert.doesNotMatch(respuesta, /¿La (?:cancelo|muevo)\?|Esta es tu cita/, frase);
      di('vale');
      di('sí');
      assert.deepEqual(cambios(), [], frase);
    }
  }
  const { di, codigo, cambios } = conCita();
  di(`cancela ${codigo}`, EXISTENTE);
  assert.match(di('la mía no, eh', EXISTENTE), /sigue como estaba/);
  // Con la propia a punto de cancelarse, pedir la de otro la suelta.
  di(`cancela ${codigo}`, EXISTENTE);
  assert.match(di('no, cancela la de Leo'), /otras personas.*sigue como estaba/s);
  di('sí');
  assert.deepEqual(cambios(), []);
  // «La del viernes» y «la de los frenos» no son de nadie.
  di('la de ahora', EXISTENTE);
  assert.match(di('cancela la del viernes', EXISTENTE), /¿La cancelo\?/);
});

test('7. cancelar otra cita propia que no está abierta no ofrece la que sí lo está', () => {
  for (const frase of [
    'cancela la de los frenos',
    'cancela la de mañana',
    'cancela mi cita del jueves',
  ]) {
    const { di, codigo, cambios } = conCita();
    di(codigo);
    const respuesta = di(frase, EXISTENTE);
    assert.match(
      respuesta,
      /es otra: arreglo de pinchazo, el viernes 5.*necesito su código/s,
      frase,
    );
    di('sí');
    assert.deepEqual(cambios(), [], frase);
  }
  const { di, codigo } = conCita();
  di(codigo);
  di('cancela la de mañana', EXISTENTE);
  assert.match(di('ah pues esa', EXISTENTE), /voy a cancelar.*viernes 5.*¿La cancelo\?/s);
});

/** Con el resumen de una cita nueva para Eva delante, y además la que Ana ya tenía. */
function conNuevaDelante() {
  const charla = conCita();
  const nueva = charla.di('pinchazo el lunes 8 a las 10, Eva Sol 600000003', {
    servicio: 'pinchazo',
    nombre: 'Eva Sol',
  });
  assert.match(nueva, /¿La reservo\?/);
  return charla;
}

test('con el resumen de una nueva delante, el sí mueve o cancela la que ya se tenía', () => {
  for (const [pide, delante, sies, dice, cambio] of [
    [
      'cancela la cita',
      /¿La cancelo\?/,
      ['sí', 'vale', 'cancélala', 'sí, cancélala'],
      /^Cita cancelada\./,
      'cancelada',
    ],
    [
      'mueve al martes 9 a las 11 la cita',
      /¿La muevo\?/,
      ['sí', 'vale', 'muévela', 'sí, muévela'],
      /^Cita movida\./,
      'movida 2027-02-09 11:00',
    ],
  ] as const) {
    for (const si of sies) {
      const { di, codigo, cambios } = conNuevaDelante();
      assert.match(di(`${pide} ${codigo}`, EXISTENTE), delante);
      assert.deepEqual(cambios(), []);
      const respuesta = di(si, { claves: ['confirmar'] });
      assert.match(respuesta, dice, `${pide}: ${si}`);
      assert.match(respuesta, /Eva Sol.*¿La reservo\?/s, 'vuelve a la nueva');
      assert.deepEqual(cambios(), [cambio], si);
      // Y el sí siguiente es para la nueva.
      assert.match(di('sí', { claves: ['confirmar'] }), /^Cita reservada\./);
      assert.deepEqual(cambios(), [cambio, 'reservada 2027-02-08 10:00']);
    }
  }
});

test('también si se da el código después, se cambia de idea o se deja un aviso entre medias', () => {
  const porPasos = conNuevaDelante();
  porPasos.di('quiero cancelar la cita que ya tenía', EXISTENTE);
  assert.match(porPasos.di(porPasos.codigo, EXISTENTE), /¿La cancelo\?/);
  assert.match(porPasos.di('mejor muévela al martes 9 a las 11', EXISTENTE), /¿La muevo\?/);
  assert.match(porPasos.di('sí', { claves: ['confirmar'] }), /^Cita movida\./);

  const conAviso = conNuevaDelante();
  conAviso.di(`cancela la cita ${conAviso.codigo}`, EXISTENTE);
  conAviso.di('dile al dueño que la rueda cojea', { claves: ['persona'] });
  const guardado = conAviso.di('sí', { claves: ['confirmar'] });
  assert.match(guardado, /^Aviso guardado\..*¿La cancelo\?/s);
  assert.deepEqual(conAviso.cambios(), [], 'ese sí era al aviso');
  assert.match(conAviso.di('sí', { claves: ['confirmar'] }), /^Cita cancelada\./);
});

test('con el resumen de la otra delante, nada reserva la nueva', () => {
  for (const mensaje of ['resérvala', 'no', 'no, déjala como está']) {
    const { di, codigo, cambios } = conNuevaDelante();
    di(`cancela la cita ${codigo}`, EXISTENTE);
    di(mensaje, { claves: ['confirmar'] });
    assert.deepEqual(cambios(), [], mensaje);
  }
});
