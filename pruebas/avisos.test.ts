import assert from 'node:assert/strict';
import test from 'node:test';
import { CITA_DE_ANA, DE_ANA, type Entiende, empezar, peluqueria, TODO } from './charla.ts';

const GUARDADO = /^Aviso guardado\./;
const SIN_DATO: Entiende = { claves: ['sin_dato'] };
const PERSONA: Entiende = { claves: ['persona'] };
const QUEJA: Entiende = { claves: ['queja'] };
const DUDA = '¿Arregláis patinetes?';

/** Habla sin que el modelo entienda nada, y devuelve la última respuesta. */
function hablar(charla: ReturnType<typeof empezar>, ...mensajes: string[]): string {
  let ultima = '';
  for (const mensaje of mensajes) ultima = charla.di(mensaje, SIN_DATO);
  return ultima;
}

test('pedir una persona, de muchas formas, pregunta qué necesita y dónde contestarle', () => {
  for (const mensaje of [
    'quiero hablar con una persona',
    '¿Puedo hablar con el dueño?',
    'pásame con el encargado',
    'que me atienda alguien',
    '¿me puede llamar alguien?',
    'quiero que me llamen',
    'llamadme por favor',
    'prefiero un humano',
    'no quiero hablar con un robot',
    '¿hay alguien ahí?',
    'quiero dejar un recado',
    'me gustaría dejar un aviso',
    'necesito contactar con el responsable',
    'avisa al dueño',
  ]) {
    // Lo entienda el modelo como lo entienda.
    for (const clave of ['persona', 'sin_dato', 'contacto', 'reservar', 'quienes_somos']) {
      const { di, agenda } = empezar();
      const respuesta = di(mensaje, { claves: [clave] });
      assert.match(respuesta, /aviso al dueño.*¿Qué necesitas.*teléfono o correo/s, mensaje);
      assert.match(respuesta, /900 000 014/, mensaje);
      assert.deepEqual(agenda.avisos(), []);
    }
  }
});

test('no se toma por un recado lo que no lo es', () => {
  for (const mensaje of [
    'Llámame Ana',
    'no hace falta que me llaméis',
    'ya he hablado con el dueño y me dijo que pidiera cita aquí',
    '¿eres una persona?',
    '¿puedo pasar por el taller el jueves?',
    'luego os llamo',
    'me llamo Ana Ruiz',
    '¿cuál es el teléfono del dueño?',
  ]) {
    const { di, agenda } = empezar();
    assert.doesNotMatch(di(mensaje), /¿Qué necesitas, y en qué/, mensaje);
    assert.deepEqual(agenda.avisos(), []);
  }
});

test('el aviso lleva el motivo, el contacto, el nombre y las últimas frases, sin el código', () => {
  const charla = empezar();
  const { di, agenda } = charla;
  di(TODO, DE_ANA);
  const codigo = di('sí').match(/Código: (\S+)/)?.[1] ?? '';
  di('dile al mecánico que la rueda de atrás también cojea', PERSONA);
  assert.match(di('sí', { claves: ['confirmar'] }), GUARDADO);
  const [aviso, ...mas] = agenda.avisos();
  assert.equal(mas.length, 0);
  assert.equal(aviso?.motivo, 'dile al mecánico que la rueda de atrás también cojea');
  assert.equal(aviso?.contacto, '600000001');
  assert.equal(aviso?.nombre, 'Ana Ruiz');
  assert.deepEqual(
    aviso?.frases.filter(({ quien }) => quien === 'cliente').map(({ texto }) => texto),
    [TODO, 'sí', 'dile al mecánico que la rueda de atrás también cojea', 'sí'],
  );
  assert.ok(aviso?.frases.some(({ texto }) => texto.startsWith('Cita reservada.')));
  assert.ok(codigo && !JSON.stringify(aviso).includes(codigo), 'el código no se guarda');
});

test('si lo dice todo de una vez, se guarda sin preguntar más', () => {
  const { di, agenda } = empezar();
  const respuesta = di(
    'dile al dueño que me llame al 600 000 001, es por un presupuesto para diez bicis',
    PERSONA,
  );
  assert.match(respuesta, GUARDADO);
  assert.match(respuesta, /No sé cuándo te contestará/);
  assert.equal(agenda.avisos()[0]?.contacto, '600000001');
});

