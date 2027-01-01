import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leerCodigos } from '../src/codigos.ts';
import { esSi } from '../src/lectura.ts';
import { DE_ANA, empezar, peluqueria, TODO, taller } from './charla.ts';

const EXISTENTE = { claves: ['cita_existente'] };
const CLAVES = ['cita_existente', 'reservar', 'sin_dato', 'dejarlo', 'confirmar'];

/** Quien tiene, de otro día, un pinchazo el miércoles 3 a las 10:00. */
function conCita(ficha = taller, hora = '10:00') {
  const charla = empezar(ficha);
  const { codigo } = charla.agenda.reservar({
    servicio: ficha.servicios.find((uno) => uno.id === 'pinchazo')?.id ?? 'corte',
    fecha: '2027-02-03',
    hora,
    nombre: 'Ana Ruiz',
    telefono: '600000001',
  });
  const cambios = () =>
    charla
      .citas()
      .reverse()
      .slice(1)
      .map(({ tipo, fecha, hora: suya }) => [tipo, fecha, suya].filter(Boolean).join(' '));
  return { ...charla, codigo, cambios };
}

/** Con la cita recién reservada en esta conversación: pinchazo, martes 2 a las 10:00. */
function recien() {
  const charla = empezar();
  charla.di(TODO, DE_ANA);
  charla.di('sí');
  return charla;
}

test('1. «cambiar la hora», sin decir «cita», pide el código y mueve la que hay', () => {
  for (const frase of [
    'quiero cambiar la hora',
    'cambiar hora',
    'quiero cambiar el día',
    'hola, quería cambiar la hora',
    '¿me podéis cambiar la hora?',
    'necesito otra hora para mi cita',
    'necesito otro día',
    'modificar la fecha',
    'cambiar cita',
  ]) {
    for (const clave of CLAVES) {
      const { di, codigo, cambios } = conCita();
      assert.match(di(frase, { claves: [clave] }), /Para mover tu cita necesito su código/, frase);
      di(codigo, { claves: ['reservar'] });
      assert.match(di('el jueves a las 12'), /Pasa a: el jueves 4 de febrero a las 12:00/, frase);
      di('sí', { claves: ['confirmar'] });
      assert.deepEqual(cambios(), ['movida 2027-02-04 12:00'], `${clave}: ${frase}`);
    }
  }
  // Con una cita a medias sigue cambiando esa.
  const { di } = empezar();
  di(TODO, DE_ANA);
  assert.match(di('quiero cambiar la hora'), /Arreglo de pinchazo, el martes 2.*¿A qué hora/s);
  // Y cambiar una pieza sigue siendo pedir cita.
  assert.match(
    empezar().di('quiero cambiar la cadena el jueves', { servicio: 'transmision' }),
    /Cambio de cadena y piñones, el jueves 4/,
  );
});

test('1. un código con una reserva sin servicio deja la reserva y sigue con la cita', () => {
  const { di, codigo, cambios } = conCita();
  assert.match(di('quiero cita'), /¿Qué servicio necesitas\?/);
  const abierta = di(codigo, { claves: ['reservar'] });
  assert.match(abierta, /Esta es tu cita.*¿Quieres moverla o cancelarla\?/s);
  assert.doesNotMatch(abierta, /qué servicio/);
  assert.match(di('a las 12'), /Pasa a: el miércoles 3 de febrero a las 12:00/);
  di('sí');
  assert.deepEqual(cambios(), ['movida 2027-02-03 12:00']);
  // Lo que ya había dicho no hay que repetirlo.
  const otra = conCita();
  otra.di('quiero que sea el viernes a las 12');
  assert.match(otra.di(otra.codigo), /Pasa a: el viernes 5 de febrero a las 12:00/);
});

const SE_ARREPIENTE = [
  'quiero conservarla',
  'prefiero dejarla',
  'la mantengo',
  'uf, no, al final voy',
  'pensándolo mejor, la mantengo',
  'mejor la conservo',
  'mejor me la quedo',
  'me la quedo',
  'mejor dejarla',
  'al final sí que voy',
  'no quiero perderla',
  'iré',
  'no la toques',
  'que se quede como está',
  'nada, nada',
  'olvida lo que he dicho',
  'sigue en pie',
  'pues entonces voy',
  'prefiero la que tenía',
];

