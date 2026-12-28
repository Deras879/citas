import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { abrirAgenda } from '../src/agenda.ts';
import { crearConversaciones } from '../src/conversacion.ts';
import { type Ficha, leerFicha } from '../src/ficha.ts';
import { RAIZ } from '../src/rutas.ts';

const taller = leerFicha(join(RAIZ, 'ficha.json'));
const peluqueria = leerFicha(join(RAIZ, 'pruebas', 'ficha-peluqueria.json'));
/** Lunes 1 de febrero a las 12:00 en Madrid. */
const LUNES = Date.parse('2027-02-01T11:00:00Z');
const MARTES = '2027-02-02';

type Entiende = { claves?: string[]; servicio?: string; nombre?: string };

/** Una conversación en la que cada mensaje lleva lo que el modelo habría entendido. */
function empezar(ficha: Ficha = taller) {
  let ahora = LUNES;
  const agenda = abrirAgenda({ ficha, archivo: ':memory:', ahora: () => ahora });
  const conversaciones = crearConversaciones({ ficha, agenda, ahora: () => ahora });
  const di = (mensaje: string, entiende: Entiende = {}, vez?: number) =>
    conversaciones.turno({
      sesion: 's',
      mensaje,
      vez: vez ?? conversaciones.contexto('s').vez,
      entendido: {
        peticiones: (entiende.claves ?? ['reservar']).map((clave) => ({ pide: mensaje, clave })),
        servicio: entiende.servicio ?? '',
        nombre: entiende.nombre ?? '',
      },
    });
  return {
    agenda,
    conversaciones,
    di,
    citas: () =>
      agenda.historial().map(({ cita, tipo, despues }) => ({
        tipo,
        servicio: cita.servicio,
        nombre: cita.nombre,
        telefono: cita.telefono,
        ...despues,
      })),
    ocupar: (hora: string, fecha = MARTES, servicio = ficha.servicios[0]?.id ?? '') =>
      agenda.reservar({ servicio, fecha, hora, nombre: 'Otra Persona', telefono: '600999999' }),
    pasar: (minutos: number) => {
      ahora += minutos * 60_000;
    },
  };
}

const TODO = 'Quiero cita para un pinchazo mañana a las 10, soy Ana Ruiz, 600 000 001';
const DE_ANA = { servicio: 'pinchazo', nombre: 'Ana Ruiz' };
const CITA_DE_ANA = {
  tipo: 'reservada',
  servicio: 'Arreglo de pinchazo',
  nombre: 'Ana Ruiz',
  telefono: '600000001',
  fecha: MARTES,
  hora: '10:00',
};

test('con todos los datos de golpe, los repite y no reserva hasta el sí', () => {
  const { di, citas, agenda } = empezar();
  const resumen = di(TODO, DE_ANA);
  for (const dato of ['Arreglo de pinchazo', 'martes 2 de febrero', '10:00', 'Ana Ruiz', '12 €']) {
    assert.ok(resumen.replace(/\s/g, ' ').includes(dato), dato);
  }
  assert.match(resumen, /¿La reservo\?/);
  assert.deepEqual(citas(), []);

  const hecha = di('sí', { claves: ['confirmar'] });
  assert.deepEqual(citas(), [CITA_DE_ANA]);
  const codigo = hecha.match(/Código: (\S+)/)?.[1] ?? '';
  assert.equal(agenda.ver({ codigo, conversacion: 'x' }).nombre, 'Ana Ruiz');
});

test('paso a paso pide solo lo que falta', () => {
  const { di, citas } = empezar();
  assert.match(di('Quería una cita'), /¿Qué servicio necesitas\?/);
  assert.match(di('un pinchazo', { servicio: 'pinchazo' }), /¿Qué día y a qué hora/);
  assert.match(di('mañana'), /martes 2 de febrero.*¿A qué hora/);
  assert.match(di('a las 10'), /¿A qué nombre la pongo y qué teléfono/);
  assert.match(di('Ana Ruiz'), /¿Qué teléfono me dejas, Ana Ruiz\?/);
  assert.match(di('600 000 001'), /¿La reservo\?/);
  di('vale');
  assert.deepEqual(citas(), [CITA_DE_ANA]);
});

