/// <reference lib="dom" />
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import type {
  Browser,
  BrowserContext,
  BrowserContextOptions,
  Locator,
  Page,
} from 'playwright-core';
import { type Ficha, leerFicha } from '../src/ficha.ts';
import { FICHA } from '../src/rutas.ts';
import { montarChat } from './montar-chat.ts';
import { abrirNavegador } from './navegador.ts';

let navegador: Browser;
let chat: Awaited<ReturnType<typeof montarChat>>;
let contextos: BrowserContext[] = [];
before(async () => {
  navegador = await abrirNavegador();
});
beforeEach(async () => {
  chat = await montarChat();
});
afterEach(async () => {
  for (const contexto of contextos) await contexto.close();
  contextos = [];
  await chat.cerrar();
});
after(() => navegador?.close());

const MOVIL = { viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true };

async function abrir(opciones: BrowserContextOptions = {}, url = chat.url) {
  const contexto = await navegador.newContext({
    viewport: { width: 1280, height: 800 },
    ...opciones,
  });
  contextos.push(contexto);
  const pagina = await contexto.newPage();
  pagina.setDefaultTimeout(8000);
  const errores: string[] = [];
  pagina.on('pageerror', (error) => errores.push(error.message));
  await pagina.goto(url);
  return { contexto, pagina, errores, ...manejar(pagina) };
}

/** Quien lee antes de pulsar: ya no hay nada recién llegado bajo el dedo. */
const quePuedaPulsar = (pagina: Page) =>
  pagina.locator('.asentando').first().waitFor({ state: 'detached' });

function manejar(pagina: Page) {
  const ultima = pagina.locator('.bot div.texto').last();
  const escribir = async (mensaje: string) => {
    await pagina.fill('#texto', mensaje);
    await pagina.press('#texto', 'Enter');
  };
  /** La respuesta al último mensaje, cuando ya ha llegado. */
  const respuesta = async () => {
    await pagina.locator('.espera').waitFor({ state: 'detached' });
    return ultima.innerText();
  };
  return {
    escribir,
    respuesta,
    decir: async (mensaje: string) => {
      await escribir(mensaje);
      return respuesta();
    },
    pulsar: async (letrero: string) => {
      await quePuedaPulsar(pagina);
      await pagina.getByRole('button', { name: letrero, exact: true }).last().click();
      return respuesta();
    },
  };
}

const TODO = 'Quiero cita para un pinchazo mañana a las 10, soy Ana Ruiz, 600 000 001';
const seVeEntero = (pagina: Page, cual: string) =>
  pagina
    .locator(cual)
    .last()
    .evaluate((elemento) => {
      const { top, bottom } = elemento.getBoundingClientRect();
      const lista = document.querySelector('#mensajes') as Element;
      const marco = lista.contains(elemento)
        ? lista.getBoundingClientRect()
        : { top: 0, bottom: innerHeight };
      return top >= marco.top - 1 && bottom <= marco.bottom + 1;
    });
const noSeSaleDeLado = (pagina: Page) =>
  pagina.evaluate(
    () =>
      document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('.mensaje, button, textarea')].every(
        (uno) => uno.getBoundingClientRect().right <= innerWidth,
      ),
  );

