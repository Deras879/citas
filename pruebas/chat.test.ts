import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { RAIZ } from '../src/rutas.ts';

/** Lo justo de una página para ejecutar `web/chat.js` sin navegador. */
function abrirPagina(contesta?: string) {
  const crear = () => {
    const oyentes: Record<string, (evento: object) => void> = {};
    const elemento = {
      value: '',
      textContent: '',
      offsetTop: 0,
      scrollTop: 0,
      isConnected: true,
      firstElementChild: { textContent: '' },
      append: () => {},
      remove: () => {},
      focus: () => {},
      setAttribute: () => {},
      removeAttribute: () => {},
      querySelector: () => crear(),
      addEventListener: (cual: string, hacer: (evento: object) => void) => {
        oyentes[cual] = hacer;
      },
      oyentes,
    };
    return elemento;
  };
  const partes = new Map<string, ReturnType<typeof crear>>();
  const parte = (cual: string) => {
    const una = partes.get(cual) ?? crear();
    partes.set(cual, una);
    return una;
  };
  let alEncoger = () => {};
  const contexto = createContext({
    document: {
      querySelector: parte,
      // Cada mensaje queda debajo del anterior.
      createElement: () => ({ ...crear(), offsetTop: 500 }),
    },
    Image: class {},
    ResizeObserver: class {
      constructor(hacer: () => void) {
        alEncoger = hacer;
      }
      observe() {}
    },
    crypto,
    setTimeout: () => 0,
    clearTimeout: () => {},
    AbortSignal,
    fetch: () =>
      contesta === undefined
        ? new Promise(() => {})
        : Promise.resolve({ ok: true, json: async () => ({ respuesta: contesta }) }),
  });
  runInContext(readFileSync(join(RAIZ, 'web', 'chat.js'), 'utf8'), contexto);
  return { parte, encoger: () => alEncoger() };
}

test('si el aviso encoge la lista, lo último sigue a la vista, salvo que se haya subido a leer', () => {
  const { parte, encoger } = abrirPagina();
  const mensajes = parte('#mensajes');
  const enviar = () => parte('#formulario').oyentes.submit?.({ preventDefault: () => {} });
  parte('#texto').value = 'hola';
  enviar();
  enviar();
  assert.match(parte('#aviso').textContent, /Espera a la respuesta/);

  const abajo = mensajes.scrollTop;
  assert.ok(abajo > 0);
  // Al encogerse cabe menos: la misma burbuja queda más abajo.
  let puesto = 0;
  Object.defineProperty(mensajes, 'scrollTop', {
    get: () => abajo,
    set: (valor: number) => {
      puesto = valor;
    },
  });
  encoger();
  assert.equal(puesto, abajo, 'vuelve a mirar el último mensaje');

  puesto = -1;
  Object.defineProperty(mensajes, 'scrollTop', {
    get: () => 0,
    set: () => assert.fail('la mueve'),
  });
  encoger();
  assert.equal(puesto, -1);
});

test('si la respuesta acaba preguntando se ve su final, y si no, su principio', async () => {
  for (const [respuesta, seVe] of [
    ['Esta es la cita:\n- Hora: 10:00\n\n¿La reservo? Contesta «sí», o dime qué cambio.', 'final'],
    ['¿Horario? Este es:\nLunes a viernes: de 09:30 a 14:00', 'principio'],
  ] as const) {
    const { parte } = abrirPagina(respuesta);
    const mensajes = parte('#mensajes');
    Object.assign(mensajes, { scrollHeight: 2000 });
    parte('#texto').value = 'hola';
    parte('#formulario').oyentes.submit?.({ preventDefault: () => {} });
    await new Promise((listo) => setImmediate(listo));
    assert.equal(mensajes.scrollTop === 2000, seVe === 'final', respuesta);
  }
});
