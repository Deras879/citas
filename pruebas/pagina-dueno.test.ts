/// <reference lib="dom" />
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Browser, BrowserContextOptions, Page } from 'playwright-core';
import { type Agenda, abrirAgenda } from '../src/agenda.ts';
import { arrancarBot } from '../src/arranque.ts';
import { crearConversaciones } from '../src/conversacion.ts';
import { cerrarTodo } from '../src/procesos.ts';
import { abrirServidor } from '../src/servidor.ts';
import { taller } from './charla.ts';
import { abrirModeloFalso } from './modelo-falso.ts';
import { abrirNavegador } from './navegador.ts';

const CLAVE = 'clave de prueba';
/** Lunes 1 de febrero de 2027. A las 10:12 en Madrid el taller lleva un rato abierto. */
const LUNES = '2027-02-01';
const A_LAS_OCHO = Date.parse('2027-02-01T07:00:00Z');
const A_LAS_DIEZ_Y_DOCE = Date.parse('2027-02-01T09:12:00Z');
const NOMBRE_LARGO =
  'Maximiliano Fernández de Córdoba y Álvarez de Toledo Martínez-Bordiú de la Encin';
const SIN_ESPACIOS = 'Bartolomeisidorohermenegildowenceslaoestanislaofulgencio';

let navegador: Browser;
before(async () => {
  navegador = await abrirNavegador();
});
after(async () => {
  await navegador?.close();
  await cerrarTodo();
});

type Montaje = {
  url: string;
  agenda: Agenda;
  ponerseA: (instante: number) => void;
  cerrar: () => Promise<void>;
};

/** El servidor de verdad con su agenda, sin n8n: aquí las citas se apuntan directamente. */
async function montar(puerto = 0): Promise<Montaje> {
  let ahora = A_LAS_OCHO;
  const agenda = abrirAgenda({ ficha: taller, archivo: ':memory:', ahora: () => ahora });
  const servidor = await abrirServidor({
    ficha: taller,
    agenda,
    claveDueno: CLAVE,
    conversaciones: crearConversaciones({ ficha: taller, agenda, ahora: () => ahora }),
    webhook: 'http://127.0.0.1:1',
    esperaMs: 300,
    puerto,
  });
  return {
    url: servidor.url,
    agenda,
    ponerseA: (instante) => {
      ahora = instante;
    },
    cerrar: async () => {
      await servidor.cerrar();
      agenda.cerrar();
    },
  };
}

const reservar = (
  agenda: Agenda,
  hora: string,
  nombre = 'Ana Ruiz',
  fecha = LUNES,
  servicio = 'pinchazo',
) => agenda.reservar({ servicio, fecha, hora, nombre, telefono: '600000001' }).codigo;

async function abrirPagina(url: string, opciones: BrowserContextOptions = {}) {
  const contexto = await navegador.newContext({
    viewport: { width: 1280, height: 800 },
    ...opciones,
  });
  const pagina = await contexto.newPage();
  const errores: string[] = [];
  pagina.on('pageerror', (error) => errores.push(error.message));
  await pagina.goto(url);
  return { pagina, errores, cerrar: () => contexto.close() };
}

async function entrar(pagina: Page) {
  await pagina.fill('#clave', CLAVE);
  await pagina.press('#clave', 'Enter');
  await pagina.locator('main').waitFor();
}

/** Espera a que aparezca, sin tocar ni recargar la página. */
const verEn = (pagina: Page, donde: string, texto: string | RegExp) =>
  pagina.locator(donde).filter({ hasText: texto }).first().waitFor({ timeout: 5000 });

/** Los avisos acaban de cambiar de sitio: sus botones no se pueden pulsar hasta que se asientan. */
const quePuedaPulsar = (pagina: Page) =>
  pagina.locator('.asentando').first().waitFor({ state: 'detached' });