for (const [donde, opciones] of [
  ['un móvil', MOVIL],
  ['un móvil con el teclado abierto', { ...MOVIL, viewport: { width: 375, height: 330 } }],
  ['una tableta', { viewport: { width: 768, height: 1024 } }],
  ['un ordenador', {}],
] as const) {
  test(`en ${donde} se informa, reserva, mueve, cancela y deja un aviso`, async () => {
    const { pagina, errores, decir, pulsar } = await abrir(opciones);
    const comodo = async (cual: string) => {
      assert.ok(await noSeSaleDeLado(pagina), 'nada se sale por el lado');
      assert.ok(await seVeEntero(pagina, '#texto'), 'el campo está a la vista');
      assert.ok(await seVeEntero(pagina, cual), `${cual} está a la vista`);
    };
    assert.match(await pulsar('Servicios y precios'), /12\s€/);
    assert.match(await pulsar('Quiero una cita'), /¿Qué servicio/);
    await comodo('.opciones button:enabled');
    assert.match(await pulsar('Arreglo de pinchazo: 12 €'), /¿Qué día/);
    await comodo('.horas button');
    assert.match(await pulsar('17:30'), /miércoles 3 de febrero a las 17:30: esa hora está libre/);
    assert.match(await decir('soy Ana Ruiz, 600 000 001'), /¿La reservo\?/);
    await comodo('.principal');
    assert.match(await pulsar('Sí, resérvala'), /^Cita reservada\./);
    await decir('mueve mi cita al jueves a las 12:00');
    assert.match(await pulsar('Sí, muévela'), /^Cita movida\./);
    await decir('cancela mi cita');
    await comodo('.opciones button:enabled');
    assert.match(await pulsar('Sí, cancélala'), /^Cita cancelada\./);
    await decir('Avisa al dueño de que tengo dos ruedas dobladas');
    assert.match(await decir('600 000 001'), /^Aviso guardado\./);

    assert.deepEqual(chat.cambios(), [
      'reservada 2027-02-03 17:30',
      'movida 2027-02-04 12:00',
      'cancelada',
    ]);
    assert.equal(chat.agenda.avisos().length, 1);
    assert.deepEqual(errores, []);
  });
}

test('con el resumen delante, abrir el teclado del móvil deja a la vista la pregunta', async () => {
  const { pagina, decir } = await abrir(MOVIL);
  await decir(TODO);
  await pagina.setViewportSize({ width: 375, height: 330 });
  await pagina.waitForTimeout(150);
  assert.ok(await seVeEntero(pagina, '.principal'));
  assert.ok(await seVeEntero(pagina, '#texto'));
});

test('mientras piensa se nota, también si tarda un minuto, y no se manda dos veces', async () => {
  const { pagina, escribir } = await abrir();
  await pagina.clock.install();
  await pagina.reload();
  chat.camino.tarda = 1500;
  await pagina.fill('#texto', TODO);
  // Dos veces seguidas, sin dar tiempo a nada.
  await pagina.evaluate(() => {
    const formulario = document.querySelector('form') as HTMLFormElement;
    formulario.requestSubmit();
    formulario.requestSubmit();
  });
  const espera = pagina.locator('.espera');
  assert.match(await espera.innerText(), /Un momento…/);
  assert.equal(await pagina.locator('[type=submit]').getAttribute('aria-busy'), 'true');
  await pagina.clock.runFor(10_000);
  assert.match(await espera.innerText(), /Está tardando más de lo normal.*\d+ s/s);
  await pagina.clock.runFor(50_000);
  assert.match(await espera.innerText(), /Sigo en ello.*[56]\d s/s);

  // Lo que se escribe mientras tanto se queda en el campo.
  await escribir('otra cosa');
  assert.match(await pagina.locator('#aviso').innerText(), /Espera a la respuesta/);
  assert.equal(await pagina.inputValue('#texto'), 'otra cosa');
  await pagina.getByRole('button', { name: 'Horario' }).click();

  await espera.waitFor({ state: 'detached' });
  assert.deepEqual(chat.recibidos, [TODO]);
  assert.equal(await pagina.locator('.cliente').count(), 1);
  assert.equal(await pagina.inputValue('#texto'), 'otra cosa');
  assert.equal(await pagina.locator('#aviso').innerText(), '');
});

test('pulsar dos veces seguidas un botón lo manda una vez', async () => {
  const { pagina, decir, respuesta } = await abrir();
  await decir(TODO);
  chat.camino.tarda = 300;
  await quePuedaPulsar(pagina);
  await pagina.locator('.principal').dblclick();
  assert.match(await respuesta(), /^Cita reservada\./);
  assert.equal(chat.recibidos.length, 2);
  assert.equal(chat.cambios().length, 1);
});

