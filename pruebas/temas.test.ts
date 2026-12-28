import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leerFicha } from '../src/ficha.ts';
import { FICHA } from '../src/rutas.ts';
import { crearTemas, formatoPrecio, textoAbre, textoHorario } from '../src/temas.ts';

const ficha = leerFicha(FICHA);
const texto = (clave: string, deFicha = ficha, ahora?: Date) =>
  crearTemas(deFicha, ahora).find((tema) => tema.clave === clave)?.texto ?? '';

test('el horario junta los días iguales y dice cuáles cierra', () => {
  const horario = structuredClone(ficha.horario);
  const manana = { abre: '09:00', cierra: '13:00' };
  horario.lunes = [];
  horario.martes = [manana];
  horario.miercoles = [manana];
  horario.jueves = [manana];
  horario.viernes = [manana, { abre: '16:00', cierra: '19:00' }];
  horario.sabado = [];
  horario.domingo = [];
  assert.equal(
    textoHorario({ ...ficha, horario }),
    [
      'Lunes: cerrado',
      'Martes a jueves: de 09:00 a 13:00',
      'Viernes: de 09:00 a 13:00 y de 16:00 a 19:00',
      'Sábado y domingo: cerrado',
    ].join('\n'),
  );
});

test('los días cerrados que ya pasaron no se cuentan, según la hora del negocio', () => {
  const diasCerrados = [
    { fecha: '2027-01-06', motivo: 'Reyes' },
    { fecha: '2027-01-01', motivo: 'Año Nuevo' },
  ];
  // En Madrid ya es día 2.
  const respuesta = texto('horario', { ...ficha, diasCerrados }, new Date('2027-01-01T23:30:00Z'));
  assert.match(respuesta, /6 de enero de 2027 \(Reyes\)/);
  assert.doesNotMatch(respuesta, /Año Nuevo/);
});

test('cada servicio tiene su tema, con el precio y la duración de la ficha', () => {
  for (const servicio of ficha.servicios) {
    const respuesta = texto(`servicio_${servicio.id}`);
    assert.ok(respuesta.includes(servicio.nombre));
    assert.ok(respuesta.includes(`solo para ${ficha.soloPara}`));
    assert.ok(respuesta.includes(formatoPrecio(ficha, servicio.precio)));
    assert.ok(respuesta.includes(`${servicio.duracionMinutos} minutos`));
  }
});

test('lo que no sabe o no puede hacer lo dice, y manda al contacto de la ficha', () => {
  for (const clave of ['privado', 'ajeno', 'sin_dato']) {
    assert.ok(texto(clave).includes(ficha.contacto.telefono), clave);
    assert.ok(texto(clave).includes(ficha.contacto.correo), clave);
  }
});

test('dice si abre un día concreto, también si es festivo', () => {
  const dia = (fecha: string) => textoAbre(ficha, fecha, '2026-12-28');
  assert.equal(dia('2027-01-06'), 'El miércoles 6 de enero de 2027 está cerrado (Reyes).');
  assert.equal(dia('2027-01-03'), 'El domingo 3 de enero de 2027 está cerrado.');
  assert.equal(dia('2027-01-09'), 'El sábado 9 de enero de 2027 abrimos de 10:00 a 13:30.');
});

test('con trato de usted no se escapa ningún tuteo', () => {
  const deUsted = {
    ...ficha,
    tono: { tratamiento: 'usted' as const, saludo: 'Buenos días.', despedida: 'A su servicio.' },
  };
  const todo = crearTemas(deUsted)
    .map((tema) => `${tema.texto} ${tema.nota ?? ''}`)
    .join('\n');
  assert.doesNotMatch(todo, /\b(tu|puedes|preguntabas|recuerda|necesitas|llama|escribe|ti)\b/i);
});