const pedir = (url: string, ruta: string, datos?: object, galleta = '') =>
  fetch(`${url}/api/dueno/${ruta}`, {
    ...(datos && { method: 'POST', body: JSON.stringify(datos) }),
    headers: { 'content-type': 'application/json', cookie: galleta },
  });

test('lo que se hace por el chat aparece en la página del dueño sin recargar', async () => {
  const falso = await abrirModeloFalso();
  const bot = await arrancarBot({
    ficha: taller,
    modelo: { url: falso.url, nombre: falso.nombre, esperaMs: 5000 },
    archivoAgenda: ':memory:',
    claveDueno: CLAVE,
    ahora: () => A_LAS_DIEZ_Y_DOCE,
  });
  const dueno = await abrirPagina(`${bot.url}/dueno`);
  const cliente = await abrirPagina(bot.url);
  try {
    await entrar(dueno.pagina);
    await verEn(dueno.pagina, '#cuando', 'No hay más citas');
    await dueno.pagina.evaluate(() => Object.assign(globalThis, { sinRecargar: true }));

    let respuestas = 0;
    const decir = async (mensaje: string) => {
      await cliente.pagina.fill('#texto', mensaje);
      await cliente.pagina.press('#texto', 'Enter');
      const burbuja = cliente.pagina.locator('.bot div.texto').nth(respuestas++);
      await burbuja.waitFor({ timeout: 20_000 });
      return (await burbuja.textContent()) ?? '';
    };

    await decir('Quiero cita para un pinchazo');
    await decir('hoy a las 11:00');
    await decir('Soy Ana Ruiz, 600 000 001');
    await verEn(dueno.pagina, '#cuando', 'No hay más citas');
    const codigo = (await decir('sí')).match(/Código: (\S{11})/)?.[1];
    assert.ok(codigo, 'el chat ha reservado');
    await verEn(dueno.pagina, '#hoy .cita', /11:00.*Ana Ruiz.*Arreglo de pinchazo.*600 000 001/s);
    await verEn(dueno.pagina, '#siguiente', /en 48 min.*11:00.*Ana Ruiz/s);
    await verEn(dueno.pagina, '.cambio.reservada', 'Ana Ruiz');

    await decir(`mueve la cita ${codigo} a las 17:00`);
    assert.match(await decir('sí'), /^Cita movida/);
    await verEn(dueno.pagina, '#hoy .cita', /17:00.*Ana Ruiz/s);
    await verEn(dueno.pagina, '.cambio.movida', /11:00.*17:00/s);

    await decir(`cancela la cita ${codigo}`);
    assert.match(await decir('sí'), /^Cita cancelada/);
    await verEn(dueno.pagina, '.cambio.cancelada', 'Ana Ruiz');
    await dueno.pagina.locator('#hoy .cita').waitFor({ state: 'detached' });

    await decir('¿Alquiláis bicis?');
    assert.match(await decir('ana@correo.example'), /^Aviso guardado/);
    await verEn(dueno.pagina, '.aviso', /¿Alquiláis bicis\?.*ana@correo\.example/s);
    await verEn(dueno.pagina, '#llamada', /1\s+aviso sin atender/);
    await dueno.pagina.click('.charla summary');
    await verEn(dueno.pagina, '.frases .cliente', '¿Alquiláis bicis?');

    assert.ok(await dueno.pagina.evaluate(() => 'sinRecargar' in globalThis));
    assert.deepEqual([...dueno.errores, ...cliente.errores], []);
  } finally {
    await dueno.cerrar();
    await cliente.cerrar();
    await bot.parar();
    await falso.cerrar();
  }
});