test('si falla antes de llegar, el mensaje no se pierde y se reintenta', async () => {
  const { pagina, decir, escribir, pulsar } = await abrir();
  await decir(TODO);
  chat.camino.falla = 'antes';
  await escribir('sí');
  await pagina.locator('.fallo').waitFor();
  assert.match(await pagina.locator('.fallo').innerText(), /no puedo contestar.*900 000 014/s);
  assert.equal(await pagina.locator('.fallo a[href="tel:900000014"]').count(), 1);
  assert.equal(await pagina.locator('.cliente').last().locator('.texto').innerText(), 'sí');
  assert.deepEqual(chat.cambios(), []);
  // Otra vez mal, y a la tercera va bien.
  await quePuedaPulsar(pagina);
  await pagina.getByRole('button', { name: 'Reintentar' }).click();
  await pagina.locator('.espera').waitFor({ state: 'detached' });
  await pagina.locator('.fallo').waitFor();
  chat.camino.falla = undefined;
  assert.match(await pulsar('Reintentar'), /^Cita reservada\./);
  assert.equal(chat.cambios().length, 1);
  assert.equal(await pagina.locator('.cliente').count(), 2);
  assert.equal(await pagina.locator('.fallo').count(), 0);
});

test('si la agenda reservó y se perdió la respuesta, no se duplica ni se dice que falló', async () => {
  const { decir } = await abrir();
  await decir(TODO);
  chat.camino.falla = 'despues';
  assert.match(await decir('sí'), /^Cita reservada\./);
  assert.equal(chat.cambios().length, 1);
});

/** La petición llega al servidor y se atiende, pero al navegador no le vuelve nada. */
async function perderLaVuelta(pagina: Page) {
  await pagina.route('**/api/chat', async (ruta) => {
    await ruta.fetch();
    await ruta.abort();
  });
  return () => pagina.unroute('**/api/chat');
}

test('si se corta la red tras reservar, reintentar enseña esa misma cita', async () => {
  for (const seguir of ['reintentar', 'repetir', 'otra cosa']) {
    const { pagina, decir, escribir, pulsar } = await abrir();
    const antes = chat.cambios().length;
    await decir(TODO.replace('a las 10', `a las 1${antes}`));
    const arreglar = await perderLaVuelta(pagina);
    await escribir('sí');
    await pagina.locator('.fallo').waitFor();
    assert.match(await pagina.locator('.fallo').innerText(), /No hay conexión/);
    await arreglar();
    if (seguir === 'reintentar') assert.match(await pulsar('Reintentar'), /^Cita reservada\./);
    if (seguir === 'repetir') assert.match(await decir('sí'), /^Cita reservada\./);
    if (seguir === 'otra cosa') {
      await decir('¿tenéis parking?');
      const todas = await pagina.locator('.bot div.texto').allInnerTexts();
      assert.match(todas.at(-2) ?? '', /^Cita reservada\./, 'la que se perdió ocupa su sitio');
    }
    assert.equal(chat.cambios().length, antes + 1, seguir);
  }
});

test('un «sí» que se dio por perdido no reserva después a escondidas', async () => {
  await chat.cerrar();
  chat = await montarChat({ esperaMs: 400 });
  const { pagina, decir, escribir, pulsar } = await abrir();
  await decir(TODO);
  chat.camino.tarda = 900;
  await escribir('sí');
  await pagina.locator('.fallo').waitFor();
  await pagina.waitForTimeout(900);
  assert.deepEqual(chat.cambios(), []);
  chat.camino.tarda = 0;
  assert.match(await pulsar('Reintentar'), /^Cita reservada\./);
  assert.equal(chat.cambios().length, 1);
});

test('lo que se escribe se enseña siempre como texto, aquí, al volver y en la del dueño', async () => {
  const trampa =
    '<img src=x onerror="document.title=1"><b>hola</b><script>document.title=2</script>';
  const { pagina, decir, contexto } = await abrir();
  const titulo = await pagina.title();
  await decir(trampa);
  await decir(`Avisa al dueño de que ${trampa}`);
  assert.match(await decir('600 000 001'), /^Aviso guardado\./);
  const comprobar = async () => {
    const textos = await pagina.locator('.cliente .texto').allInnerTexts();
    assert.equal(textos[0], trampa);
    assert.equal(await pagina.locator('#mensajes :is(img:not(.rueda), b, script)').count(), 0);
    assert.equal(await pagina.title(), titulo);
  };
  await comprobar();
  await pagina.reload();
  await pagina.locator('.cliente').first().waitFor();
  await comprobar();

  const dueno = await contexto.newPage();
  await dueno.goto(`${chat.url}/dueno`);
  await dueno.fill('#clave', 'clave de prueba');
  await dueno.press('#clave', 'Enter');
  await dueno.locator('#pendientes').getByText(trampa).first().waitFor();
  assert.equal(await dueno.locator('main :is(img, b, script)').count(), 0);
});