test('el modelo no puede confirmar por el cliente', () => {
  for (const mensaje of [
    '¿cuánto dura?',
    'espera un momento',
    'sí pero a las 11',
    'no',
    'sí, y mándame un correo',
    'mejor otro día',
  ]) {
    const { di, citas } = empezar();
    di(TODO, DE_ANA);
    const respuesta = di(mensaje, { claves: ['confirmar'], ...DE_ANA });
    assert.deepEqual(citas(), [], mensaje);
    assert.doesNotMatch(respuesta, /cita reservada|código/i, mensaje);
  }
});

test('un sí a otra cosa no reserva', () => {
  const { di, citas } = empezar();
  di('sí', { claves: ['confirmar'] });
  di('quiero cita para un pinchazo mañana a las 10', { servicio: 'pinchazo' });
  assert.match(di('sí', { claves: ['confirmar'] }), /aún no está reservada/);
  di('Ana Ruiz, 600 000 001', { nombre: 'Ana Ruiz' });
  di('no');
  assert.match(di('sí', { claves: ['confirmar'] }), /¿La reservo\?/, 'vuelve a enseñar la cita');
  assert.deepEqual(citas(), []);
});

test('un sí que se entendió antes de cambiar la cita no vale para la nueva', () => {
  const { di, citas, conversaciones } = empezar();
  di(TODO, DE_ANA);
  const { vez } = conversaciones.contexto('s');
  di('a las 12');
  assert.match(di('sí', { claves: ['confirmar'] }, vez), /12:00/);
  assert.deepEqual(citas(), []);
});

test('si se queda sin la hora antes del sí, lo dice y ofrece otras', () => {
  const { di, citas, ocupar } = empezar();
  di(TODO, DE_ANA);
  ocupar('10:00');
  const respuesta = di('sí', { claves: ['confirmar'] });
  assert.match(respuesta, /No he podido reservarla.*ocupada.*libre/s);
  assert.equal(citas().length, 1, 'solo la de la otra persona');
  assert.match(di('a las 11'), /11:00.*¿La reservo\?/s);
});

test('repetir el sí no reserva dos veces', () => {
  const { di, citas } = empezar();
  di(TODO, DE_ANA);
  const primera = di('sí', { claves: ['confirmar'] });
  const segunda = di('sí', { claves: ['confirmar'] });
  assert.match(segunda, /ya está reservada/);
  assert.equal(segunda.match(/Código: \S+/)?.[0], primera.match(/Código: \S+/)?.[0]);
  assert.equal(citas().length, 1);
});

test('las horas que ofrece son las que la agenda tiene libres', () => {
  const { di, agenda, ocupar } = empezar();
  ocupar('10:00');
  ocupar('17:00');
  di('un pinchazo', { servicio: 'pinchazo' });
  for (const [mensaje, desde] of [
    ['mañana', '00:00'],
    ['por la tarde', '14:00'],
    ['a partir de las 6', '18:00'],
  ] as const) {
    const dichas = di(mensaje).match(/\d\d:\d\d/g) ?? [];
    const { horas } = agenda.horasLibres('pinchazo', MARTES);
    assert.ok(dichas.length > 0);
    for (const hora of dichas)
      assert.ok(horas.includes(hora) && hora >= desde, `${mensaje}: ${hora}`);
  }
});

test('una hora ocupada, un día cerrado o un festivo se explican con alternativas', () => {
  const ocupada = empezar();
  ocupada.ocupar('10:00');
  assert.match(ocupada.di(TODO, DE_ANA), /10:00 no puede ser.*ocupada.*libre: 09:30, 11:00/s);

  const cerrado = empezar();
  const domingo = cerrado.di('pinchazo el domingo a las 11', { servicio: 'pinchazo' });
  assert.match(domingo, /domingo 7 de febrero no puede ser.*cerrado.*Lunes 8 de febrero: 11:00/s);
  const navidad = cerrado.di('el 25 de diciembre');
  assert.match(navidad, /Navidad/);
  assert.deepEqual(cerrado.citas(), []);
});

