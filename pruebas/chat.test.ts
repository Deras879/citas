import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { RAIZ } from '../src/rutas.ts';

/** Lo justo de una página para ejecutar `web/chat.js` sin navegador. */
function abrirPagina() {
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
    fetch: () => new Promise(() => {}),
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