test('al volver sigue la conversación, con lo que se estaba escribiendo', async () => {
  const { pagina, decir, pulsar } = await abrir();
  await decir(TODO);
  await pagina.fill('#texto', 'a medio escri');
  await pagina.reload();
  assert.equal(await pagina.inputValue('#texto'), 'a medio escri');
  assert.equal(await pagina.locator('.cliente').count(), 1);
  assert.match(await pulsar('Sí, resérvala'), /^Cita reservada\./);
  assert.equal(chat.cambios().length, 1);
});

test('si se recarga mientras piensa, llega la respuesta y no se repite nada', async () => {
  const { pagina, decir, escribir, respuesta } = await abrir();
  await decir(TODO);
  chat.camino.tarda = 1200;
  await escribir('sí');
  await pagina.waitForTimeout(200);
  await pagina.reload();
  await pagina.locator('.espera').waitFor();
  assert.match(await respuesta(), /^Cita reservada\./);
  assert.equal(chat.recibidos.length, 2);
  assert.equal(chat.cambios().length, 1);
});

test('un «sí» que quedó a medias hace rato no se manda solo al volver', async () => {
  const { pagina, decir } = await abrir();
  await decir(TODO);
  await pagina.evaluate(() => {
    const conversacion = JSON.parse(localStorage.getItem('conversacion') ?? '');
    const cuando = Date.now() - 10 * 60_000;
    conversacion.mensajes.push({
      id: 'viejo',
      de: 'cliente',
      texto: 'sí',
      estado: 'espera',
      cuando,
    });
    localStorage.setItem('conversacion', JSON.stringify(conversacion));
  });
  await pagina.reload();
  await pagina.locator('.fallo').waitFor();
  assert.deepEqual(chat.cambios(), []);
});

test('con dos pestañas, las dos enseñan lo mismo', async () => {
  const { contexto, decir } = await abrir();
  const otra = await contexto.newPage();
  await otra.goto(chat.url);
  await decir(TODO);
  await otra.locator('.principal').waitFor();
  await quePuedaPulsar(otra);
  await otra.locator('.principal').click();
  assert.match(await manejar(otra).respuesta(), /^Cita reservada\./);
  const [una] = contexto.pages();
  await una?.locator('.logrado', { hasText: 'Cita reservada.' }).waitFor();
  assert.equal(await una?.locator('.principal:enabled').count(), 0);
  assert.equal(chat.cambios().length, 1);
});

test('si el programa se ha reiniciado, dice que ha perdido el hilo', async () => {
  const { pagina, decir } = await abrir();
  await decir(TODO);
  chat.olvidar();
  await decir('sí');
  assert.match(await pagina.locator('.nota').innerText(), /He perdido el hilo/);
  assert.deepEqual(chat.cambios(), []);
});

test('borrar la conversación avisa del código, y no cancela la cita', async () => {
  const { pagina, decir } = await abrir();
  await decir(TODO);
  const codigo = (await decir('sí')).match(/[2-9A-Z]{5}-[2-9A-Z]{5}/)?.[0] ?? '';
  await pagina.click('#borrar');
  assert.ok((await pagina.locator('dialog').innerText()).includes(codigo));
  await pagina.keyboard.press('Escape');
  assert.equal(await pagina.locator('.cliente').count(), 2);
  await pagina.click('#borrar');
  await quePuedaPulsar(pagina);
  await pagina.click('#borrar-ya');
  assert.equal(await pagina.locator('.cliente, .bot div.texto').count(), 0);
  await pagina.reload();
  assert.equal(await pagina.locator('.cliente').count(), 0);
  assert.equal(chat.cambios().length, 1);
});