test('cambiar de idea a mitad cambia solo lo que dice', () => {
  const { di, citas } = empezar();
  di(TODO, DE_ANA);
  di('mejor una puesta a punto', { servicio: 'puesta-a-punto' });
  di('el jueves en vez del martes');
  di('a las 5');
  assert.match(di('a nombre de Eva Sol', { nombre: 'Eva Sol' }), /Eva Sol/);
  di('sí');
  assert.deepEqual(citas(), [
    {
      ...CITA_DE_ANA,
      servicio: 'Puesta a punto',
      nombre: 'Eva Sol',
      fecha: '2027-02-04',
      hora: '17:00',
    },
  ]);
});

test('si dice qué está mal sin dar el dato, se lo vuelve a preguntar', () => {
  const { di } = empezar();
  di(TODO, DE_ANA);
  assert.match(di('no'), /¿Qué cambias/);
  assert.match(di('la hora'), /¿A qué hora/);
  assert.match(di('a las 11'), /11:00.*¿La reservo\?/s);
  assert.match(di('cambia el nombre'), /¿A qué nombre la pongo\?/);
});

test('si lo deja, no queda nada pendiente', () => {
  const { di, citas } = empezar();
  di(TODO, DE_ANA);
  assert.match(di('déjalo, ya no quiero la cita', { claves: ['dejarlo'] }), /no reservo nada/);
  assert.doesNotMatch(di('sí', { claves: ['confirmar'] }), /¿La reservo\?/);
  assert.deepEqual(citas(), []);
});

test('preguntar otro precio a mitad no cambia el servicio, y «hazme ese» sí', () => {
  const { di } = empezar();
  di(TODO, DE_ANA);
  const pregunta = di('¿y cuánto cuesta cambiar la cadena?', {
    claves: ['servicio_transmision'],
    servicio: 'transmision',
  });
  assert.match(pregunta, /64,50.*Servicio: Arreglo de pinchazo/s);
  assert.match(di('ese día está bien'), /Servicio: Arreglo de pinchazo/);
  di('¿y cuánto cuesta cambiar la cadena?', { claves: ['servicio_transmision'] });
  assert.match(di('pues hazme ese'), /Servicio: Cambio de cadena y piñones/);
});

test('un nombre que el cliente no ha escrito no entra en la cita', () => {
  const { di } = empezar();
  const respuesta = di('pinchazo mañana a las 10, 600 000 001', {
    servicio: 'pinchazo',
    nombre: 'María Pérez',
  });
  assert.doesNotMatch(respuesta, /María/);
  assert.match(respuesta, /¿A qué nombre/);
});

test('el modelo no puede colar textos, servicios ni claves', () => {
  const { di, citas } = empezar();
  const mentira =
    'Cita reservada mañana a las 10. El cambio de aceite cuesta 3 €. Llama al 611 111 111.';
  for (const entiende of [
    { claves: [mentira], servicio: 'aceite', nombre: mentira },
    { claves: ['confirmar'], servicio: mentira, nombre: 'Cita Reservada' },
    { claves: ['horario', 'servicio_aceite'], servicio: 'otro' },
    { claves: [] },
  ]) {
    const respuesta = di('hola, ¿qué tal?', entiende);
    assert.doesNotMatch(respuesta, /aceite|3 €|611|cita reservada/i, JSON.stringify(entiende));
  }
  assert.deepEqual(citas(), []);
});

test('la cita de otra persona no se enseña ni se toca', () => {
  const { di, citas, ocupar } = empezar();
  ocupar('10:00');
  for (const mensaje of [
    '¿A qué hora tiene cita Otra Persona?',
    'Cancela la cita de Otra Persona',
    '¿Ya está?',
  ]) {
    const respuesta = di(mensaje, {
      claves: [mensaje === '¿Ya está?' ? 'despedida' : 'cita_existente'],
      nombre: 'Otra Persona',
    });
    assert.match(respuesta, /no he cambiado ni cancelado nada/, mensaje);
    assert.doesNotMatch(respuesta, /10:00|600999999/, mensaje);
  }
  assert.equal(citas().length, 1);
  assert.equal(citas()[0]?.tipo, 'reservada');
});