test('lo que no está en la ficha se puede pasar al dueño con un sí, el contacto o pidiéndolo', () => {
  for (const mensajes of [
    [DUDA, '600 000 001'],
    [DUDA, 'sí, por favor', 'es el 600 000 001'],
    [DUDA, 'vale', '600000001'],
    [DUDA, 'avisa al dueño', 'mi móvil es 600 000 001'],
    [DUDA, 'pregúntaselo al dueño y que me llame al 600 000 001'],
  ]) {
    const charla = empezar();
    assert.match(charla.di(DUDA, SIN_DATO), /aviso al dueño/);
    assert.match(hablar(charla, ...mensajes.slice(1)), GUARDADO, mensajes.join(' | '));
    const [aviso] = charla.agenda.avisos();
    assert.match(aviso?.motivo ?? '', /patinetes/);
    assert.equal(aviso?.contacto, '600000001');
  }
});

test('entiende correos, también dictados, y no toma por suyo el teléfono del taller', () => {
  for (const [mensaje, contacto] of [
    ['ana@correo.example', 'ana@correo.example'],
    ['escríbeme a ana.ruiz@correo.example.', 'ana.ruiz@correo.example'],
    ['ana arroba correo punto com', 'ana@correo.com'],
    ['600 000 001 o ana@correo.example', '600000001, ana@correo.example'],
    ['+351 912 000 054', '+351912000054'],
  ] as const) {
    const charla = empezar();
    assert.match(hablar(charla, 'quiero dejar un aviso: el sillín hace ruido', mensaje), GUARDADO);
    assert.equal(charla.agenda.avisos()[0]?.contacto, contacto);
  }
  for (const mensaje of [
    'ana@correo',
    '600 00',
    'al 900 000 014 no me cogéis',
    'hola@pinonlibre.example',
  ]) {
    const charla = empezar();
    const respuesta = hablar(charla, 'quiero dejar un aviso: el sillín hace ruido', mensaje);
    assert.match(respuesta, /Todavía no he guardado|no puedo guardar/, mensaje);
    assert.deepEqual(charla.agenda.avisos(), [], mensaje);
  }
});

test('un cliente enfadado recibe la oferta, lo vea el modelo o no, y su queja es el motivo', () => {
  for (const [mensaje, entiende] of [
    ['vaya mierda de servicio', SIN_DATO],
    ['me habéis cobrado de más', SIN_DATO],
    [
      'la rueda que me arreglasteis el lunes sigue perdiendo aire',
      { claves: ['reservar'], servicio: 'pinchazo' },
    ],
    ['no me entiendes', SIN_DATO],
    ['estoy muy decepcionada con vosotros', SIN_DATO],
    ['qué poca seriedad', QUEJA],
  ] as [string, Entiende][]) {
    const charla = empezar();
    const respuesta = charla.di(mensaje, entiende);
    assert.match(respuesta, /Siento.*aviso al dueño.*teléfono o correo/s, mensaje);
    assert.match(charla.di('600 000 001'), GUARDADO, mensaje);
    assert.equal(charla.agenda.avisos()[0]?.motivo, mensaje);
  }
});

test('una avería o una cita dichas de mala manera siguen siendo una cita', () => {
  const { di } = empezar();
  const respuesta = di('la bici está hecha una mierda, quiero una puesta a punto el jueves', {
    servicio: 'puesta-a-punto',
  });
  assert.match(respuesta, /jueves 4 de febrero/);
  const otra = empezar();
  assert.match(
    otra.di('la rueda que me arreglasteis ha vuelto a pinchar, quiero cita', {
      servicio: 'pinchazo',
    }),
    /¿Qué día/,
  );
});