test('el código se copia, y si no se puede queda seleccionado', async () => {
  const { contexto, pagina, decir } = await abrir();
  await decir(TODO);
  const codigo = (await decir('sí')).match(/[2-9A-Z]{5}-[2-9A-Z]{5}/)?.[0];
  await contexto.grantPermissions(['clipboard-read', 'clipboard-write']);
  const copiar = pagina.getByRole('button', { name: 'Copiar el código' });
  await quePuedaPulsar(pagina);
  await copiar.click();
  await copiar.getByText('Copiado').waitFor();
  assert.equal(await pagina.evaluate(() => navigator.clipboard.readText()), codigo);
  await pagina.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('sin permiso'));
  });
  await copiar.click();
  await copiar.getByText('Marcado').waitFor();
  assert.equal(await pagina.evaluate(() => `${getSelection()}`), codigo);
});

test('se maneja entero con el teclado y cada cosa tiene su nombre', async () => {
  const { pagina, respuesta } = await abrir();
  assert.equal(await pagina.evaluate(() => document.activeElement?.id), 'texto');
  await pagina.keyboard.type('dos');
  await pagina.keyboard.press('Shift+Enter');
  await pagina.keyboard.type('líneas');
  assert.equal(await pagina.inputValue('#texto'), 'dos\nlíneas');
  await pagina.fill('#texto', '');
  // Hacia atrás desde el campo está lo último de la conversación.
  for (let i = 0; i < 6; i++) await pagina.keyboard.press('Shift+Tab');
  const enfocado = pagina.locator(':focus');
  assert.equal(await enfocado.innerText(), 'Quiero una cita');
  await pagina.keyboard.press('Enter');
  assert.match(await respuesta(), /¿Qué servicio/);
  assert.equal(await pagina.evaluate(() => document.activeElement?.id), 'texto');

  await pagina.getByRole('log', { name: 'Conversación' }).waitFor();
  await pagina.getByRole('textbox', { name: 'Tu mensaje' }).waitFor();
  const sinNombre = await pagina
    .locator('button')
    .evaluateAll((todos) => todos.filter((uno) => !uno.textContent?.trim()).length);
  assert.equal(sinNombre, 0);
  assert.match((await pagina.locator('.cliente').first().textContent()) ?? '', /^Tú: Quiero/);
});

test('los botones y los enlaces tienen al menos 44 px de alto en el móvil', async () => {
  const { pagina, decir } = await abrir(MOVIL);
  await decir(TODO);
  await decir('sí');
  await pagina.waitForTimeout(500);
  const bajos = await pagina
    .locator('button:visible')
    .evaluateAll((todos) =>
      todos
        .map((uno) => uno.getBoundingClientRect().height)
        .filter((alto) => Math.round(alto) < 44),
    );
  assert.deepEqual(bajos, []);
});

test('con movimiento reducido no se mueve nada', async () => {
  const { pagina, decir } = await abrir({ reducedMotion: 'reduce' });
  await pagina.evaluate(() => {
    const vistos: string[] = [];
    Object.assign(globalThis, { vistos });
    const mirar = () => {
      for (const una of document.getAnimations()) {
        // Un cambio de color al pasar por encima no es movimiento.
        if (!(una instanceof CSSTransition)) vistos.push(`${una.effect}`);
      }
      requestAnimationFrame(mirar);
    };
    mirar();
  });
  chat.camino.tarda = 300;
  await decir(TODO);
  await decir('sí');
  const vistos = await pagina.evaluate(
    () => (globalThis as unknown as { vistos: string[] }).vistos,
  );
  assert.deepEqual(vistos, []);
});

test('a quien ha subido a leer no se le mueve, y sabe que ha llegado la respuesta', async () => {
  const { pagina, escribir, decir } = await abrir(MOVIL);
  await decir('¿Qué servicios y precios hay?');
  await decir('¿Cuál es el horario?');
  chat.camino.tarda = 500;
  await escribir(TODO);
  await pagina.waitForTimeout(100);
  await pagina.locator('#mensajes').evaluate((lista) => {
    lista.scrollTop = 0;
  });
  await pagina.locator('.espera').waitFor({ state: 'detached' });
  assert.equal(await pagina.locator('#mensajes').evaluate((lista) => lista.scrollTop), 0);
  await quePuedaPulsar(pagina);
  await pagina.getByRole('button', { name: 'Ver la respuesta' }).click();
  assert.ok(await seVeEntero(pagina, '.principal'));
  assert.ok(await pagina.locator('#bajar').isHidden());
});