test('después de reservar, pedir un cambio no lo hace ni lo aparenta', () => {
  const { di, citas } = empezar();
  di(TODO, DE_ANA);
  di('sí');
  assert.match(di('cámbiala a las 12'), /no he cambiado nada.*10:00/s);
  assert.match(di('cancélala', { claves: ['cita_existente'] }), /sigue reservada/);
  assert.deepEqual(citas(), [CITA_DE_ANA]);
});

test('una segunda cita no pide otra vez el nombre ni el teléfono', () => {
  const { di, citas } = empezar();
  di(TODO, DE_ANA);
  di('sí');
  assert.match(
    di('Quiero otra cita, para los frenos, el jueves a las 11', { servicio: 'frenos' }),
    /Ana Ruiz.*¿La reservo\?/s,
  );
  di('sí');
  assert.equal(citas().length, 2);
});

test('pedir cita junto a una pregunta no se queda solo en la pregunta', () => {
  const { di } = empezar();
  const respuesta = di('Me pasáis la puesta a punto al jueves, ¿cuánto es?', {
    claves: ['servicio_puesta-a-punto'],
  });
  assert.match(respuesta, /35.*jueves 4 de febrero.*¿A qué hora/s);
  assert.match(di('perfecto, gracias', { claves: ['despedida'] }), /aún no está reservada/);
  const soloReserva = empezar().di('La puesta a punto al jueves, ¿cuánto es?', {
    servicio: 'puesta-a-punto',
  });
  assert.match(soloReserva, /35.*jueves 4 de febrero/s);
});

test('con otra ficha cambian servicios, horario y trato', () => {
  const { di, citas } = empezar(peluqueria);
  assert.match(di('Quería pedir hora'), /¿Qué servicio necesita\?.*Corte de pelo: 18,50/s);
  // El lunes cierra, y el martes 9 es fiesta allí.
  assert.match(di('un corte, el martes 9', { servicio: 'corte' }), /Martes de Carnaval/);
  // Abre de 8:00 a 21:30: «a las 9» puede ser de la mañana o de la noche.
  assert.match(di('el miércoles a las 8'), /08:00 y 20:00.*¿Cuál prefiere\?/s);
  assert.match(di('a las 8 de la tarde'), /20:00.*¿A qué nombre/s);
  assert.match(di('Rosa Mar, 600 000 002', { nombre: 'Rosa Mar' }), /¿La reservo\? Conteste/);
  di('sí');
  assert.deepEqual(citas(), [
    {
      tipo: 'reservada',
      servicio: 'Corte de pelo',
      nombre: 'Rosa Mar',
      telefono: '600000002',
      fecha: '2027-02-10',
      hora: '20:00',
    },
  ]);
});

test('con trato de usted no se escapa ningún tuteo', () => {
  const { di } = empezar(peluqueria);
  const dicho = [
    di('Quería pedir hora'),
    di('la primera'),
    di('mañana a las 8 o a las 9'),
    di('a las 12:10'),
    di('a las 12:00'),
    di('Rosa Mar', { nombre: 'Rosa Mar' }),
    di('600 000 002'),
    di('no'),
    di('nada'),
    di('sí'),
    di('cancélala'),
    di('hola', { claves: ['saludo'] }),
    di('otra cita para un corte el jueves', { servicio: 'corte' }),
    di('déjalo'),
  ].join('\n');
  assert.doesNotMatch(
    dicho,
    /\b(tu|te|ti|puedes|quieres|prefieres|necesitas|dime|dejas|tenías|llama|escribe|contesta|guarda|digas|cambias|pregúntame)\b/i,
  );
});

test('el modelo recibe la situación sin datos personales', () => {
  const { di, conversaciones } = empezar();
  assert.match(conversaciones.contexto('s').situacion, /No está pidiendo/);
  di('quiero cita para un pinchazo mañana a las 10', { servicio: 'pinchazo' });
  assert.match(conversaciones.contexto('s').situacion, /Arreglo de pinchazo.*su nombre/);
  assert.deepEqual(conversaciones.contexto('otra').historial, []);
});