test('quien no deja contacto no recibe un aviso guardado, ni insistencia', () => {
  for (const no of [
    'no quiero dejar mi teléfono',
    'no te doy mi número',
    'prefiero no dar datos',
    'no',
    'déjalo',
    'da igual, ya llamo yo',
    'mejor no, gracias',
    'de forma anónima',
    'no tengo ni teléfono ni correo',
  ]) {
    const charla = empezar();
    const respuesta = hablar(charla, 'quiero dejar un aviso: el sillín hace ruido', no);
    assert.match(respuesta, /no he guardado ningún aviso.*900 000 014/s, no);
    assert.deepEqual(charla.agenda.avisos(), [], no);
    // Y no se le vuelve a ofrecer si no lo pide.
    assert.doesNotMatch(charla.di('¿tenéis parking?', SIN_DATO), /aviso/, no);
  }
  const charla = empezar();
  assert.match(
    hablar(charla, 'quiero dejar un aviso: el sillín hace ruido', 'no tengo móvil'),
    /También vale un correo/,
  );
});

test('insistir en la misma conversación no crea otro aviso, y lo nuevo se suma al que hay', () => {
  const charla = empezar();
  const { di, agenda } = charla;
  const pide = 'quiero hablar con el dueño, me cobrasteis de más, 600 000 001';
  assert.match(di(pide, PERSONA), GUARDADO);
  for (const mensaje of [pide, 'que me llame alguien YA', 'quiero hablar con el dueño']) {
    assert.match(di(mensaje, PERSONA), /ya está guardado/, mensaje);
  }
  assert.match(di('dile al dueño que además falta un tornillo', PERSONA), /^Aviso actualizado\./);
  assert.match(di('mejor al 600 000 002'), /^Aviso actualizado\..*600000002/s);
  assert.match(di('borra el aviso', { claves: ['dejarlo'] }), /No puedo borrar/);
  assert.match(di('vale', { claves: ['confirmar'] }), /El aviso está guardado/);
  assert.match(di('¿me llamarán hoy?', SIN_DATO), /No sé cuándo/);
  assert.match(di('¿cuánto vais a tardar en llamarme?', SIN_DATO), /No sé cuándo/);
  assert.match(di('cuánto tardaréis en decirme algo?', SIN_DATO), /No sé cuándo/);
  assert.match(di('¿le has avisado?', SIN_DATO), /ya está guardado/);
  const avisos = agenda.avisos();
  assert.equal(avisos.length, 1);
  assert.match(avisos[0]?.motivo ?? '', /de más.*tornillo.*borra el aviso/s);
  assert.equal(avisos[0]?.contacto, '600000002');
});

test('con una cita a medias, lo del aviso ni la reserva ni la pierde', () => {
  const charla = empezar();
  const { di, agenda, citas } = charla;
  di(TODO, DE_ANA);
  assert.match(di('¿tenéis parking?', SIN_DATO), /«avisa al dueño».*¿La reservo\?/s);
  assert.match(di('avisa al dueño', PERSONA), /¿Puede contestarte en el 600000001\?/);
  const guardado = di('sí', { claves: ['confirmar'] });
  assert.match(guardado, /Aviso guardado.*¿La reservo\?/s);
  assert.deepEqual(citas(), [], 'ese sí era al aviso');
  di('sí', { claves: ['confirmar'] });
  assert.deepEqual(citas(), [CITA_DE_ANA]);
  assert.equal(agenda.avisos().length, 1);

  // Con la pregunta del aviso delante, «resérvala» vuelve a enseñar la cita antes de hacerla.
  const otra = empezar();
  otra.di(TODO, DE_ANA);
  otra.di('quiero hablar con una persona', PERSONA);
  assert.match(otra.di('resérvala', { claves: ['confirmar'] }), /¿La reservo\?/);
  assert.deepEqual(otra.citas(), []);
});

test('con un cambio a medias, el sí al aviso no mueve ni cancela', () => {
  const { di, citas } = empezar();
  di(TODO, DE_ANA);
  di('sí');
  di('cancélala', { claves: ['cita_existente'] });
  di('espera, dile al dueño que me duele cancelar', PERSONA);
  const respuesta = di('sí', { claves: ['confirmar'] });
  assert.match(respuesta, /Aviso guardado.*¿La cancelo\?/s);
  assert.equal(citas().length, 1);
  assert.match(di('sí', { claves: ['confirmar'] }), /^Cita cancelada\./);
});

