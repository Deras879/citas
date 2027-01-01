import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Ficha } from '../src/ficha.ts';
import { opcionesDe } from '../src/opciones.ts';
import { empezar, peluqueria, TODO, taller } from './charla.ts';
import { entender } from './montar-chat.ts';

/** Una conversación en la que se puede pulsar lo que ofrece la última respuesta. */
function charlar(ficha: Ficha = taller) {
  const charla = empezar(ficha);
  let respuesta = '';
  /** Con `entendidos`, lo que el modelo cree oír aunque se equivoque. */
  const escribir = (mensaje: string, claves?: string[]) => {
    const { peticiones, nombre } = entender(mensaje);
    respuesta = charla.di(mensaje, {
      claves: claves ?? peticiones.map((una) => una.clave),
      nombre,
    });
    return respuesta;
  };
  const botones = () => opcionesDe(respuesta, ficha).flatMap((grupo) => grupo.botones);
  const pulsar = (letrero: string, claves?: string[]) => {
    const boton = botones().find((uno) => uno.letrero === letrero || uno.dice === letrero);
    assert.ok(boton, `no hay ningún botón «${letrero}» en: ${respuesta}`);
    return escribir(boton.dice, claves);
  };
  return { ...charla, escribir, pulsar, botones, grupos: () => opcionesDe(respuesta, ficha) };
}

/** Lo que un modelo pequeño puede creer que se le ha pedido al pulsar un botón. */
const MALENTENDIDOS = [
  ['reservar'],
  ['confirmar'],
  ['sin_dato'],
  ['cita_existente'],
  ['horario'],
  ['privado'],
  ['persona'],
  ['queja'],
  ['dejarlo'],
];

test('se reserva solo con botones y con los datos de quien viene', () => {
  const { pulsar, escribir, citas } = charlar();
  escribir('Quiero una cita');
  assert.match(pulsar('Arreglo de pinchazo'), /¿Qué día/);
  assert.match(pulsar('11:30'), /martes 2 de febrero a las 11:30|lunes 1 de febrero/);
  escribir('soy Ana Ruiz, 600 000 001');
  assert.match(pulsar('Sí, resérvala'), /^Cita reservada\./);
  assert.equal(citas().length, 1);
});

test('cada botón de día y hora lleva a ese día y esa hora, entienda lo que entienda el modelo', () => {
  for (const ficha of [taller, peluqueria]) {
    const servicio = ficha.servicios[0]?.nombre ?? '';
    const pedir = `Quiero una cita: ${servicio}`;
    const muestra = charlar(ficha);
    muestra.escribir(pedir);
    const grupos = muestra.grupos();
    assert.equal(grupos.length, 3);
    for (const { titulo = '', linea = '', botones } of grupos) {
      assert.ok(linea.startsWith(`- ${titulo}: `));
      for (const { letrero, dice } of botones) {
        for (const claves of MALENTENDIDOS) {
          const otra = charlar(ficha);
          otra.escribir(pedir);
          const respuesta = otra.escribir(dice, claves);
          const dia = titulo.charAt(0).toLowerCase() + titulo.slice(1);
          assert.ok(
            respuesta.includes(`el ${dia} a las ${letrero}`),
            `«${dice}» (${claves}): ${respuesta}`,
          );
          assert.deepEqual(otra.citas(), []);
        }
      }
    }
  }
});

test('cada hora de un día ya elegido se queda con esa hora', () => {
  const muestra = charlar();
  muestra.escribir('Un pinchazo el martes 2 de febrero');
  assert.ok(muestra.botones().length > 3);
  for (const { letrero } of muestra.botones()) {
    for (const claves of MALENTENDIDOS) {
      const otra = charlar();
      otra.escribir('Un pinchazo el martes 2 de febrero');
      assert.match(otra.pulsar(letrero, claves), new RegExp(`a las ${letrero}`), `${claves}`);
    }
  }
});