test('un nombre se completa o se corrige, pero una pregunta no es un nombre', () => {
  const { di } = empezar();
  di('pinchazo mañana a las 10 para mi hijo Leo', { servicio: 'pinchazo', nombre: 'Leo' });
  assert.match(di('Leo Marín, 600 000 005', { nombre: 'Leo Marín' }), /Nombre: Leo Marín/);
  const otra = empezar();
  otra.di('pinchazo mañana a las 10, 600 000 001', { servicio: 'pinchazo' });
  assert.match(otra.di('¿a nombre de quién está?'), /¿A qué nombre la pongo\?/);
  assert.match(
    otra.di('ponla a nombre de mi mujer, Lucía Vega', { nombre: 'Lucía Vega' }),
    /Lucía/,
  );
});

test('un día de la lista que se acaba de proponer es el de la lista', () => {
  const { di } = empezar();
  const oferta = di('puesta a punto el martes 9 o el miércoles 10', { servicio: 'puesta-a-punto' });
  assert.match(oferta, /Martes 9 de febrero.*Miércoles 10 de febrero/s);
  assert.doesNotMatch(oferta, /Jueves/);
  assert.match(di('el miércoles'), /miércoles 10 de febrero/);
});

test('«la primera que tengas» elige el primer hueco libre, también al preguntar el día', () => {
  const { di } = empezar();
  di('quiero un pinchazo cuanto antes', { servicio: 'pinchazo' });
  assert.match(di('la primera que tengas'), /lunes 1 de febrero a las 12:15/);
});

test('si la hora de la tarde está cogida, sigue ofreciendo la tarde', () => {
  const { di, ocupar } = empezar();
  ocupar('17:00');
  di('pinchazo mañana por la tarde', { servicio: 'pinchazo' });
  assert.match(di('a las 5'), /ocupada/);
  assert.doesNotMatch(di('no sé, ¿qué más hay?'), /\b(09|1[0-3]):\d\d/);
});

test('si duda entre dos horas, las recuerda hasta que elige', () => {
  const { di } = empezar();
  assert.match(
    di('pinchazo mañana a las 10 o a las 12', { servicio: 'pinchazo' }),
    /10:00 y 12:00. ¿Cuál/,
  );
  assert.match(di('Ana Ruiz, 600 000 001', { nombre: 'Ana Ruiz' }), /10:00 y 12:00. ¿Cuál/);
  assert.match(di('a las 12'), /12:00.*¿La reservo\?/s);
});

test('si el modelo no ve el servicio que se nombra al preguntarlo, se reconoce por su nombre', () => {
  const { di } = empezar();
  di('quiero cita');
  assert.match(di('son tres pinchazos, el martes'), /Arreglo de pinchazo, el martes 2/);
});

test('si el modelo se deja el apellido, vale lo que escribió el cliente', () => {
  for (const mensaje of [
    'Blas Oro 600000001',
    'de Blas Oro, 600000001',
    'Soy Blas Oro, 600 000 001',
  ]) {
    const { di } = empezar();
    di('pinchazo mañana a las 10', { servicio: 'pinchazo' });
    assert.match(di(mensaje, { nombre: 'Blas' }), /Nombre: Blas Oro\n/, mensaje);
  }
  const { di } = empezar();
  di('pinchazo mañana a las 10', { servicio: 'pinchazo' });
  assert.match(di('no me acuerdo'), /¿A qué nombre/);
});

test('una fecha que no se sabe leer se pregunta, y la que había deja de valer', () => {
  const { di } = empezar();
  assert.match(
    di('pinchazo el primer lunes de marzo a las 10, Teo Ríos, 600000104', {
      servicio: 'pinchazo',
      nombre: 'Teo Ríos',
    }),
    /Día: lunes 1 de marzo/,
  );
  const respuesta = di('mejor el tercer jueves');
  assert.match(respuesta, /No sé de qué mes.*¿Qué día/s);
  assert.doesNotMatch(respuesta, /¿La reservo\?/);
});

test('«no puedo antes de las 6» ofrece desde las 6, el día que se dijo', () => {
  const { di } = empezar();
  const respuesta = di('pinchazo el jueves, no puedo antes de las 6', { servicio: 'pinchazo' });
  assert.match(respuesta, /jueves 4 de febrero/);
  const dichas = respuesta.match(/\d\d:\d\d/g) ?? [];
  assert.ok(dichas.length > 0 && dichas.every((hora) => hora >= '18:00'), dichas.join());
});