test('2. arrepentirse con otras palabras también la deja como estaba', () => {
  for (const pide of ['cancela', 'mueve al viernes a las 12']) {
    for (const frase of SE_ARREPIENTE) {
      for (const clave of CLAVES) {
        const { di, codigo, cambios } = conCita();
        di(`${pide} ${codigo}`, EXISTENTE);
        assert.match(di(frase, { claves: [clave] }), /sigue como estaba/, `${pide}: ${frase}`);
        di('vale, gracias', { claves: ['despedida'] });
        assert.deepEqual(cambios(), [], `${pide}: ${frase}`);
      }
    }
  }
});

test('2. si no se entiende lo que dice ante el resumen, un «vale» de después no lo confirma', () => {
  for (const [pide, hecho] of [
    ['cancela', 'cancelada'],
    ['mueve al viernes a las 12', 'movida 2027-02-05 12:00'],
  ] as const) {
    for (const cierre of ['vale, gracias', 'vale', 'ok', 'perfecto, gracias', 'de acuerdo']) {
      const { di, codigo, cambios } = conCita();
      di(`${pide} ${codigo}`, EXISTENTE);
      assert.match(di('uy qué lío tengo'), /No sé si quieres seguir/, pide);
      assert.match(di(cierre, { claves: ['confirmar'] }), /contesta solo «sí»/, cierre);
      assert.deepEqual(cambios(), [], cierre);
      di('sí, gracias');
      assert.deepEqual(cambios(), [hecho], cierre);
    }
  }
  // Tampoco después de una duda que no se sabe contestar.
  const { di, codigo, cambios } = conCita();
  di(`cancela ${codigo}`, EXISTENTE);
  di('¿tenéis parking?', { claves: ['sin_dato'] });
  di('vale, gracias', { claves: ['despedida'] });
  assert.deepEqual(cambios(), []);
  // Un resumen nuevo se confirma como siempre.
  di('mejor muévela al viernes');
  di('vale');
  assert.deepEqual(cambios(), ['movida 2027-02-05 10:00']);
});

test('3. a quien avisa de que no puede ir se le dice cómo moverla o cancelarla', () => {
  for (const frase of [
    'no voy a poder ir a la cita',
    'al final no puedo ir a la cita',
    'me ha surgido algo y no puedo ir',
    'no podré ir',
    'no puedo acercarme el miércoles',
    'no llegaré',
    'tengo que faltar',
    'no me va a dar tiempo a ir',
    'no puedo mañana',
  ]) {
    for (const clave of [...CLAVES, 'despedida']) {
      const respuesta = conCita().di(frase, { claves: [clave] });
      assert.match(respuesta, /mover o cancelar tu cita necesito su código/, `${clave}: ${frase}`);
    }
  }
  // Pero quien pide una y dice cuándo no puede no tiene ninguna.
  assert.match(
    empezar().di('un pinchazo, el lunes no puedo ir', { servicio: 'pinchazo' }),
    /¿Qué día/,
  );
});

test('4. corregir el teléfono de la cita hecha dice que aquí no se cambia', () => {
  for (const frase of [
    'me he equivocado de teléfono, es el 600 000 002',
    'el teléfono está mal, es 600 000 002',
    'cambia el teléfono por el 600 000 002',
    'he puesto mal el teléfono: 600 000 002',
    'quiero cambiar el teléfono, es el 600 000 002',
    'Mi teléfono es el 600 000 002, no el que he puesto',
    'mi nombre es Eva Sol, no Ana Ruiz',
    'es 600 000 002, no 600 000 001',
    'apunta mejor el 600 000 002',
  ]) {
    for (const clave of CLAVES) {
      const abierta = conCita();
      abierta.di(abierta.codigo);
      for (const { di } of [recien(), abierta]) {
        const respuesta = di(frase, { claves: [clave] });
        assert.match(respuesta, /solo puedo cambiar el día y la hora.*900 000 014/, frase);
        assert.doesNotMatch(respuesta, /¿Qué día/, `${clave}: ${frase}`);
      }
    }
  }
});