test('ante el resumen solo reserva el «sí», y los demás botones hacen lo que dicen', () => {
  for (const claves of MALENTENDIDOS) {
    const ver = (letrero: string) => {
      const charla = charlar();
      charla.escribir(TODO);
      const respuesta = charla.pulsar(letrero, claves);
      return { respuesta, citas: charla.citas().length };
    };
    assert.equal(ver('Sí, resérvala').citas, 1);
    const hora = ver('Otra hora');
    assert.match(hora.respuesta, /¿A qué hora/, `${claves}`);
    const dia = ver('Otro día');
    assert.match(dia.respuesta, /¿Qué día/, `${claves}`);
    const no = ver('No, déjalo');
    assert.match(no.respuesta, /no reservo nada/, `${claves}`);
    assert.equal(hora.citas + dia.citas + no.citas, 0);
  }
});

test('mover y cancelar con botones', () => {
  for (const claves of MALENTENDIDOS) {
    const reservada = () => {
      const charla = charlar();
      charla.escribir(TODO);
      charla.pulsar('Sí, resérvala');
      return charla;
    };
    const tipos = (charla: ReturnType<typeof charlar>) => charla.citas().map(({ tipo }) => tipo);

    const mueve = reservada();
    mueve.escribir('mueve mi cita al miércoles a las 12:00');
    assert.match(mueve.pulsar('Sí, muévela', claves), /^Cita movida\./, `${claves}`);

    const otra = reservada();
    otra.escribir('mueve mi cita al miércoles a las 12:00');
    assert.match(otra.pulsar('Otra hora', claves), /¿(?:A qué hora|Cuál prefieres)/, `${claves}`);

    const dia = reservada();
    dia.escribir('mueve mi cita al miércoles a las 12:00');
    assert.match(dia.pulsar('Otro día', claves), /¿Qué día/, `${claves}`);
    assert.match(
      dia.pulsar('El miércoles 3 de febrero a las 13:30'),
      /Pasa a: el miércoles 3.*13:30/,
    );

    const deja = reservada();
    deja.escribir('mueve mi cita al miércoles a las 12:00');
    deja.pulsar('No, déjala como está', claves);
    assert.deepEqual(tipos(deja), ['reservada'], `${claves}`);

    const cancela = reservada();
    cancela.escribir('cancela mi cita');
    assert.match(cancela.pulsar('Sí, cancélala', claves), /^Cita cancelada\./, `${claves}`);

    const conserva = reservada();
    conserva.escribir('cancela mi cita');
    assert.match(conserva.pulsar('No, déjala como está', claves), /sigue como estaba/, `${claves}`);
    assert.deepEqual(tipos(conserva), ['reservada']);
  }
});

test('al enseñar la cita se puede elegir qué hacer con ella', () => {
  const charla = charlar();
  charla.escribir(TODO);
  const codigo = charla.pulsar('Sí, resérvala').match(/Código: (\S+)/)?.[1];
  charla.escribir(`${codigo}`);
  assert.match(charla.pulsar('Quiero cancelarla'), /¿La cancelo\?/);
  charla.escribir('no');
  charla.escribir(`mi código es ${codigo}`);
  assert.match(charla.pulsar('Quiero moverla'), /¿(?:Qué día|A qué hora)/);
});

test('con dos citas, el botón dice cuál', () => {
  const charla = charlar();
  charla.escribir(TODO);
  charla.pulsar('Sí, resérvala');
  charla.escribir('Quiero otra cita para una puesta a punto el jueves a las 10:00');
  charla.pulsar('Sí, resérvala');
  charla.escribir('quiero cancelar una cita');
  const [una] = charla.botones();
  assert.ok(una?.letrero.includes('martes 2 de febrero'), una?.letrero);
  assert.match(charla.pulsar(una?.letrero ?? ''), /Arreglo de pinchazo.*¿La cancelo\?/s);
});