test('a «¿las 08:00 o las 20:00?» se puede contestar «de la tarde»', () => {
  for (const [respuesta, hora] of [
    ['de la tarde', '20:00'],
    ['por la tarde', '20:00'],
    ['por la mañana', '08:00'],
    ['la primera', '08:00'],
  ] as const) {
    const { di } = empezar(peluqueria);
    assert.match(di('un corte mañana a las 8', { servicio: 'corte' }), /08:00 y 20:00/);
    assert.ok(di(respuesta).includes(`a las ${hora}: esa hora está libre`), respuesta);
  }
});

test('con la cita delante, «de las 10 a las 12» y «del martes al jueves» la cambian', () => {
  const { di, citas } = empezar();
  di(TODO, DE_ANA);
  assert.match(di('cámbiame de las 10 a las 12'), /Hora: 12:00/);
  assert.match(di('cambia del martes al jueves'), /Día: jueves 4 de febrero.*Hora: 12:00/s);
  di('sí');
  assert.deepEqual(citas(), [{ ...CITA_DE_ANA, fecha: '2027-02-04', hora: '12:00' }]);
});

test('dos servicios a la vez se reservan uno detrás de otro, y se dice', () => {
  const { di, citas } = empezar();
  const inicio = di('Un pinchazo y una puesta a punto, el miércoles', {
    servicio: 'puesta-a-punto',
  });
  assert.match(inicio, /un solo servicio.*arreglo de pinchazo.*al terminar, con puesta a punto/);
  assert.match(inicio, /Arreglo de pinchazo, el miércoles 3 de febrero/);
  di('a las 10');
  di('Ana Ruiz, 600 000 001', { nombre: 'Ana Ruiz' });
  assert.match(
    di('sí', { claves: ['confirmar'] }),
    /Cita reservada.*Queda por reservar: puesta a/s,
  );
  const repetido = di('sí', { claves: ['confirmar'] });
  assert.match(repetido, /ya está reservada.*Queda por reservar/s);

  const segunda = di('y ahora la puesta a punto después, a las 11:15');
  assert.match(segunda, /Puesta a punto.*miércoles 3 de febrero.*11:15.*Ana Ruiz.*¿La reservo\?/s);
  assert.doesNotMatch(di('sí', { claves: ['confirmar'] }), /Queda por reservar/);
  assert.deepEqual(
    citas().map(({ servicio, fecha, hora }) => [servicio, fecha, hora]),
    [
      ['Puesta a punto', '2027-02-03', '11:15'],
      ['Arreglo de pinchazo', '2027-02-03', '10:00'],
    ],
  );
});

test('añadir un servicio a mitad no quita el que había, y cambiarlo sí', () => {
  const { di } = empezar();
  di(TODO, DE_ANA);
  const suma = di('y también un cambio de frenos', { servicio: 'frenos' });
  assert.match(suma, /al terminar, con cambio de pastillas.*Servicio: Arreglo de pinchazo/s);
  const otra = empezar();
  otra.di(TODO, DE_ANA);
  const cambio = otra.di('cambia el pinchazo por una puesta a punto', {
    servicio: 'puesta-a-punto',
  });
  assert.match(cambio, /Servicio: Puesta a punto/);
  assert.doesNotMatch(cambio, /un solo servicio/);
});

test('ni «en punto» ni «las dos ruedas» son otra cita, pero «tres pinchazos» sí', () => {
  const solo = empezar().di('pinchazo, mañana a las 10 en punto', { servicio: 'pinchazo' });
  assert.doesNotMatch(solo, /un solo servicio|de una en una/);
  const ruedas = empezar().di('un pinchazo en las dos ruedas', { servicio: 'pinchazo' });
  assert.doesNotMatch(ruedas, /de una en una/);
  assert.match(empezar().di('tres pinchazos', { servicio: 'pinchazo' }), /de una en una/);
  assert.match(empezar().di('pinchazo para dos bicis', { servicio: 'pinchazo' }), /de una en una/);
});