test('5 y 6. el código, el día y la hora en un mensaje llevan directamente al resumen', () => {
  for (const [frase, destino] of [
    [
      'no puedo ir el miércoles, ¿puede ser el viernes a las 12? {c}',
      'viernes 5 de febrero a las 12:00',
    ],
    ['mi código es {c} y quiero ir el viernes a las 12', 'viernes 5 de febrero a las 12:00'],
    [
      'tengo cita el miércoles 3 a las 10 y no puedo, ponme el jueves 4 a las 11. mi código: {c}',
      'jueves 4 de febrero a las 11:00',
    ],
    [
      'No voy a poder ir el miércoles 3 a las 10. ¿Podemos dejarlo para el jueves 4 a las 11? {c}',
      'jueves 4 de febrero a las 11:00',
    ],
    [
      'En vez del miércoles 3 a las 10 quiero ir el jueves 4 a las 11, {c}',
      'jueves 4 de febrero a las 11:00',
    ],
    [
      'la cita del miércoles 3 a las 10 pásala al jueves 4 a las 11, {c}',
      'jueves 4 de febrero a las 11:00',
    ],
    ['mueve {c} del miércoles 3 a las 10 al jueves 4 a las 11', 'jueves 4 de febrero a las 11:00'],
    ['cambia la cita del miércoles a las 12, {c}', 'miércoles 3 de febrero a las 12:00'],
  ] as const) {
    for (const clave of CLAVES) {
      const { di, codigo } = conCita();
      const respuesta = di(frase.replace('{c}', codigo), { claves: [clave] });
      assert.ok(respuesta.includes(`Pasa a: el ${destino}`), `${clave}: ${frase}\n${respuesta}`);
    }
  }
  // Con el código en el segundo mensaje, igual.
  const { di, codigo } = conCita();
  di('no puedo ir el miércoles, ¿puede ser el viernes a las 12?', EXISTENTE);
  assert.match(di(codigo), /Pasa a: el viernes 5 de febrero a las 12:00/);
  // Quien solo avisa o solo mira no la mueve.
  for (const frase of [
    'no puedo ir el miércoles, {c}',
    '¿a qué hora es mi cita del miércoles? {c}',
  ]) {
    const otra = conCita();
    assert.match(
      otra.di(frase.replace('{c}', otra.codigo), EXISTENTE),
      /¿Quieres moverla o cancelarla\?/,
      frase,
    );
  }
});

test('7. una hora que no se entiende se dice, y no se cambia por otra', () => {
  for (const frase of [
    'al viernes a las 25:00',
    'al viernes a las 99',
    'al viernes a las 12:75',
    'al viernes a las xx',
  ]) {
    const { di, codigo } = conCita();
    const respuesta = di(`mueve mi cita ${codigo} ${frase}`, EXISTENTE);
    assert.match(
      respuesta,
      /No he entendido a qué hora.*viernes 5 de febrero.*¿A qué hora/s,
      frase,
    );
    assert.doesNotMatch(respuesta, /Pasa a/, frase);
  }
  for (const frase of [
    'cambiar cita {c} jueves 4 11',
    'mover {c} del miércoles 3 a las 10 al jueves 4 11',
  ]) {
    const { di, codigo } = conCita();
    assert.match(
      di(frase.replace('{c}', codigo), EXISTENTE),
      /Pasa a: el jueves 4 de febrero a las 11:00/,
      frase,
    );
  }
  const { di, codigo } = conCita(peluqueria);
  const noche = di(`mueva mi cita ${codigo} al viernes a las 4 de la madrugada`, EXISTENTE);
  assert.match(noche, /a las 04:00 no puede ser/);
  assert.doesNotMatch(noche, /Pasa a/);
});

