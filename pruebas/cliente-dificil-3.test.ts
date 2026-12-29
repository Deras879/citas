import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leer } from '../src/lectura.ts';
import { DE_ANA, empezar, peluqueria } from './charla.ts';

const NO_LO_SE = /no puedo contestar.*900 000 014.*hola@pinonlibre\.example/s;
const hora = (texto: string) => texto.match(/- Hora: (\S+)/)?.[1];
const dia = (texto: string) => texto.match(/- Día: (.*)/)?.[1];
/** Con el resumen de un pinchazo el viernes a las 13 delante. */
function conResumen() {
  const charla = empezar();
  charla.di('Pinchazo el viernes a las 13, soy Ana Ruiz, 600 000 001', DE_ANA);
  return charla;
}

test('1 y 2. un encargo que no está en la ficha no se calla aunque venga con los datos', () => {
  for (const encargo of [
    'Necesito que me la traigáis a casa después',
    'y si puede ser que me dejéis una bici de sustitución',
    'quiero que me recojáis la bici en casa',
    'necesito que me vendáis un casco',
    'Quiero factura',
  ]) {
    for (const claves of [['reservar', 'sin_dato'], ['reservar'], ['confirmar']]) {
      const caso = `${claves}: ${encargo}`;
      const { di, citas } = empezar();
      const deGolpe = di(`Pinchazo el viernes a las 13, Olga Prim 600111333. ${encargo}`, {
        claves,
        servicio: 'pinchazo',
        nombre: 'Olga Prim',
      });
      assert.match(deGolpe, NO_LO_SE, caso);
      assert.match(deGolpe, /no queda apuntado nada de eso/, caso);
      if (!claves.includes('confirmar')) assert.equal(hora(deGolpe), '13:00', caso);
      assert.match(conResumen().di(`sí, ${encargo}`, { claves }), NO_LO_SE, caso);
      assert.deepEqual(citas(), [], caso);
    }
  }
});

test('1 y 3. una duda que nombra un servicio o trae una fecha se contesta', () => {
  for (const mensaje of [
    '¿y tiene garantía la puesta a punto?',
    '¿tenéis garantía en los frenos?',
    '¿incluye el lavado de la bici?',
    'sí, ¿la puesta a punto me la hacéis a domicilio?',
    '¿el viernes hay aparcamiento?',
    '¿hay sitio para aparcar?',
    '¿me confirmáis por WhatsApp?',
    '¿cuánto dura la garantía?',
  ]) {
    for (const claves of [
      ['confirmar'],
      ['reservar'],
      ['servicio_puesta-a-punto'],
      ['reservar', 'sin_dato'],
    ]) {
      const { di, citas } = conResumen();
      const respuesta = di(mensaje, { claves });
      assert.match(respuesta, NO_LO_SE, `${claves}: ${mensaje}`);
      assert.equal(respuesta.match(/no puedo contestar/g)?.length, 1, `${claves}: ${mensaje}`);
      // El modelo da por pedido el servicio que se nombra: preguntar por él no lo cambia.
      const conServicio = conResumen().di(mensaje, { claves, servicio: 'puesta-a-punto' });
      assert.match(conServicio, /Servicio: Arreglo de pinchazo/, `${claves}: ${mensaje}`);
      assert.deepEqual(citas(), []);
    }
  }
});

test('3. lo que sí se contesta no lleva un «no lo sé» de más', () => {
  for (const mensaje of [
    '¿cuánto cuesta la puesta a punto?',
    '¿incluye la cámara?',
    '¿puede ser el sábado a las 11?',
    '¿puedo llevarla el sábado?',
    '¿me la reserváis?',
    '¿tenéis hueco el sábado por la mañana?',
    '¿qué más horas hay?',
    '¿a qué hora cerráis el sábado?',
    '¿ya está?',
    '¿es correcto?',
    '¿qué tal el sábado?',
    'quiero que quede a nombre de Eva Sol',
    '¿para mi hijo Leo Gil puede ser?',
    'quiero que sea el sábado a las 11',
    'quiero que me arregléis el pinchazo el sábado',
    'necesito que me lo pongáis a las 12',
    'mejor el sábado, a nombre de Eva Sol',
  ]) {
    const respuesta = conResumen().di(mensaje);
    assert.doesNotMatch(respuesta, /no puedo contestar/, mensaje);
  }
  // Si el modelo marca de más un dato corriente, tampoco.
  const { di } = empezar();
  di('pinchazo el viernes a las 13', { servicio: 'pinchazo' });
  const datos = di('Ana Ruiz, 600 000 001', { claves: ['reservar', 'sin_dato'] });
  assert.doesNotMatch(datos, /no puedo contestar/);
});