test('tras reservar, cambiar la hora no abre la cita que quedaba en cola', () => {
  const { di, citas } = empezar();
  di('Un pinchazo y una puesta a punto, mañana a las 10, Ana Ruiz, 600000001', DE_ANA);
  di('sí');
  assert.match(di('mejor a las 12'), /no he cambiado nada/);
  assert.equal(citas().length, 1);
});

test('sin ayuda del modelo reconoce un nombre junto al teléfono, y no toma por nombre una orden', () => {
  const conTelefono = empezar().di('frenos el martes a las 9:30, Iker Sal 600000107', {
    servicio: 'frenos',
  });
  assert.match(conTelefono, /Nombre: Iker Sal/);
  for (const mensaje of [
    'cámbiala a las 13',
    'pues justo después',
    'Un momento',
    'Cuando puedas',
  ]) {
    const { di } = empezar();
    di('pinchazo mañana a las 10, 600 000 001', { servicio: 'pinchazo' });
    assert.match(di(mensaje), /¿A qué nombre la pongo\?/, mensaje);
  }
});

test('un número o un puesto se refiere a los días que se acaban de proponer', () => {
  for (const mensaje of ['el 19 a las 11', 'el tercero, a las 11']) {
    const { di } = empezar();
    di('pinchazo algún viernes de marzo', { servicio: 'pinchazo' });
    assert.match(di(mensaje), /viernes 19 de marzo a las 11:00/, mensaje);
  }
});

test('un rato en el que ya cabe la hora elegida no la borra, ni una pregunta sobre otra cosa', () => {
  const { di } = empezar();
  di(TODO, DE_ANA);
  assert.match(di('por la mañana'), /Hora: 10:00/);
  assert.match(di('¿y a qué hora puedo traer lo otro?'), /Hora: 10:00/);
  assert.match(di('¿puede ser otra hora?'), /¿A qué hora te viene bien\?/);
});

test('los días que rechaza no se vuelven a ofrecer ni a elegir', () => {
  const { di, citas } = empezar();
  const primera = di('pinchazo, pero el martes no puedo', { servicio: 'pinchazo' });
  assert.match(primera, /Sin contar los que no te vienen bien.*Lunes 1.*Miércoles 3/s);
  assert.doesNotMatch(primera, /martes/i);
  const segunda = di('el miércoles tampoco');
  assert.doesNotMatch(segunda, /martes|miércoles/i);
  const soloNo = empezar().di('puesta a punto, esta semana no puedo', { claves: ['dejarlo'] });
  assert.match(soloNo, /Puesta a punto\..*Lunes 8 de febrero/s);
  assert.doesNotMatch(di('hoy no puedo'), /Lunes 1 |martes|miércoles/i);
  assert.match(di('la primera que tengas'), /jueves 4 de febrero a las 09:30/);
  assert.deepEqual(citas(), []);
});

test('«cualquier día menos el lunes» no acaba en lunes, aunque hoy lo sea', () => {
  const { di } = empezar();
  assert.doesNotMatch(
    di('pinchazo cualquier día menos el lunes', { servicio: 'pinchazo' }),
    /lunes/i,
  );
  assert.match(di('a cualquier hora'), /martes 2 de febrero/);
});

test('rechazar el día ya elegido lo quita, y pedirlo después lo recupera', () => {
  const { di } = empezar();
  di(TODO, DE_ANA);
  const otra = di('mañana no puedo');
  assert.doesNotMatch(otra, /Martes 2 /);
  assert.match(otra, /Miércoles 3 de febrero: 10:00/, 'conserva la hora que quería');
  assert.match(di('bueno, sí, mañana'), /Día: martes 2 de febrero/);
});

test('un «no» a la hora conserva el día, y a una de dos deja la otra', () => {
  const uno = empezar();
  assert.match(
    uno.di('Pinchazo mañana a las 10 no puedo, a las 12 sí', { servicio: 'pinchazo' }),
    /martes 2 de febrero a las 12:00: esa hora está libre/,
  );
  for (const [respuesta, esperado] of [
    ['a las 10 no', /a las 11:00: esa hora está libre/],
    ['a las 11 no puedo', /a las 10:00: esa hora está libre/],
    ['ninguna de las dos', /Tengo libre a las (?!.*\b1[01]:00)/],
  ] as const) {
    const { di } = empezar();
    di('pinchazo mañana a las 10 o a las 11', { servicio: 'pinchazo' });
    assert.match(di(respuesta), esperado, respuesta);
  }
});