test('8. un «sí» con una frase que ya vale confirma, y con una condición no', () => {
  for (const si of [
    'sí, todo correcto',
    'sí, es correcto',
    'sí, está perfecto',
    'sí, todo bien',
    'así está bien',
    'sí, me viene bien',
    'sí, los datos son correctos',
    'sí, la quiero',
    'sí, así',
    'sí, todo está bien',
    'Sí todo correcto, gracias',
  ]) {
    const { di, citas } = empezar();
    di(TODO, DE_ANA);
    assert.match(di(si, { claves: ['confirmar'] }), /^Cita reservada/, si);
    assert.equal(citas().length, 1, si);
    const mueve = conCita();
    mueve.di(`mueve ${mueve.codigo} al viernes`, EXISTENTE);
    assert.match(mueve.di(si, { claves: ['confirmar'] }), /^Cita movida/, si);
  }
  for (const no of [
    'si está bien',
    'si todo está bien',
    'si los datos son correctos',
    'sí, si está bien',
    'sí, bien',
    'sí, la quiero cambiar',
    'casi, está bien',
    'así no',
  ]) {
    assert.equal(esSi(no), false, no);
  }
  // «La quiero», a «¿La cancelo?», es que no.
  for (const duda of ['sí, la quiero', 'así está bien', 'sí, me viene bien']) {
    const { di, codigo, cambios } = conCita();
    di(`cancela ${codigo}`, EXISTENTE);
    di(duda, { claves: ['confirmar'] });
    assert.deepEqual(cambios(), [], duda);
  }
  const { di, codigo, cambios } = conCita();
  di(`cancela ${codigo}`, EXISTENTE);
  di('sí, todo correcto');
  assert.deepEqual(cambios(), ['cancelada']);
});

test('9. un cambio relativo en el segundo mensaje se cuenta desde la cita', () => {
  for (const [frase, hora] of [
    ['una hora más tarde', '12:30'],
    ['media hora antes', '11:00'],
    ['una hora después', '12:30'],
    ['adelántala una hora', '10:30'],
    ['retrásala media hora', '12:00'],
    ['atrásala una hora', '12:30'],
  ] as const) {
    for (const primero of ['quiero mover la cita {c}', '{c}']) {
      const { di, codigo } = conCita(taller, '11:30');
      di(primero.replace('{c}', codigo), EXISTENTE);
      assert.match(di(frase), new RegExp(`Pasa a: el miércoles 3 de febrero a las ${hora}`), frase);
    }
  }
});

test('10. con dos citas, el día al que no puede ir dice cuál es', () => {
  for (const [frase, esperado] of [
    ['no puedo ir el jueves, cancélala', /voy a cancelar.*jueves 4/s],
    ['el jueves no puedo, cancélala', /voy a cancelar.*jueves 4/s],
    ['no puedo ir el jueves, pásala al viernes', /Ahora: el jueves 4.*Pasa a: el viernes 5/s],
  ] as const) {
    const { di, codigo, agenda } = conCita();
    const otra = agenda.reservar({
      servicio: 'frenos',
      fecha: '2027-02-04',
      hora: '11:00',
      nombre: 'Ana Ruiz',
      telefono: '600000001',
    });
    di(otra.codigo);
    di('no');
    di(codigo);
    di('no');
    assert.match(di(frase, EXISTENTE), esperado, frase);
  }
});

test('11. «la segunda», a «¿moverla o cancelarla?», es cancelarla', () => {
  for (const clave of CLAVES) {
    for (const [frase, esperado] of [
      ['la segunda', /¿La cancelo\?/],
      ['lo segundo', /¿La cancelo\?/],
      ['la primera', /Vamos a mover tu cita/],
      ['pues no sé qué hacer con ella', /moverla a otro día u otra hora, o cancelarla\?/],
    ] as const) {
      const { di, codigo } = conCita();
      di(codigo);
      assert.match(di(frase, { claves: [clave] }), esperado, `${clave}: ${frase}`);
    }
  }
});

