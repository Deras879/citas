import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { type Agenda, abrirAgenda } from '../src/agenda.ts';
import { ErrorDeUso, type Ficha, leerFicha, validarFicha } from '../src/ficha.ts';
import { Rechazo } from '../src/rechazo.ts';
import { RAIZ } from '../src/rutas.ts';

const ficha = leerFicha(join(RAIZ, 'ficha.json'));
/** Lunes a las 12:00 en Madrid. */
const LUNES = Date.parse('2027-02-01T11:00:00Z');
const MARTES = '2027-02-02';
const cliente = { nombre: 'Ana Ruiz', telefono: '600000001' };

let carpeta: string;
let veces = 0;
before(async () => {
  carpeta = await mkdtemp(join(tmpdir(), 'citas-agenda-'));
});
after(() => rm(carpeta, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));

function nueva(opciones: { ficha?: Ficha; ahora?: () => number; archivo?: string } = {}): Agenda {
  return abrirAgenda({ ficha, archivo: ':memory:', ahora: () => LUNES, ...opciones });
}

const reservar = (agenda: Agenda, hora: string, fecha = MARTES, servicio = 'puesta-a-punto') =>
  agenda.reservar({ servicio, fecha, hora, ...cliente });

const llave = (codigo: string, conversacion = 'c') => ({ codigo, conversacion });

/** El motivo con el que se niega. */
function motivo(hacer: () => unknown): string {
  try {
    hacer();
  } catch (error) {
    if (!(error instanceof Rechazo)) throw error;
    assert.ok(error.message.length > 10, 'explica por qué');
    return error.motivo;
  }
  return 'aceptado';
}

test('las horas libres siguen el horario, la duración y las citas que ya hay', () => {
  const agenda = nueva();
  const { horas } = agenda.horasLibres('transmision', MARTES);
  assert.equal(horas[0], '09:30');
  assert.ok(horas.includes('12:30'), 'acaba justo al cerrar');
  assert.ok(!horas.includes('12:45'));
  assert.ok(!horas.includes('16:15'));
  assert.equal(horas.at(-1), '18:30');

  reservar(agenda, '11:00');
  const despues = agenda.horasLibres('puesta-a-punto', MARTES).horas;
  assert.ok(despues.includes('10:00'), 'acaba justo cuando empieza la otra');
  assert.ok(despues.includes('12:00'), 'empieza justo cuando acaba la otra');
  for (const hora of ['10:15', '11:00', '11:45']) assert.ok(!despues.includes(hora), hora);
});