test('un mensaje demasiado largo no se corta ni se manda: se dice cuánto sobra', async () => {
  const { pagina, escribir } = await abrir();
  await escribir('a'.repeat(1012));
  assert.match(await pagina.locator('#aviso').innerText(), /Te pasas por 12 letras: caben 1000/);
  assert.equal((await pagina.inputValue('#texto')).length, 1012);
  assert.deepEqual(chat.recibidos, []);
  await escribir('   ');
  assert.match(await pagina.locator('#aviso').innerText(), /Escribe un mensaje/);
});

test('con una ficha de usted, la página tampoco tutea', async () => {
  const taller = leerFicha(FICHA);
  const ficha: Ficha = { ...taller, tono: { ...taller.tono, tratamiento: 'usted' } };
  await chat.cerrar();
  chat = await montarChat({ ficha });
  const { pagina, escribir, decir } = await abrir();
  await decir(TODO);
  await decir('sí');
  await pagina.click('#borrar');
  const textos = [await pagina.locator('dialog').innerText()];
  await pagina.keyboard.press('Escape');
  chat.olvidar();
  await decir('¿tenéis parking?');
  await chat.cerrar();
  await escribir('hola');
  await pagina.locator('.fallo').waitFor();
  textos.push(await pagina.locator('main').innerText());
  assert.doesNotMatch(textos.join('\n'), /\b(?:tu|te|tienes|Comprueba|vuelve|Apunta|Guarda)\b/);
  chat = await montarChat();
});

/** Toca donde está un botón y, sin mover el dedo, otra vez cuando ya ha llegado la respuesta. */
async function tocarDosVeces(pagina: Page, cual: Locator, veces = 2, cada = 0) {
  await quePuedaPulsar(pagina);
  await cual.scrollIntoViewIfNeeded();
  const caja = await cual.boundingBox();
  assert.ok(caja);
  const [x, y] = [caja.x + caja.width / 2, caja.y + caja.height / 2];
  const cuantas = await pagina.locator('.bot div.texto').count();
  await pagina.mouse.click(x, y);
  await pagina.locator('.bot div.texto').nth(cuantas).waitFor();
  for (let vez = 1; vez < veces; vez++) {
    await pagina.waitForTimeout(cada);
    await pagina.mouse.click(x, y);
  }
  await pagina.waitForTimeout(300);
  await pagina.locator('.espera').waitFor({ state: 'detached' });
}

/** Lo que hay ahora en el sitio donde se tocó: si no es el botón, la prueba no probaría nada. */
const debajoDe = (pagina: Page, letrero: string) =>
  pagina.evaluate(
    (cual) => [...document.querySelectorAll('button:enabled')].some((b) => b.textContent === cual),
    letrero,
  );

for (const [donde, opciones] of [
  ['un móvil', MOVIL],
  ['un ordenador', {}],
] as const) {
  test(`en ${donde}, el segundo toque sobre una hora no reserva`, async () => {
    // En cada sitio de la lista: alguno queda justo debajo de «Sí, resérvala».
    for (const cual of [0, 1, 4, 5]) {
      const { pagina, decir } = await abrir(opciones);
      await decir('Un pinchazo el martes 2 de febrero, soy Ana Ruiz, 600 000 001');
      await tocarDosVeces(pagina, pagina.locator('.horas button:enabled').nth(cual));
      assert.ok(await debajoDe(pagina, 'Sí, resérvala'));
      assert.equal(await pagina.locator('.cliente').count(), 2, 'solo sale la hora');
      assert.deepEqual(chat.cambios(), []);
    }
  });

  test(`en ${donde}, el segundo toque al elegir una cita no la cancela`, async () => {
    const { pagina, decir, pulsar } = await abrir(opciones);
    await decir(TODO);
    await pulsar('Sí, resérvala');
    await decir('Quiero otra cita para una puesta a punto el jueves a las 10:00');
    await pulsar('Sí, resérvala');
    for (const cual of [0, 1]) {
      await decir('quiero cancelar una cita');
      await tocarDosVeces(pagina, pagina.locator('.opciones button:enabled').nth(cual + 6));
      assert.ok(await debajoDe(pagina, 'Sí, cancélala'));
      await pulsar('No, déjala como está');
    }
    assert.deepEqual(
      chat.cambios().map((uno) => uno.split(' ')[0]),
      ['reservada', 'reservada'],
    );
  });
}