test('se deja un aviso con botones, y con el teléfono de la cita si lo hay', () => {
  const sin = charlar();
  sin.escribir('¿tenéis parking?');
  assert.match(sin.pulsar('Avisa al dueño'), /teléfono o correo/);
  assert.match(sin.escribir('600 000 001'), /^Aviso guardado\./);

  const con = charlar();
  con.escribir(TODO);
  con.pulsar('Sí, resérvala');
  con.escribir('¿tenéis parking?');
  con.escribir('Avisa al dueño');
  assert.match(con.pulsar('Sí'), /^Aviso guardado\./);

  const otro = charlar();
  otro.escribir(TODO);
  otro.pulsar('Sí, resérvala');
  otro.escribir('¿tenéis parking?');
  otro.escribir('Avisa al dueño');
  assert.match(otro.pulsar('No, en otro'), /¿Dónde, entonces\?/);
  assert.deepEqual(otro.agenda.avisos(), []);
});

test('quien ha pulsado «Mover mi cita» sin tener ninguna puede salir de ahí', () => {
  for (const seguir of [[], ['No tengo el código']]) {
    const charla = charlar();
    charla.escribir('Quiero mover mi cita');
    for (const boton of seguir) charla.pulsar(boton);
    assert.match(charla.pulsar('Quiero una cita nueva'), /¿Qué servicio/);
  }
  const charla = charlar();
  charla.escribir('Quiero cancelar mi cita');
  assert.match(charla.escribir('en realidad quiero una'), /¿Qué servicio/);
});

test('un nombre en minúsculas que nadie más reconoce se confirma con un botón', () => {
  const charla = charlar();
  charla.escribir('Un pinchazo el martes a las 10');
  charla.escribir('rosa pi', ['persona']);
  assert.match(charla.pulsar('A nombre de Rosa Pi'), /¿Qué teléfono me dejas, Rosa Pi/);
});

test('tras saludar y tras ver los servicios se puede pedir cita', () => {
  for (const mensaje of ['hola', '¿Qué servicios y precios hay?']) {
    const charla = charlar();
    charla.escribir(mensaje);
    assert.match(charla.pulsar('Quiero una cita'), /¿Qué servicio/);
  }
});

test('a un «no» al resumen le siguen botones con lo que se puede cambiar', () => {
  for (const [letrero, pide] of [
    ['La hora', /¿A qué hora/],
    ['El día', /¿Qué día/],
    ['El servicio', /[Qq]ué servicio/],
    ['El nombre', /¿A qué nombre/],
    ['El teléfono', /¿Qué teléfono/],
  ] as const) {
    const charla = charlar();
    charla.escribir(TODO);
    charla.escribir('no');
    assert.match(charla.pulsar(letrero), pide, letrero);
  }
});

test('con una ficha de usted, los botones también lo entienden', () => {
  const ficha: Ficha = { ...taller, tono: { ...taller.tono, tratamiento: 'usted' } };
  const charla = charlar(ficha);
  charla.escribir(TODO);
  assert.match(charla.pulsar('Sí, resérvela'), /^Cita reservada\./);
  charla.escribir('mueve mi cita al miércoles a las 12:00');
  assert.match(charla.pulsar('Sí, muévala'), /^Cita movida\./);
  charla.escribir('cancela mi cita');
  assert.match(charla.pulsar('No, déjela como está'), /sigue como estaba/);
  charla.escribir('cancela mi cita');
  assert.match(charla.pulsar('Sí, cancélela'), /^Cita cancelada\./);
});

test('una respuesta que no pregunta nada con respuesta corta no lleva botones', () => {
  const charla = charlar();
  charla.escribir('¿Cuál es el horario?');
  assert.deepEqual(charla.grupos(), []);
  charla.escribir(TODO);
  charla.pulsar('Sí, resérvala');
  assert.deepEqual(charla.grupos(), []);
});