test('12 y 13. «soy de los que…» no es un nombre, y «nadia el amrani» lo es entero', () => {
  const nombreDe = (respuesta: string) => respuesta.match(/- Nombre: (.*)/)?.[1];
  for (const [frase, nombre, esperado] of [
    ['soy de los que madrugan, 600 000 054', 'madrugan', 'Sara Lino'],
    ['soy el que llamó ayer, 600 000 054', 'llamó ayer', 'Sara Lino'],
    ['soy de las que siempre llegan tarde, 600 000 054', '', 'Sara Lino'],
    ['Soy nadia el amrani, 600 000 054', 'Nadia el amrani', 'Nadia El Amrani'],
    ['nadia el amrani, 600 000 054', 'Nadia el amrani', 'Nadia El Amrani'],
  ] as const) {
    const { di } = empezar();
    di('pinchazo el viernes a las 11', { servicio: 'pinchazo' });
    di('Sara Lino', { nombre: 'Sara Lino' });
    assert.equal(nombreDe(di(frase, { nombre })), esperado, frase);
  }
});

test('14. las respuestas a la lista de días eligen uno o enseñan otros', () => {
  for (const [frase, esperado] of [
    ['cuanto antes', /lunes 1 de febrero a las 12:15/],
    ['el que antes puedas', /lunes 1 de febrero a las 12:15/],
    ['lo antes posible', /lunes 1 de febrero a las 12:15/],
    ['el más próximo', /lunes 1 de febrero a las 12:15/],
    ['otro', /Jueves 4 de febrero/],
    ['esos no', /Jueves 4 de febrero/],
    ['después de esos', /Jueves 4 de febrero/],
    ['ninguno', /Jueves 4 de febrero/],
    ['más tarde', /Jueves 4 de febrero/],
    ['¿no hay nada más?', /Jueves 4 de febrero/],
    ['¿tenéis más opciones?', /Jueves 4 de febrero/],
    ['el de en medio', /martes 2 de febrero/],
    ['el del medio', /martes 2 de febrero/],
  ] as const) {
    for (const clave of ['reservar', 'sin_dato']) {
      const { di } = empezar();
      di('un pinchazo', { servicio: 'pinchazo' });
      const respuesta = di(frase, { claves: [clave] });
      assert.match(respuesta, esperado, `${clave}: ${frase}`);
      assert.doesNotMatch(respuesta, /no puedo contestar|no tengo ese dato/, `${clave}: ${frase}`);
    }
  }
});

test('15. «¿y si es un pinchazo?» cambia el servicio, y preguntar su precio no', () => {
  for (const frase of ['y si es un pinchazo?', '¿y si fuera solo un pinchazo?']) {
    for (const claves of [['servicio_pinchazo'], ['reservar'], ['sin_dato']]) {
      const { di } = empezar();
      di('Una puesta a punto el jueves a las 11, Ana Ruiz, 600 000 001', {
        servicio: 'puesta-a-punto',
        nombre: 'Ana Ruiz',
      });
      const respuesta = di(frase, { claves, servicio: 'pinchazo' });
      assert.match(respuesta, /- Servicio: Arreglo de pinchazo/, frase);
      assert.doesNotMatch(respuesta, /no puedo contestar/, frase);
    }
  }
  const { di } = empezar();
  di('Una puesta a punto el jueves a las 11, Ana Ruiz, 600 000 001', {
    servicio: 'puesta-a-punto',
    nombre: 'Ana Ruiz',
  });
  assert.match(
    di('¿y si es un pinchazo cuánto cuesta?', { claves: ['servicio_pinchazo'] }),
    /12.*- Servicio: Puesta a punto/s,
  );
});

test('16. un código con muchas vocales, en minúsculas y sin guion, también se lee', () => {
  for (const [frase, codigo] of [
    ['cambia el día de mi cita wwjjeaffne: el jueves 11 a las 10', 'WWJJE-AFFNE'],
    ['mi cita es axefk xhzxa', 'AXEFK-XHZXA'],
    ['cancela mazdg seqye por favor', 'MAZDG-SEQYE'],
    ['por la tarde mazdg seqye', 'MAZDG-SEQYE'],
  ] as const) {
    assert.deepEqual(leerCodigos(frase).codigos, [codigo], frase);
  }
  for (const frase of [
    'el que me representa',
    'llego tarde antes del cambio',
    'entre meses',
    'la presentare manana',
    'desde fuera',
  ]) {
    assert.deepEqual(leerCodigos(frase).codigos, [], frase);
  }
});