test('ofrece justo las horas que después acepta', () => {
  const agenda = nueva();
  reservar(agenda, '11:15');
  const { horas } = agenda.horasLibres('frenos', MARTES);
  for (let minutos = 0; minutos < 24 * 60; minutos += 5) {
    const hora = `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
    const prueba = nueva();
    reservar(prueba, '11:15');
    const aceptada = motivo(() => reservar(prueba, hora, MARTES, 'frenos')) === 'aceptado';
    assert.equal(aceptada, horas.includes(hora), hora);
    prueba.cerrar();
  }
});

test('un día sin horas dice por qué', () => {
  const agenda = nueva();
  const por = (fecha: string) => agenda.horasLibres('pinchazo', fecha).motivo;
  assert.equal(por('2027-01-31'), 'hora_pasada');
  assert.equal(por('2027-02-07'), 'dia_cerrado');
  assert.match(agenda.horasLibres('pinchazo', '2027-12-25').mensaje ?? '', /Navidad/);
  assert.equal(por(MARTES), undefined);
  const larga = structuredClone(ficha);
  for (const servicio of larga.servicios) servicio.duracionMinutos = 600;
  assert.equal(nueva({ ficha: larga }).horasLibres('pinchazo', MARTES).motivo, 'sin_huecos');
});

test('cada hora imposible se rechaza con su motivo', () => {
  const agenda = nueva();
  reservar(agenda, '11:00');
  const casos: [string, string, string][] = [
    [MARTES, '11:00', 'hora_ocupada'],
    [MARTES, '11:30', 'hora_ocupada'],
    [MARTES, '10:30', 'no_cabe'],
    [MARTES, '13:30', 'no_cabe'],
    [MARTES, '15:00', 'fuera_de_horario'],
    [MARTES, '14:00', 'fuera_de_horario'],
    [MARTES, '08:00', 'fuera_de_horario'],
    [MARTES, '09:37', 'hora_no_ofrecida'],
    ['2027-02-07', '11:00', 'dia_cerrado'],
    ['2027-12-25', '11:00', 'dia_cerrado'],
    ['2027-02-01', '10:00', 'hora_pasada'],
    ['2027-02-01', '12:00', 'hora_pasada'],
    ['2026-02-03', '10:00', 'hora_pasada'],
    ['2027-02-01', '12:15', 'aceptado'],
  ];
  for (const [fecha, hora, esperado] of casos) {
    assert.equal(
      motivo(() => reservar(agenda, hora, fecha)),
      esperado,
      `${fecha} ${hora}`,
    );
  }
  assert.equal(
    motivo(() => reservar(agenda, '18:00', MARTES, 'aceite')),
    'servicio_desconocido',
  );
  assert.equal(agenda.historial().length, 2, 'lo rechazado no deja rastro');
});

test('una fecha disparatada se rechaza con su motivo en todas las operaciones', () => {
  const agenda = nueva();
  const { codigo } = reservar(agenda, '10:00');
  for (const [fecha, esperado] of [
    ['9999-12-31', 'demasiado_lejos'],
    ['2099-02-03', 'demasiado_lejos'],
    ['2028-02-02', 'demasiado_lejos'],
    ['0000-01-01', 'hora_pasada'],
    ['0001-01-01', 'hora_pasada'],
  ] as const) {
    assert.equal(agenda.horasLibres('pinchazo', fecha).motivo, esperado, fecha);
    assert.equal(
      motivo(() => reservar(agenda, '10:00', fecha)),
      esperado,
      fecha,
    );
    assert.equal(
      motivo(() => agenda.mover(llave(codigo), { fecha, hora: '10:00' })),
      esperado,
      fecha,
    );
  }
  assert.equal(agenda.ver(llave(codigo)).fecha, MARTES);
  assert.equal(
    motivo(() => reservar(agenda, '10:00', '2028-02-01')),
    'aceptado',
    'el último día sí',
  );
});

test('dos tramos pegados cuentan como uno', () => {
  const seguida = structuredClone(ficha);
  seguida.horario.martes = [
    { abre: '09:00', cierra: '14:00' },
    { abre: '14:00', cierra: '19:00' },
  ];
  assert.equal(reservar(nueva({ ficha: seguida }), '13:30').cita.termina, '14:30');
});

test('mover libera la hora anterior; si la nueva falla, la cita se queda como estaba', () => {
  const agenda = nueva();
  const { codigo } = reservar(agenda, '10:00');
  reservar(agenda, '12:00');
  const antes = agenda.ver(llave(codigo));
  for (const hora of ['12:00', '13:45', '23:00', '10:07']) {
    assert.notEqual(
      motivo(() => agenda.mover(llave(codigo), { fecha: MARTES, hora })),
      'aceptado',
    );
    assert.deepEqual(agenda.ver(llave(codigo)), antes);
  }
  assert.equal(
    motivo(() => reservar(agenda, '10:00')),
    'hora_ocupada',
  );

  const movida = agenda.mover(llave(codigo), { fecha: MARTES, hora: '10:30' });
  assert.equal(movida.hora, '10:30', 'no choca consigo misma');
  agenda.mover(llave(codigo), { fecha: '2027-02-03', hora: '17:00' });
  assert.equal(
    motivo(() => reservar(agenda, '10:00')),
    'aceptado',
  );
});

test('cancelar libera la hora y no se puede deshacer moviendo', () => {
  const agenda = nueva();
  const { codigo } = reservar(agenda, '10:00');
  assert.equal(agenda.cancelar(llave(codigo)).estado, 'cancelada');
  assert.equal(agenda.cancelar(llave(codigo)).estado, 'cancelada', 'repetir no molesta');
  assert.equal(
    motivo(() => agenda.mover(llave(codigo), { fecha: MARTES, hora: '17:00' })),
    'cita_cancelada',
  );
  assert.equal(
    motivo(() => reservar(agenda, '10:00')),
    'aceptado',
  );
  assert.equal(agenda.historial(1).length, 2);
});

test('una cita que ya empezó no se mueve ni se cancela', () => {
  let ahora = LUNES;
  const agenda = nueva({ ahora: () => ahora });
  const { codigo } = reservar(agenda, '10:00');
  ahora = Date.parse('2027-02-02T09:00:00Z');
  assert.equal(
    motivo(() => agenda.cancelar(llave(codigo))),
    'cita_pasada',
  );
  assert.equal(
    motivo(() => agenda.mover(llave(codigo), { fecha: MARTES, hora: '17:00' })),
    'cita_pasada',
  );
});

test('el historial guarda cada cambio, del más nuevo al más antiguo', () => {
  const agenda = nueva();
  const { codigo } = reservar(agenda, '10:00');
  agenda.mover(llave(codigo), { fecha: MARTES, hora: '17:00' });
  agenda.mover(llave(codigo), { fecha: MARTES, hora: '17:00' });
  agenda.cancelar(llave(codigo));
  reservar(agenda, '12:00');
  assert.equal(agenda.historial().length, 4);
  const cambios = agenda.historial(1);
  assert.deepEqual(
    cambios.map(({ tipo, antes, despues }) => [tipo, antes?.hora, despues?.hora]),
    [
      ['cancelada', '17:00', undefined],
      ['movida', '10:00', '17:00'],
      ['reservada', undefined, '10:00'],
    ],
  );
  assert.deepEqual(cambios[0]?.cuando, { fecha: '2027-02-01', hora: '12:00' });
  assert.equal(cambios[0]?.cita.nombre, cliente.nombre);
});

test('dos clientes con el mismo teléfono no se cambian el nombre', () => {
  const agenda = nueva();
  const { codigo } = reservar(agenda, '10:00');
  agenda.reservar({
    servicio: 'pinchazo',
    fecha: MARTES,
    hora: '17:00',
    nombre: 'Luis Gil',
    telefono: cliente.telefono,
  });
  assert.equal(agenda.ver(llave(codigo)).nombre, cliente.nombre);
});

test('los códigos no se repiten, se admiten escritos de otra forma y no se guardan', async () => {
  const archivo = join(carpeta, 'codigos.sqlite');
  const agenda = nueva({ archivo });
  const codigos = ['10:00', '11:00', '17:00'].map((hora) => reservar(agenda, hora).codigo);
  assert.equal(new Set(codigos).size, 3);
  const [codigo = ''] = codigos;
  assert.match(codigo, /^[2-9A-HJKMNP-TW-Z]{5}-[2-9A-HJKMNP-TW-Z]{5}$/);
  assert.equal(agenda.ver(llave(` ${codigo.toLowerCase().replace('-', ' ')} `)).hora, '10:00');
  agenda.cerrar();
  const guardado = await readFile(archivo, 'latin1');
  assert.ok(guardado.includes(cliente.nombre));
  for (const uno of codigos) assert.ok(!guardado.includes(uno));
});

test('probar códigos al azar se frena, y entonces el bueno tampoco entra', () => {
  let ahora = LUNES;
  const agenda = nueva({ ahora: () => ahora });
  const { codigo } = reservar(agenda, '10:00');
  const ver = (cual: string, conversacion: string) =>
    motivo(() => agenda.ver(llave(cual, conversacion)));

  for (let i = 0; i < 5; i++) assert.equal(ver('AAAAA-AAAAA', 'pesado'), 'codigo_incorrecto');
  assert.equal(ver('AAAAA-AAAAA', 'pesado'), 'demasiados_intentos');
  assert.equal(ver(codigo, 'pesado'), 'demasiados_intentos');
  assert.equal(ver(codigo, 'otra'), 'aceptado', 'a los demás no les afecta');
  ahora += 15 * 60_000;
  assert.equal(ver(codigo, 'pesado'), 'aceptado', 'al rato puede volver a probar');

  for (let i = 0; i < 30; i++) assert.equal(ver('AAAAA-AAAAA', `n${i}`), 'codigo_incorrecto');
  assert.equal(
    ver('AAAAA-AAAAA', 'nueva'),
    'demasiados_intentos',
    'cambiar de conversación no vale',
  );
  assert.equal(ver(codigo, 'nueva'), 'demasiados_intentos');
  assert.equal(
    motivo(() => reservar(agenda, '17:00')),
    'aceptado',
    'reservar sigue abierto',
  );
  ahora += 60_000;
  assert.equal(ver(codigo, 'nueva'), 'aceptado');
});

test('las horas son las del taller antes y después de cada cambio de hora', () => {
  const casos = [
    ['2027-03-27', '10:00', '2027-03-27T09:00:00Z'],
    ['2027-03-29', '10:00', '2027-03-29T08:00:00Z'],
    ['2027-10-30', '10:00', '2027-10-30T08:00:00Z'],
    ['2027-11-02', '10:00', '2027-11-02T09:00:00Z'],
  ] as const;
  for (const [fecha, hora, universal] of casos) {
    let ahora = LUNES;
    const agenda = nueva({ ahora: () => ahora });
    const { codigo, cita } = reservar(agenda, hora, fecha);
    assert.deepEqual([cita.fecha, cita.hora, cita.termina], [fecha, hora, '11:00']);
    ahora = Date.parse(universal) - 1;
    assert.equal(agenda.mover(llave(codigo), { fecha, hora }).hora, hora, 'aún no ha empezado');
    ahora += 1;
    assert.equal(
      motivo(() => agenda.cancelar(llave(codigo))),
      'cita_pasada',
      `${fecha} empieza a ${universal}`,
    );
  }
});

test('un negocio abierto de madrugada tampoco falla al cambiar la hora', () => {
  const nocturna = structuredClone(ficha);
  nocturna.horario.domingo = [{ abre: '00:00', cierra: '05:00' }];
  const agenda = nueva({ ficha: nocturna });

  // El 28 de marzo, de las 02:00 se pasa a las 03:00.
  const { horas } = agenda.horasLibres('puesta-a-punto', '2027-03-28');
  assert.ok(horas.includes('01:45') && horas.includes('03:00'));
  assert.deepEqual(
    horas.filter((hora) => hora.startsWith('02')),
    [],
  );
  assert.equal(
    motivo(() => reservar(agenda, '02:30', '2027-03-28')),
    'hora_inexistente',
  );
  assert.equal(reservar(agenda, '01:30', '2027-03-28').cita.termina, '03:30');
  assert.equal(
    motivo(() => reservar(agenda, '03:15', '2027-03-28')),
    'hora_ocupada',
  );

  // El 31 de octubre, a las 03:00 vuelven a ser las 02:00.
  assert.equal(reservar(agenda, '02:30', '2027-10-31').cita.termina, '02:30');
  assert.equal(
    motivo(() => reservar(agenda, '03:00', '2027-10-31')),
    'aceptado',
  );
});

test('las citas, los cambios y los avisos siguen ahí al reiniciar', () => {
  const archivo = join(carpeta, `reinicio-${veces++}.sqlite`);
  const primera = nueva({ archivo });
  const { codigo, cita } = reservar(primera, '10:00');
  primera.dejarAviso({ contacto: '600000001', motivo: 'Quiere un presupuesto.' });
  const historial = primera.historial();
  primera.cerrar();

  const segunda = nueva({ archivo });
  assert.deepEqual(segunda.ver(llave(codigo)), cita);
  assert.deepEqual(segunda.historial(), historial);
  assert.equal(segunda.avisos()[0]?.motivo, 'Quiere un presupuesto.');
  assert.equal(
    motivo(() => reservar(segunda, '10:00')),
    'hora_ocupada',
  );
  segunda.cerrar();
});

test('una agenda de la versión anterior se pone al día sin perder sus avisos', () => {
  const archivo = join(carpeta, `antigua-${veces++}.sqlite`);
  nueva({ archivo }).cerrar();
  const base = new DatabaseSync(archivo);
  base.exec(`
    DROP TABLE avisos;
    CREATE TABLE avisos (
      id INTEGER PRIMARY KEY AUTOINCREMENT, cuando INTEGER NOT NULL, nombre TEXT,
      contacto TEXT NOT NULL, texto TEXT NOT NULL
    ) STRICT;
    INSERT INTO avisos (cuando, contacto, texto) VALUES (0, '600000001', 'De antes');
    PRAGMA user_version = 1;
  `);
  base.close();
  const agenda = nueva({ archivo });
  agenda.dejarAviso({ contacto: '600000002', motivo: 'De ahora', conversacion: 'una' });
  assert.deepEqual(
    agenda.avisos().map(({ motivo, frases }) => [motivo, frases]),
    [
      ['De ahora', []],
      ['De antes', []],
    ],
  );
  agenda.cerrar();
});

test('una conversación tiene un solo aviso, y lo que añade se suma a lo que ya decía', () => {
  const agenda = nueva();
  const frases = [{ quien: 'cliente' as const, texto: 'Hola' }];
  const deja = (motivo: string, contacto = '600000001', conversacion = 'una') =>
    agenda.dejarAviso({ contacto, motivo, conversacion, frases });
  deja('La rueda pierde aire');
  deja('La rueda pierde aire');
  deja('Y el freno chirría', 'ana@correo.example');
  deja('Otra cosa', '600000003', 'otra');
  assert.deepEqual(
    agenda.avisos().map(({ motivo, contacto }) => [motivo, contacto]),
    [
      ['Otra cosa', '600000003'],
      ['La rueda pierde aire\nY el freno chirría', 'ana@correo.example'],
    ],
  );
  assert.deepEqual(agenda.avisos()[0]?.frases, frases);
  agenda.cerrar();
});

test('un aviso atendido deja de estar pendiente hasta que el cliente vuelve a escribir', () => {
  const agenda = nueva();
  const deja = (motivo: string) =>
    agenda.dejarAviso({ contacto: '600000001', motivo, conversacion: 'una' });
  deja('Una duda');
  const [aviso] = agenda.panel().pendientes;
  assert.ok(aviso);
  deja('Y otra');
  assert.equal(
    motivo(() => agenda.atender(aviso.id, aviso.version, true)),
    'aviso_cambiado',
    'el dueño no ha leído lo último',
  );
  agenda.atender(aviso.id, aviso.version + 1, true);
  assert.deepEqual(agenda.panel().pendientes, []);
  assert.equal(agenda.panel().atendidos[0]?.motivo, 'Una duda\nY otra');

  // Insistir también cuenta, aunque repita lo mismo: sigue esperando una respuesta.
  deja('Y otra');
  assert.equal(agenda.panel().pendientes[0]?.ampliado, true);
  assert.deepEqual(agenda.panel().atendidos, []);

  agenda.atender(aviso.id, aviso.version + 2, true);
  agenda.atender(aviso.id, aviso.version + 2, false);
  assert.equal(agenda.panel().pendientes.length, 1, 'se puede deshacer');
  assert.equal(
    motivo(() => agenda.atender(99, 1, true)),
    'aviso_desconocido',
  );
  agenda.cerrar();
});

test('el panel lleva las citas activas desde el lunes y los cambios de los últimos siete días', () => {
  let ahora = LUNES;
  const agenda = nueva({ ahora: () => ahora });
  let avisado = 0;
  const callar = agenda.alCambiar(() => avisado++);
  reservar(agenda, '10:00');
  const { codigo } = reservar(agenda, '12:00');
  agenda.cancelar(llave(codigo));
  reservar(agenda, '10:00', '2027-02-10');
  assert.equal(avisado, 4);
  callar();

  // El jueves, la del martes ya ha pasado pero es de esta semana.
  ahora += 3 * 24 * 60 * 60_000;
  const fechas = () => agenda.panel().citas.map(({ fecha, hora }) => `${fecha} ${hora}`);
  assert.deepEqual(fechas(), ['2027-02-02 10:00', '2027-02-10 10:00']);
  assert.deepEqual(
    agenda.panel().cambios.map(({ tipo }) => tipo),
    ['reservada', 'cancelada', 'reservada', 'reservada'],
  );
  ahora += 5 * 24 * 60 * 60_000;
  assert.deepEqual(fechas(), ['2027-02-10 10:00']);
  assert.deepEqual(agenda.panel().cambios, []);
  agenda.cerrar();
});

test('si la ficha cambia, las citas que había conservan su hora y se pueden mover', () => {
  const archivo = join(carpeta, `ficha-${veces++}.sqlite`);
  const primera = nueva({ archivo });
  const { codigo } = reservar(primera, '10:00', MARTES, 'transmision');
  primera.cerrar();
  const otra = structuredClone(ficha);
  otra.servicios = otra.servicios.filter((servicio) => servicio.id !== 'transmision');
  const segunda = nueva({ archivo, ficha: validarFicha(otra) });
  assert.equal(segunda.ver(llave(codigo)).servicio.nombre, 'Cambio de cadena y piñones');
  assert.equal(segunda.mover(llave(codigo), { fecha: MARTES, hora: '17:00' }).termina, '18:30');
  segunda.cerrar();
});

test('un archivo que no es una agenda se rechaza sin tocarlo', async () => {
  const archivo = join(carpeta, 'notas.sqlite');
  const contenido = 'esto no es una base de datos, son mis notas\n'.repeat(50);
  await writeFile(archivo, contenido);
  assert.throws(() => nueva({ archivo }), ErrorDeUso);
  assert.equal(await readFile(archivo, 'utf8'), contenido);
});