test('quien sigue tocando sin parar tampoco reserva; quien espera a leer, sí', async () => {
  const { pagina, decir, pulsar } = await abrir(MOVIL);
  await decir('Un pinchazo el martes 2 de febrero, soy Ana Ruiz, 600 000 001');
  await tocarDosVeces(pagina, pagina.locator('.horas button:enabled').nth(4), 8, 250);
  assert.deepEqual(chat.cambios(), []);
  assert.match(await pulsar('Sí, resérvala'), /^Cita reservada\./);
});

test('el teclado no espera: dice qué botón pulsa', async () => {
  const { pagina, decir, respuesta } = await abrir();
  await decir(TODO);
  await pagina.locator('.principal').focus();
  await pagina.keyboard.press('Enter');
  assert.match(await respuesta(), /^Cita reservada\./);
});

test('un doble toque en «Ver la respuesta» no pulsa lo que aparece debajo', async () => {
  const { pagina, decir, escribir } = await abrir(MOVIL);
  await decir('¿Qué servicios y precios hay?');
  await decir('¿Cuál es el horario?');
  chat.camino.tarda = 400;
  await escribir(TODO);
  await pagina.waitForTimeout(100);
  await pagina.locator('#mensajes').evaluate((lista) => {
    lista.scrollTop = 0;
  });
  const bajar = pagina.locator('#bajar');
  await bajar.waitFor();
  await pagina.waitForTimeout(800);
  const caja = await bajar.boundingBox();
  assert.ok(caja);
  // En todo el ancho del botón, por si alguno de los de abajo queda en un lado.
  await pagina.mouse.click(caja.x + 10, caja.y + 20);
  for (const x of [10, caja.width / 2, caja.width - 10]) {
    await pagina.mouse.click(caja.x + x, caja.y + 20);
  }
  await pagina.waitForTimeout(500);
  assert.equal(await pagina.locator('.cliente').count(), 3);
  assert.deepEqual(chat.cambios(), []);
});

test('un doble toque al cerrar la ventana de borrar no pulsa lo que tapaba', async () => {
  const { pagina, decir } = await abrir({ ...MOVIL, viewport: { width: 375, height: 600 } });
  // Una pila de botones a lo ancho, que queda detrás de la ventana.
  await decir('Quiero una cita');
  await pagina.click('#borrar');
  await quePuedaPulsar(pagina);
  const caja = await pagina.locator('#conservar').boundingBox();
  assert.ok(caja);
  const x = caja.x + 40;
  await pagina.mouse.click(x, caja.y + 20);
  for (const y of [-30, 0, 20, 45]) await pagina.mouse.click(x, caja.y + y);
  await pagina.waitForTimeout(300);
  assert.equal(await pagina.locator('.cliente').count(), 1);
});

test('con una cita ya reservada, la bienvenida sigue sirviendo y deja pedir otra', async () => {
  const { pagina, decir, pulsar } = await abrir(MOVIL);
  await decir(TODO);
  await pulsar('Sí, resérvala');
  await pagina.reload();
  assert.match(await pulsar('Servicios y precios'), /35\s€.*64,50/s);
  await quePuedaPulsar(pagina);
  await pagina.locator('.bienvenida button', { hasText: 'Quiero una cita' }).click();
  await pagina.locator('.opciones button:enabled', { hasText: 'Quiero otra cita' }).waitFor();
  assert.match(await pulsar('Quiero otra cita'), /¿Qué servicio/);
  assert.equal(chat.cambios().length, 1);
});