test('sin la clave no se ve ningún dato, tampoco llamando al servidor', async () => {
  const { url, agenda, cerrar } = await montar();
  try {
    reservar(agenda, '11:00');
    agenda.dejarAviso({ contacto: '600000002', motivo: 'Una duda' });
    const DATOS = /Ana|600000|Una duda/;
    const aviso = { id: 1, version: 1, atendido: true };
    for (const galleta of ['', 'dueno=', 'dueno=inventada', `dueno=${encodeURI(CLAVE)}`]) {
      for (const [ruta, datos] of [
        ['eventos'],
        ['atender', aviso],
        ['salir', {}],
        ['citas'],
        [''],
      ] as [string, object?][]) {
        const respuesta = await pedir(url, ruta, datos, galleta);
        assert.equal(respuesta.status, 401, `${ruta} con ${galleta}`);
        assert.doesNotMatch(await respuesta.text(), DATOS);
      }
      assert.deepEqual(await (await pedir(url, 'sesion', undefined, galleta)).json(), {
        abierta: false,
      });
    }
    assert.doesNotMatch(await (await fetch(`${url}/dueno`)).text(), DATOS);
    assert.equal(agenda.panel().pendientes.length, 1, 'nadie lo ha marcado');

    const { pagina, cerrar: cerrarPagina } = await abrirPagina(`${url}/dueno`);
    await pagina.fill('#clave', 'otra clave');
    await pagina.press('#clave', 'Enter');
    await verEn(pagina, '#pega', 'Esa no es la clave');
    assert.equal(await pagina.inputValue('#clave'), 'otra clave', 'no hay que volver a escribirla');
    assert.ok(await pagina.locator('main').isHidden());
    assert.doesNotMatch(await pagina.content(), DATOS);
    await cerrarPagina();
  } finally {
    await cerrar();
  }
});

test('al salir se olvida todo, y la sesión deja de valer también en lo que estaba abierto', async () => {
  const { url, agenda, cerrar } = await montar();
  try {
    reservar(agenda, '11:00');
    const buena = await pedir(url, 'entrar', { clave: ` ${CLAVE} ` });
    const cabecera = buena.headers.get('set-cookie') ?? '';
    assert.match(cabecera, /HttpOnly; SameSite=Strict/);
    const galleta = cabecera.split(';')[0] ?? '';
    const abierto = await pedir(url, 'eventos', undefined, galleta);
    assert.equal(abierto.status, 200);
    // Otra web no puede escribir aquí aunque el navegador mande la galleta.
    const deOtraWeb = await fetch(`${url}/api/dueno/salir`, {
      method: 'POST',
      headers: { cookie: galleta },
    });
    assert.equal(deOtraWeb.status, 415);
    assert.equal((await pedir(url, 'salir', {}, galleta)).status, 200);
    assert.match(await abierto.text(), /Ana Ruiz/, 'lo abierto se ha cerrado');
    assert.equal((await pedir(url, 'eventos', undefined, galleta)).status, 401);

    const { pagina, cerrar: cerrarPagina } = await abrirPagina(`${url}/dueno`);
    await entrar(pagina);
    await verEn(pagina, '#hoy .cita', 'Ana Ruiz');
    await pagina.reload();
    await verEn(pagina, '#hoy .cita', 'Ana Ruiz');
    await pagina.click('#salir');
    await pagina.locator('#clave').waitFor();
    assert.doesNotMatch(await pagina.content(), /Ana|600 ?000/);
    await cerrarPagina();
  } finally {
    await cerrar();
  }
});

test('probar claves sin parar se frena', async () => {
  const { url, cerrar } = await montar();
  try {
    const estados: number[] = [];
    for (let i = 0; i < 12; i++) {
      estados.push((await pedir(url, 'entrar', { clave: `mala ${i}` })).status);
    }
    assert.deepEqual(estados, [...Array(10).fill(401), 429, 429]);
    assert.equal((await pedir(url, 'entrar', { clave: CLAVE })).status, 429);
  } finally {
    await cerrar();
  }
});