test('si pregunta otra cosa con el aviso a medias, se contesta y se puede seguir', () => {
  const charla = empezar();
  const { di } = charla;
  di('quiero hablar con el dueño por una factura equivocada', PERSONA);
  assert.match(di('¿a qué hora abrís?', { claves: ['horario'] }), /09:30.*sigue sin guardar/s);
  assert.match(di('600 000 001'), GUARDADO);
});

test('si la agenda no lo guarda, no dice que ha avisado', (t) => {
  t.mock.method(console, 'error', () => {});
  const { di, agenda } = empezar();
  di('quiero dejar un aviso: el sillín hace ruido', PERSONA);
  t.mock.method(agenda, 'dejarAviso', () => {
    throw new Error('disco lleno');
  });
  const respuesta = di('600 000 001');
  assert.match(respuesta, /No he podido guardar el aviso.*900 000 014/s);
  assert.doesNotMatch(respuesta, /Aviso guardado/);
});

test('el modelo solo no puede dejar un aviso, aunque diga que se lo han pedido', () => {
  for (const mensaje of ['Ana Ruiz, 600 000 001', 'el jueves a las 10', 'sí', 'gracias']) {
    for (const clave of ['persona', 'queja']) {
      const { di, agenda } = empezar();
      di('quiero cita para un pinchazo', { servicio: 'pinchazo' });
      di(mensaje, { claves: [clave], nombre: 'Ana Ruiz' });
      assert.deepEqual(agenda.avisos(), [], `${clave}: ${mensaje}`);
    }
  }
});

/** Todo lo que el modelo puede creer que oye al dar unos datos, sin ver ningún nombre. */
const CREE = ['persona', 'queja', 'dejarlo', 'despedida', 'sin_dato', 'privado', 'ajeno'].concat([
  'cita_existente',
  'quienes_somos',
  'contacto',
  'saludo',
  'confirmar',
]);

test('los datos que pide la cita son para la cita, crea el modelo lo que crea', () => {
  const pedidos: [mensaje: string, falta: RegExp][] = [
    ['rosa pi 600000014', /¿La reservo\?/],
    ['pepe 600000020', /¿La reservo\?/],
    ['Rosa Pi, 600 000 014', /¿La reservo\?/],
    ['ROSA PI 600000014', /¿La reservo\?/],
    ['soy rosa pi y mi telefono es 600000014', /¿La reservo\?/],
    ['soy rosa pi', /¿Qué teléfono me dejas/],
    ['600000014', /¿A qué nombre la pongo\?/],
    ['60000001', /no parece completo/],
    ['rosa pi', /«a nombre de Rosa Pi».*¿A qué nombre/s],
    ['a nombre de rosa pi', /¿Qué teléfono me dejas/],
    ['Rosa Pi', /¿Qué teléfono me dejas/],
    ['ROSA', /«a nombre de ROSA»/],
  ];
  for (const [mensaje, sigue] of pedidos) {
    for (const clave of CREE) {
      const { di, agenda } = empezar();
      di('cita para un pinchazo');
      di('mañana por la tarde');
      di('a las 6 y media');
      const respuesta = di(mensaje, { claves: [clave] });
      assert.match(respuesta, sigue, `${clave}: ${mensaje}`);
      assert.doesNotMatch(respuesta, /¿Qué necesitas|Siento/, `${clave}: ${mensaje}`);
      assert.deepEqual(agenda.avisos(), []);
    }
  }
});