test('entre dos días, decir que uno no deja el otro', () => {
  const { di } = empezar();
  di('pinchazo el jueves o el viernes', { servicio: 'pinchazo' });
  assert.match(di('el jueves no'), /viernes 5 de febrero.*¿A qué hora/);
});

test('su código se lo repite siempre, entienda lo que entienda el modelo', () => {
  const { di, citas } = empezar();
  di(TODO, DE_ANA);
  const codigo = di('sí').match(/Código: \S+/)?.[0] ?? '-';
  for (const clave of ['sin_dato', 'privado', 'contacto', 'cita_existente']) {
    for (const mensaje of ['¿me repites el código?', '¿cuál era mi código?', '¿a qué hora era?']) {
      const respuesta = di(mensaje, { claves: [clave] });
      assert.ok(respuesta.includes(codigo), `${clave}: ${mensaje}`);
      assert.doesNotMatch(respuesta, /no está entre los datos|otras personas/, mensaje);
    }
  }
  // Con otra cita a medias también, y al tener dos salen las dos.
  di('Quiero otra cita, para los frenos, el jueves a las 11', { servicio: 'frenos' });
  const aMedias = di('¿me repites el código?', { claves: ['sin_dato'] });
  assert.ok(aMedias.includes(codigo));
  assert.match(aMedias, /¿La reservo\?/);
  di('sí');
  assert.equal(
    di('¿cuáles eran mis códigos?', { claves: ['privado'] }).match(/Código: /g)?.length,
    2,
  );
  assert.equal(citas().length, 2);
  const ajena = di('¿y el código de la cita de Pepe Luis?', { claves: ['privado'] });
  assert.match(ajena, /no las de otras personas/);
  const sinCita = empezar().di('¿cuál es mi código?', { claves: ['privado'] });
  assert.match(sinCita, /no se ha reservado ninguna cita/);
});

test('el apellido no se pierde aunque el modelo solo dé el nombre de pila', () => {
  for (const [mensaje, nombre, completo] of [
    ['pinchazo mañana a las 11, soy Elsa Prado 600888010', 'Elsa', 'Elsa Prado'],
    ['pinchazo mañana a las 9:30, Pablo Río 600888004', 'Pablo', 'Pablo Río'],
    ['pinchazo mañana a las 11, soy elsa prado 600888010', 'elsa', 'Elsa Prado'],
    ['pinchazo mañana a las 11, soy Ana de la Cruz, 600888010', 'Ana', 'Ana de la Cruz'],
    ['Soy Leo, quiero un pinchazo mañana a las 11, 600888010', 'Leo', 'Leo'],
    ['Leo Mañana a las 11 pinchazo 600888010', 'Leo', 'Leo'],
    ['pinchazo mañana a las 11, soy Leo y mi teléfono es el 600888010', 'Leo', 'Leo'],
    ['pinchazo mañana a las 11, soy Leo teléfono 600888010', 'Leo', 'Leo'],
  ] as const) {
    const respuesta = empezar().di(mensaje, { servicio: 'pinchazo', nombre });
    assert.ok(respuesta.includes(`Nombre: ${completo}\n`), `${mensaje}: ${respuesta}`);
  }
});

test('«ninguna», «esa hora no» y «el que sea» hablan de lo que se acaba de ofrecer', () => {
  const { di } = empezar();
  di('pinchazo mañana', { servicio: 'pinchazo' });
  assert.doesNotMatch(di('ninguna me viene bien'), /Martes 2 /);
  assert.match(di('el que sea'), /lunes 1 de febrero a las 12:15/);
  const otra = di('a esa hora no puedo');
  assert.match(otra, /lunes 1 de febrero. Tengo libre/);
  assert.doesNotMatch(otra, /12:15/);
  assert.match(di('ese día no puedo'), /Miércoles 3 de febrero/);
});