test('un día vacío, uno lleno, un nombre muy largo y un aviso largo caben a 375, 768 y 1280', async () => {
  const vacio = await montar();
  const lleno = await montar();
  const { horas } = lleno.agenda.horasLibres('pinchazo', LUNES);
  const alternas = horas.filter((_, i) => i % 2 === 0);
  // El nombre largo, también en la siguiente cita.
  for (const [i, hora] of horas.entries()) {
    const nombre = [NOMBRE_LARGO, SIN_ESPACIOS, 'Ona Prat'][i % 3] as string;
    if (!lleno.agenda.pega('pinchazo', { fecha: LUNES, hora })) {
      reservar(lleno.agenda, hora, nombre);
    }
  }
  assert.ok(lleno.agenda.panel().citas.length >= alternas.length - 2);
  lleno.agenda.dejarAviso({
    nombre: NOMBRE_LARGO,
    contacto: `600000002, ${'correo.larguisimo.'.repeat(4)}@correo.example`,
    motivo: `${'La rueda hace un ruido muy raro al subir cuestas. '.repeat(30)}${'a'.repeat(200)}`,
    frases: [{ quien: 'cliente', texto: 'b'.repeat(500) }],
    conversacion: 'una',
  });
  lleno.ponerseA(A_LAS_DIEZ_Y_DOCE);
  try {
    for (const [width, height] of [
      [375, 740],
      [768, 1024],
      [1280, 800],
    ] as const) {
      for (const montaje of [vacio, lleno]) {
        const que = `${montaje === vacio ? 'vacío' : 'lleno'} a ${width}`;
        const abierta = await abrirPagina(`${montaje.url}/dueno`, { viewport: { width, height } });
        const { pagina } = abierta;
        await entrar(pagina);
        const enPantalla = async (cual: string) => {
          const caja = await pagina.locator(cual).boundingBox();
          assert.ok(caja && caja.y >= 0 && caja.y + caja.height <= height, `${cual}, ${que}`);
        };
        // De un vistazo, sin bajar: cuál es la siguiente y si hay avisos.
        await pagina.waitForFunction(() => document.getAnimations().length === 0);
        await enPantalla('#cuando');
        await enPantalla('#llamada');
        if (montaje === lleno) {
          await enPantalla('#siguiente .hora');
          await enPantalla('#siguiente .quien');
          await verEn(pagina, '#llamada', /1\s+aviso sin atender/);
          assert.ok(await pagina.locator('.aviso .leer').isVisible(), 'el motivo está cortado');
          await pagina.click('.aviso .leer');
          await pagina.click('.aviso .charla summary');
        } else {
          await verEn(pagina, '#cuando', 'No hay más citas');
          await verEn(pagina, '#hoy .vacio', 'Hoy no hay ninguna cita');
          await verEn(pagina, '#llamada', 'Ningún aviso sin atender');
        }
        assert.deepEqual(await seSalen(pagina), [], que);
        await pagina.click('#ver-semana');
        assert.equal(await pagina.locator('#semana > .dia').count(), 7);
        assert.deepEqual(await seSalen(pagina), [], `semana, ${que}`);
        assert.deepEqual(abierta.errores, []);
        await abierta.cerrar();
      }
    }
  } finally {
    await vacio.cerrar();
    await lleno.cerrar();
  }
});

/** Lo que se ve fuera de la pantalla por un lado, o con texto más ancho que su caja. */
const seSalen = (pagina: Page) =>
  pagina.evaluate(async () => {
    await Promise.all(document.getAnimations().map((una) => una.finished.catch(() => {})));
    const ancho = document.documentElement.clientWidth;
    return [...document.querySelectorAll('header *, main *')]
      .filter((uno) => !uno.closest('svg, .solo-lector, [data-resto]') && uno.checkVisibility())
      .filter((uno) => {
        const { left, right } = uno.getBoundingClientRect();
        const cortado = uno.scrollWidth > uno.clientWidth + 1 && uno.clientWidth > 0;
        return left < 0 || right > ancho + 0.5 || cortado;
      })
      .map((uno) => `${uno.tagName}.${uno.className}#${uno.id}`);
  });