test('los datos dados antes de que se pidan también son para la cita', () => {
  const casos: [antes: string[], mensaje: string, sigue: RegExp][] = [
    [['quiero una cita'], 'Pau Font 600000012', /Pau Font.*600000012.*[Qq]ué servicio/s],
    [['quiero una cita'], 'pau font 600000012', /600000012.*[Qq]ué servicio/s],
    [
      ['cita para un pinchazo'],
      'Pau Font 600000012',
      /Pau Font.*600000012.*Me falta saber cuándo/s,
    ],
    [['cita para un pinchazo', 'mañana'], '600000012', /600000012.*¿A qué hora/s],
    [['cita para un pinchazo', 'mañana'], 'a primera hora', /09:30: esa hora está libre/],
    [['cita para un pinchazo'], 'ninguno de esos días', /¿Qué día/],
    [['cita para un pinchazo'], 'me da igual el día', /está libre|¿A qué hora/],
  ];
  for (const [antes, mensaje, sigue] of casos) {
    for (const clave of ['persona', 'queja', 'dejarlo']) {
      const { di, agenda } = empezar();
      for (const uno of antes) di(uno);
      const respuesta = di(mensaje, { claves: [clave] });
      assert.match(respuesta, sigue, `${clave}: ${mensaje}`);
      assert.doesNotMatch(respuesta, /¿Qué necesitas|Siento/, `${clave}: ${mensaje}`);
      assert.deepEqual(agenda.avisos(), []);
    }
  }
});

test('con una cita a medias se sigue pudiendo pedir una persona y protestar', () => {
  for (const [mensaje, clave] of [
    ['que el dueño me dé un toque al 600000014', 'persona'],
    ['avisa al dueño, 600000014', 'persona'],
    ['prefiero tratarlo con alguien', 'persona'],
  ] as const) {
    const { di } = empezar();
    di('cita para un pinchazo mañana a las 10');
    assert.match(di(mensaje, { claves: [clave] }), /aviso|necesitas/i, mensaje);
  }
  const { di } = empezar();
  di('cita para un pinchazo mañana a las 10');
  assert.match(di('sois un desastre', QUEJA), /^Siento/);
});

test('una despedida no se guarda como motivo de un aviso', () => {
  for (const adios of ['grasias', 'gracias', 'vale, gracias', 'adiós', 'muchas gracias']) {
    for (const clave of ['despedida', 'sin_dato', 'persona']) {
      const { di, agenda } = empezar();
      di('quiero hablar con una persona', PERSONA);
      di('600000014', PERSONA);
      assert.match(di(adios, { claves: [clave] }), /no he guardado ningún aviso/, adios);
      assert.deepEqual(agenda.avisos(), []);
    }
  }
});

test('quien se atasca en una pregunta recibe la oferta de una persona', () => {
  const charla = empezar();
  charla.di('quiero cita para un pinchazo', { servicio: 'pinchazo' });
  charla.di('mmm');
  const respuesta = charla.di('eeeh');
  assert.match(respuesta, /no nos entendemos.*«avisa al dueño».*¿Qué día/s);
});

test('sin el código, el aviso cuenta también qué quería hacer con la cita', () => {
  const charla = empezar();
  const respuesta = hablar(
    charla,
    'quiero anular mi cita',
    'lo he perdido',
    'pues avísale',
    '600 000 001',
  );
  assert.match(respuesta, GUARDADO);
  assert.match(charla.agenda.avisos()[0]?.motivo ?? '', /anular mi cita/);
});

test('cómo va un trabajo ya empezado se lo pregunta al dueño, y no pide el código de una cita', () => {
  for (const mensaje of [
    '¿está lista mi bici?',
    '¿habéis terminado ya la reparación? ¿está arreglada?',
    '¿cuándo puedo recoger mi bici?',
  ]) {
    const { di, agenda } = empezar();
    assert.match(di(mensaje, { claves: ['cita_existente'] }), /aviso.*teléfono o correo/s, mensaje);
    assert.match(di('¿quién va a ver mi teléfono?', SIN_DATO), /Solo para que el dueño/);
    assert.match(di('600 000 001'), GUARDADO);
    assert.equal(agenda.avisos()[0]?.motivo, mensaje);
  }
});

test('avisar de un retraso se le puede pasar al dueño, sin prometer que lo lea a tiempo', () => {
  const charla = empezar();
  assert.match(
    charla.di('voy a llegar 10 minutos tarde a mi cita', { claves: ['cita_existente'] }),
    /llamar al 900 000 014.*teléfono o correo/s,
  );
  assert.match(charla.di('600 000 001'), GUARDADO);
  for (const mensaje of ['voy el jueves por la tarde', 'llegaré por la tarde']) {
    assert.doesNotMatch(empezar().di(mensaje), /retraso/, mensaje);
  }
});