test('4. pedir otra cita con una a medias no toca la primera, y se sigue con ella después', () => {
  for (const [mensaje, esperado] of [
    ['sí, y otra más para el sábado a las 11', ['pinchazo', '2027-02-06', '11:00', 'Ana Ruiz']],
    ['y otro pinchazo el sábado a las 11', ['pinchazo', '2027-02-06', '11:00', 'Ana Ruiz']],
    [
      'quiero otra cita para mi hijo Luis Prim, un pinchazo el sábado a las 11',
      ['pinchazo', '2027-02-06', '11:00', 'Luis Prim'],
    ],
  ] as const) {
    const { di, citas } = conResumen();
    const aviso = di(mensaje, { claves: ['reservar'], servicio: 'pinchazo' });
    assert.match(aviso, /una en una: primero esta/, mensaje);
    assert.equal(dia(aviso), 'viernes 5 de febrero', mensaje);
    assert.match(aviso, /Nombre: Ana Ruiz/, mensaje);
    assert.deepEqual(citas(), [], mensaje);
    const sigue = di('sí', { claves: ['confirmar'] });
    assert.match(sigue, /Cita reservada.*Seguimos con la otra.*¿La reservo\?/s, mensaje);
    assert.equal(citas().length, 1, mensaje);
    di('sí', { claves: ['confirmar'] });
    assert.deepEqual(
      citas().map((cita) => [cita.fecha, cita.hora, cita.nombre]),
      [esperado.slice(1), ['2027-02-05', '13:00', 'Ana Ruiz']],
      mensaje,
    );
  }

  const alaVez = conResumen();
  alaVez.di('y otra para mi hijo Luis Prim, a la vez', { nombre: 'Luis Prim' });
  const sigue = alaVez.di('sí', { claves: ['confirmar'] });
  assert.match(sigue, /viernes 5 de febrero a las 13:00 no puede ser.*ocupada/s);
  assert.match(alaVez.di('a las 12'), /Nombre: Luis Prim/);

  const deGolpe = empezar();
  const primero = deGolpe.di(
    'Un pinchazo el viernes a las 10 y otro el sábado a las 11, Ana Ruiz, 600 000 001',
    { servicio: 'pinchazo', nombre: 'Ana Ruiz' },
  );
  assert.match(primero, /una en una.*viernes 5 de febrero a las 10:00/s);
});

test('4. «otra hora» y «otro día» siguen cambiando la que hay', () => {
  for (const mensaje of [
    'sí, y otra',
    'otra más',
    'añade otra para mi mujer',
    '¿puedo pedir otra cita?',
  ]) {
    const respuesta = conResumen().di(mensaje);
    assert.match(respuesta, /una en una.*viernes 5 de febrero.*Nombre: Ana Ruiz/s, mensaje);
  }
  for (const mensaje of [
    'quiero otra hora',
    'mejor otro día',
    'y otra hora más tarde?',
    'quiero otra más tarde',
    'otra cosa, ¿cuánto dura?',
    'dime la hora otra vez',
    'necesito otro momento',
  ]) {
    assert.doesNotMatch(conResumen().di(mensaje), /una en una/, mensaje);
  }
  // Si lo deja, tampoco queda la otra pendiente.
  const { di, citas } = conResumen();
  di('y otra más para el sábado a las 11');
  assert.match(di('déjalo'), /no reservo nada/);
  di('sí', { claves: ['confirmar'] });
  assert.deepEqual(citas(), []);
});

test('5. «el sábado siguiente» se cuenta desde la cita que hay', () => {
  const { di } = empezar();
  di('Pinchazo el sábado a las 11, soy Ana Ruiz, 600 000 001', DE_ANA);
  di('sí', { claves: ['confirmar'] });
  assert.equal(
    dia(di('quiero otro pinchazo el sábado siguiente a las 12', { servicio: 'pinchazo' })),
    'sábado 13 de febrero',
  );
  const lee = (mensaje: string, elegida: string) =>
    leer(mensaje, { hoy: '2027-02-01', elegidas: [elegida, ''] }).fechas;
  for (const [mensaje, elegida, esperado] of [
    ['el sábado siguiente', '2027-02-06', '2027-02-13'],
    ['el siguiente sábado', '2027-02-06', '2027-02-13'],
    ['el lunes siguiente', '2027-02-04', '2027-02-08'],
    ['el martes de la semana siguiente', '2027-02-11', '2027-02-16'],
    ['el sábado que viene', '2027-02-04', '2027-02-06'],
  ] as const) {
    assert.deepEqual(lee(mensaje, elegida), [esperado], mensaje);
  }
  // Sin ninguna cita de la que contar, es el próximo.
  assert.deepEqual(leer('el sábado siguiente', { hoy: '2027-02-01' }).fechas, ['2027-02-06']);
});

test('6. de una lista de horas se puede elegir por el puesto', () => {
  const lista = () => {
    const charla = empezar();
    const horas = charla.di('pinchazo el viernes', { servicio: 'pinchazo' }).match(/\d\d:\d\d/g);
    return { ...charla, horas: horas ?? [] };
  };
  for (const [mensaje, puesto] of [
    ['la primera', 0],
    ['la segunda', 1],
    ['mejor la tercera', 2],
    ['la penúltima', -2],
    ['la última', -1],
    ['la más pronto que haya', 0],
    ['lo antes posible', 0],
  ] as const) {
    const { di, horas } = lista();
    const respuesta = di(mensaje);
    const caso = `${mensaje}: ${respuesta}`;
    assert.ok(respuesta.includes(`viernes 5 de febrero a las ${horas.at(puesto)}: esa hora`), caso);
  }
  // «La más tarde» es la última que quede, aunque no saliera en la lista.
  assert.match(lista().di('la más tarde'), /a las 19:30: esa hora está libre/);
  // También entre dos, y cuando la que pidió estaba cogida.
  const dos = empezar(peluqueria);
  dos.di('un corte mañana a las 8', { servicio: 'corte' });
  assert.match(dos.di('la segunda'), /a las 20:00: esa hora está libre/);
  const cogida = empezar();
  cogida.ocupar('10:00');
  const cerca = cogida.di('pinchazo mañana a las 10', { servicio: 'pinchazo' });
  const ofrecidas = cerca.split('libre: ')[1]?.match(/\d\d:\d\d/g) ?? [];
  assert.ok(cogida.di('la segunda').includes(`a las ${ofrecidas[1]}: esa hora está libre`));
});