test('la semana enseña cada día con su servicio, hora, nombre y teléfono, y se puede avanzar', async () => {
  const { url, agenda, cerrar } = await montar();
  try {
    reservar(agenda, '10:00', 'Leo Mora', '2027-02-03', 'frenos');
    reservar(agenda, '12:00', 'Pau Riera', '2027-02-09');
    const { pagina, cerrar: cerrarPagina } = await abrirPagina(`${url}/dueno`);
    await entrar(pagina);
    await verEn(pagina, '#cuando', 'el miércoles, 3 de febrero');
    await pagina.click('#ver-semana');
    await verEn(
      pagina,
      '#semana .dia',
      /Miércoles, 3 de febrero.*10:00.*Leo Mora.*Cambio de pastillas de freno.*600 000 001/s,
    );
    await verEn(pagina, '#semana .dia', /Domingo, 7 de febrero.*Cerrado/s);
    await pagina.click('#despues');
    await verEn(pagina, '#titulo-agenda', 'Del 8 al 14 de febrero');
    await verEn(pagina, '#semana .dia', /Martes, 9 de febrero.*Pau Riera/s);

    // El día que se cierra a mano sigue cerrado cuando llega algo nuevo.
    await pagina.click('#semana summary');
    reservar(agenda, '17:00', 'Eva Cano', '2027-02-09');
    await verEn(pagina, '.dia-resumen', '2 citas');
    assert.equal(await pagina.locator('#semana details').getAttribute('open'), null);
    await cerrarPagina();
  } finally {
    await cerrar();
  }
});

test('con el teclado se entra, se cambia de vista y se atiende un aviso, y se puede deshacer', async () => {
  const { url, agenda, cerrar } = await montar();
  try {
    agenda.dejarAviso({ nombre: 'Clara Soto', contacto: '600000009', motivo: 'Una duda' });
    const { pagina, cerrar: cerrarPagina } = await abrirPagina(`${url}/dueno`);
    const enfocado = () => pagina.evaluate(() => document.activeElement?.id);
    await pagina.locator('#clave').waitFor();
    assert.equal(await enfocado(), 'clave');
    await pagina.keyboard.type(CLAVE);
    await pagina.keyboard.press('Enter');
    await pagina.locator('main').waitFor();

    const irA = async (cual: string) => {
      for (let i = 0; i < 40; i++) {
        await pagina.keyboard.press('Tab');
        if (await pagina.evaluate((c) => document.activeElement?.matches(c), cual)) {
          const contorno = await pagina.evaluate(
            () => getComputedStyle(document.activeElement as Element).outlineStyle,
          );
          assert.equal(contorno, 'solid', `se ve el foco en ${cual}`);
          return;
        }
      }
      assert.fail(`no se llega a ${cual} con el tabulador`);
    };
    await irA('#llamada');
    await pagina.keyboard.press('Enter');
    assert.equal(await enfocado(), 'titulo-avisos');
    await pagina.locator('#cuando').focus();
    await irA('#ver-semana');
    await pagina.keyboard.press('Space');
    await pagina.locator('#semana').waitFor();
    await irA('.aviso .atender');
    await pagina.keyboard.press('Enter');
    await verEn(pagina, '#hecho', 'El aviso de Clara Soto está atendido.');
    assert.equal(await enfocado(), 'hecho');
    await verEn(pagina, '#llamada', 'Ningún aviso sin atender');
    assert.equal(agenda.panel().pendientes.length, 0);

    await irA('#deshacer');
    await pagina.keyboard.press('Enter');
    await verEn(pagina, '.aviso', 'Clara Soto');
    assert.equal(agenda.panel().pendientes.length, 1);
    await cerrarPagina();
  } finally {
    await cerrar();
  }
});