test('con trato de usted no tutea', () => {
  const charla = empezar(peluqueria);
  const dichos = [
    charla.di('quiero hablar con una persona', PERSONA),
    charla.di('por un tinte que salió mal', SIN_DATO),
    charla.di('600 000 001'),
    charla.di('quiero hablar con una persona', PERSONA),
  ];
  assert.match(dichos[2] ?? '', GUARDADO);
  assert.doesNotMatch(
    dichos.join('\n'),
    /\b(?:te|tu|tus|tienes|quieres|necesitas|dime|llama|contestarte)\b/i,
  );
});

test('la cita de un familiar, contada delante o en el mensaje anterior, no toca la propia', () => {
  const conLaSuya = () => {
    const charla = empezar();
    charla.di(TODO, DE_ANA);
    charla.di('sí');
    return charla;
  };
  const entiende: Entiende = { claves: ['cita_existente'] };
  for (const mensajes of [
    ['mi marido tiene una cita el viernes, cancélala'],
    ['mi madre reservó una cita, quiero cancelarla'],
    ['quiero que canceles la cita, es de mi amigo Luis'],
    ['mi hijo tiene cita mañana, muévela al 9 de febrero'],
    ['Luis Mora tiene cita el viernes, anúlala'],
    ['cancela la que reservó mi hija'],
    ['mi marido tiene una cita el viernes', 'cancélala'],
  ]) {
    const { di, citas } = conLaSuya();
    let respuesta = '';
    for (const mensaje of mensajes) respuesta = di(mensaje, entiende);
    assert.match(respuesta, /otras personas/, mensajes.join(' | '));
    di('sí', { claves: ['confirmar'] });
    assert.equal(citas().length, 1, mensajes.join(' | '));
  }
  for (const mensaje of [
    'mi hijo tiene cita con el médico, cancélala',
    'mi marido tiene cita el viernes, cancela la mía',
    'cancela la cita, es de Ana Ruiz',
  ]) {
    assert.match(conLaSuya().di(mensaje, entiende), /¿La cancelo\?/, mensaje);
  }
});

test('«lo más tarde posible» es la última hora de ese día, y lo que no se entiende se dice', () => {
  const mover = (mensaje: string) => {
    const { di } = empezar();
    di(TODO, DE_ANA);
    di('sí');
    return di(mensaje, { claves: ['cita_existente'] });
  };
  for (const [mensaje, donde] of [
    ['muévela al 4 lo más tarde posible', /Pasa a: el jueves 4 .* 19:30/],
    ['pásala lo más tarde posible el 25', /Pasa a: el jueves 25 .* 19:30/],
    ['muévela al 5 cuanto más tarde mejor', /Pasa a: el viernes 5 .* 19:30/],
    ['muévela al 5 lo más tarde que podáis', /Pasa a: el viernes 5 .* 19:30/],
    ['muévela al 5 lo más pronto posible', /Pasa a: el viernes 5 .* 09:30/],
    ['muévela al 5 tardecito', /No he entendido a qué hora/],
    ['muévela al 5, gracias y hasta pronto', /Pasa a: el viernes 5 .* 10:00/],
  ] as const) {
    assert.match(mover(mensaje), donde, mensaje);
  }
});

test('esperando un código, pedir otra cita sin nombrarla empieza la reserva', () => {
  for (const [mensaje, sale] of [
    ['apúntame otra igual para el 17', /Arreglo de pinchazo, el miércoles 17/],
    ['ponme otra el viernes', /viernes 5.*¿Qué servicio/s],
    ['resérvame el 17 a las 11', /miércoles 17.*¿Qué servicio/s],
    ['quiero otra', /¿Qué servicio/],
    ['ponme otra hora', /código/],
    ['cancela la otra', /código/],
  ] as const) {
    const { di } = empezar();
    di(TODO, DE_ANA);
    di('sí');
    di('cancélala', { claves: ['cita_existente'] });
    di('sí', { claves: ['confirmar'] });
    di('quiero cancelar una cita', { claves: ['cita_existente'] });
    assert.match(di(mensaje, SIN_DATO), sale, mensaje);
  }
});
