import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { leerFicha, validarFicha } from '../src/ficha.ts';
import { RAIZ } from '../src/rutas.ts';

const RUTA = join(RAIZ, 'ficha.json');
// biome-ignore lint/suspicious/noExplicitAny: las pruebas la estropean a propósito.
const copia = (): any => JSON.parse(readFileSync(RUTA, 'utf8'));

test('la ficha del repositorio es válida', () => {
  assert.equal(leerFicha(RUTA).nombre, copia().nombre);
});

// biome-ignore lint/suspicious/noExplicitAny: las pruebas la estropean a propósito.
const casos: [string, (ficha: any) => void, RegExp][] = [
  ['falta un campo', (f) => delete f.nombre, /- nombre: falta este campo/],
  ['un texto vacío', (f) => (f.direccion.calle = ' '), /- direccion\.calle: no puede estar vacío/],
  ['un precio en texto', (f) => (f.servicios[1].precio = '12 €'), /- servicios\[1\]\.precio: /],
  ['un precio negativo', (f) => (f.servicios[0].precio = -1), /- servicios\[0\]\.precio: /],
  [
    'una hora imposible',
    (f) => (f.horario.lunes[0].abre = '25:00'),
    /- horario\.lunes\[0\]\.abre: debe ser una hora/,
  ],
  [
    'cierra antes de abrir',
    (f) => (f.horario.sabado[0].cierra = '08:00'),
    /- horario\.sabado\[0\]\.cierra: debe ser posterior/,
  ],
  [
    'tramos que se pisan',
    (f) => (f.horario.martes[1].abre = '13:00'),
    /- horario\.martes\[1\]\.abre: se pisa/,
  ],
  ['falta un día', (f) => delete f.horario.domingo, /- horario\.domingo: /],
  [
    'una fecha que no existe',
    (f) => (f.diasCerrados[0].fecha = '2027-02-30'),
    /- diasCerrados\[0\]\.fecha: debe ser una fecha real/,
  ],
  [
    'dos servicios con el mismo id',
    (f) => (f.servicios[1].id = f.servicios[0].id),
    /- servicios\[1\]\.id: .*ya lo usa otro servicio/,
  ],
  ['una moneda que no existe', (f) => (f.moneda = 'EUROS'), /- moneda: /],
  ['una zona horaria que no existe', (f) => (f.zonaHoraria = 'Madrid'), /- zonaHoraria: /],
  ['un campo mal escrito', (f) => (f.tono.salud = 'hola'), /salud/],
];

for (const [nombre, estropear, esperado] of casos) {
  test(`una ficha con ${nombre} se rechaza y dice dónde`, () => {
    const ficha = copia();
    estropear(ficha);
    assert.throws(() => validarFicha(ficha), esperado);
  });
}

test('enseña todos los errores de una vez', () => {
  const ficha = copia();
  ficha.nombre = '';
  ficha.contacto.correo = 'hola';
  assert.throws(() => validarFicha(ficha), /- nombre: \p{Any}*- contacto\.correo: /u);
});