test('un aviso atendido vuelve a estar pendiente si el cliente escribe otra vez', async () => {
  const { url, agenda, cerrar } = await montar();
  try {
    const deja = (motivo: string) =>
      agenda.dejarAviso({ nombre: 'Pía Mora', contacto: '600000009', motivo, conversacion: 'pia' });
    deja('¿Hacéis ruedas a medida?');
    const { pagina, cerrar: cerrarPagina } = await abrirPagina(`${url}/dueno`);
    await entrar(pagina);
    await pagina.click('.aviso .atender');
    await verEn(pagina, '#hecho', 'está atendido');
    deja('Y me corre prisa');
    await verEn(pagina, '.aviso', /ha vuelto a escribir.*ruedas a medida.*corre prisa/s);
    assert.ok(await pagina.locator('#hecho').isHidden(), 'ya no dice que está atendido');

    // Lo que añade mientras el dueño pulsa no se da por leído.
    await pagina.route('**/atender', async (ruta) => {
      deja('Otra cosa más');
      await ruta.continue();
    });
    await quePuedaPulsar(pagina);
    await pagina.click('.aviso .atender');
    await verEn(pagina, '.aviso .fallo', 'acaba de añadir algo');
    await verEn(pagina, '.aviso', 'Otra cosa más');
    assert.equal(agenda.panel().pendientes.length, 1);
    await cerrarPagina();
  } finally {
    await cerrar();
  }
});

test('con movimiento reducido no se mueve nada', async () => {
  const { url, agenda, cerrar } = await montar();
  try {
    reservar(agenda, '11:00');
    const { pagina, cerrar: cerrarPagina } = await abrirPagina(`${url}/dueno`, {
      reducedMotion: 'reduce',
    });
    await pagina.evaluate(() => {
      const movimientos: string[] = [];
      Object.assign(globalThis, { movimientos });
      const mirar = () => {
        for (const una of document.getAnimations()) {
          movimientos.push((una.effect as KeyframeEffect).target?.className.toString() ?? '');
        }
        requestAnimationFrame(mirar);
      };
      mirar();
    });
    await entrar(pagina);
    const codigo = reservar(agenda, '12:00', 'Leo Mora');
    await verEn(pagina, '#hoy .cita', 'Leo Mora');
    agenda.cancelar({ codigo, conversacion: 'una' });
    await verEn(pagina, '.cambio', 'Cita cancelada');
    await pagina.click('#ver-semana');
    await pagina.click('#despues');
    await pagina.click('#ver-hoy');
    await pagina.waitForTimeout(200);
    const movimientos = await pagina.evaluate(
      () => (globalThis as unknown as { movimientos: string[] }).movimientos,
    );
    assert.deepEqual(movimientos, []);
    await cerrarPagina();
  } finally {
    await cerrar();
  }
});

test('lo que escribe un cliente se enseña como texto', async () => {
  const { url, agenda, cerrar } = await montar();
  try {
    const trampa = '<img src=x onerror="document.title=1">';
    reservar(agenda, '11:00', trampa);
    agenda.dejarAviso({
      nombre: trampa,
      contacto: 'javascript:alert(1)',
      motivo: trampa,
      frases: [{ quien: 'cliente', texto: trampa }],
    });
    const { pagina, cerrar: cerrarPagina } = await abrirPagina(`${url}/dueno`);
    await entrar(pagina);
    await verEn(pagina, '#hoy .nombre', trampa);
    assert.equal(await pagina.locator('main img, #siguiente img').count(), 0);
    assert.equal(await pagina.locator('a[href^="javascript"]').count(), 0);
    await cerrarPagina();
  } finally {
    await cerrar();
  }
});

test('si se pierde la conexión lo dice, conserva lo que había y vuelve a pedir la clave', async () => {
  const primero = await montar();
  const puerto = Number(new URL(primero.url).port);
  reservar(primero.agenda, '11:00');
  const { pagina, cerrar: cerrarPagina } = await abrirPagina(`${primero.url}/dueno`);
  await entrar(pagina);
  await verEn(pagina, '#conexion', 'En directo');
  await primero.cerrar();
  await verEn(pagina, '#conexion', 'Sin conexión. Esto es lo que había a las 08:00');
  assert.ok(await pagina.locator('#hoy .cita').isVisible());

  const segundo = await montar(puerto);
  try {
    await verEn(pagina, '#pega', 'La sesión se ha cerrado');
    await entrar(pagina);
    await verEn(pagina, '#hoy .vacio', 'Hoy no hay ninguna cita');
  } finally {
    await cerrarPagina();
    await segundo.cerrar();
  }
});

test('con un aviso recién llegado se abre su conversación, pero todavía no se atiende ni se llama', async () => {
  const { url, agenda, cerrar } = await montar();
  try {
    const { pagina, cerrar: cerrarPagina } = await abrirPagina('about:blank', {
      reducedMotion: 'reduce',
    });
    // Con el reloj parado, los avisos no terminan de asentarse hasta que se diga.
    await pagina.clock.install({ time: A_LAS_OCHO });
    await pagina.goto(`${url}/dueno`);
    await entrar(pagina);
    await verEn(pagina, '#llamada', 'Ningún aviso sin atender');
    await pagina.clock.pauseAt((await pagina.evaluate(() => Date.now())) + 1000);
    const frases = [{ quien: 'cliente' as const, texto: '¿Alquiláis bicis?' }];
    agenda.dejarAviso({ contacto: '600000009', motivo: 'Una duda', frases });
    await verEn(pagina, '.aviso', 'Una duda');
    assert.equal(await pagina.locator('#avisos.asentando').count(), 1);

    await pagina.click('.aviso .charla summary');
    await verEn(pagina, '.frases .cliente', '¿Alquiláis bicis?');
    await pagina.click('.aviso .charla summary');
    await pagina.locator('.frases .cliente').waitFor({ state: 'hidden' });

    // Lo que no se deshace con otro toque espera, y se ve que espera.
    for (const cual of ['.aviso .atender', '.aviso .telefono']) {
      const opacidad = await pagina
        .locator(cual)
        .evaluate((elemento) => getComputedStyle(elemento).opacity);
      assert.equal(opacidad, '0.6', cual);
    }
    await pagina.click('.aviso .atender');
    assert.equal(agenda.panel().pendientes.length, 1);
    await pagina.clock.runFor(800);
    await pagina.click('.aviso .atender');
    await verEn(pagina, '#hecho', 'está atendido');
    assert.equal(agenda.panel().pendientes.length, 0);
    await cerrarPagina();
  } finally {
    await cerrar();
  }
});

test('un doble toque en «Marcar como atendido» no atiende también el aviso siguiente', async () => {
  for (const viewport of [
    { width: 375, height: 740 },
    { width: 1280, height: 800 },
  ]) {
    const { url, agenda, cerrar } = await montar();
    try {
      for (const nombre of ['Ana Ruiz', 'Leo Mora', 'Eva Sanz', 'Pau Font']) {
        agenda.dejarAviso({ nombre, contacto: '600000001', motivo: 'Una duda' });
      }
      const { pagina, cerrar: cerrarPagina } = await abrirPagina(`${url}/dueno`, { viewport });
      await entrar(pagina);
      // Con el mensaje de «está atendido» ya puesto, cada aviso ocupa justo el sitio del anterior.
      for (const quedan of [3, 2]) {
        const boton = pagina.locator('.aviso .atender').first();
        await pagina.waitForTimeout(1200);
        await boton.scrollIntoViewIfNeeded();
        const caja = await boton.boundingBox();
        assert.ok(caja);
        const [x, y] = [caja.x + caja.width / 2, caja.y + caja.height / 2];
        await pagina.mouse.click(x, y);
        await verEn(pagina, '#titulo-avisos', new RegExp(`: ${quedan}$`));
        for (let vez = 0; vez < 4; vez++) {
          await pagina.waitForTimeout(120);
          await pagina.mouse.click(x, y);
        }
        await pagina.waitForTimeout(300);
        assert.equal(agenda.panel().pendientes.length, quedan);
      }
      await cerrarPagina();
    } finally {
      await cerrar();
    }
  }
});
