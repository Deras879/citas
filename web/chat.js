import { conContactos, escribirRespuesta } from './burbujas.js';
import { hacer, mover } from './listas.js';
import {
  alCambiarFuera,
  borrarConversacion,
  cambiarConversacion,
  leerConversacion,
} from './memoria.js';
import { frenarToques } from './toques.js';

const parte = (cual) => document.querySelector(cual);
const mensajes = parte('#mensajes');
// Con teclado también hay que poder subir a leer.
mensajes.tabIndex = 0;
const bienvenida = parte('.bienvenida');
const aviso = parte('#aviso');
const formulario = parte('#formulario');
const campo = parte('#texto');
const botonEnviar = parte('#formulario [type=submit]');
const botonBajar = parte('#bajar');
const botonBorrar = parte('#borrar');
const confirmar = parte('#confirmar');
const ruedaDelTaller = parte('header .rueda');

/** El campo y «Enviar» no se mueven de sitio: esos se pueden usar siempre. */
const frenar = frenarToques(mensajes, botonBajar, confirmar);

const { trato, maximo } = document.body.dataset;
const MAXIMO = Number(maximo);
const segun = (deTu, deUsted) => (trato === 'usted' ? deUsted : deTu);

// Por encima de lo que tarda el servidor en rendirse: solo salta si el servidor tampoco contesta.
const ESPERA_MAXIMA_MS = 90_000;
/** Un mensaje a medias de hace más que esto no se reenvía solo: quizá ya no quiera decirlo. */
const SE_REENVIA_MS = 120_000;
const UN_RATO_MS = 60 * 60_000;
/** Lo que se lee mientras el bot piensa, según los segundos que lleve. */
const ESPERAS = [
  [
    30,
    `Sigo en ello. Si no lo consigo, ${segun('te', 'se')} lo diré y ${segun('podrás', 'podrá')} reintentarlo.`,
  ],
  [8, 'Está tardando más de lo normal. Sigo en ello.'],
  [0, 'Un momento…'],
];

const conRaton = matchMedia('(hover: hover)');
const codigosDe = (texto) => texto.match(/\b[2-9A-Z]{5}-[2-9A-Z]{5}\b/g) ?? [];
const pendiente = () => leerConversacion().mensajes.find(({ estado }) => estado === 'espera');

/* --- Lo que se ve --- */

/** El mensaje que se dejó a la vista, a qué altura, y si quien lee no se ha movido de ahí. */
let mirada = bienvenida;
let altura = 0;
let seguia = true;

/** Cada cosa pintada, por su clave. */
const pintadas = new Map();
/** «Hasta aquí, lo hablado el lunes»: detrás de qué mensaje va. */
let separador;

/** Lo que hay que pintar, en orden. La espera y el fallo van detrás del mensaje al que tocan. */
function enOrden({ mensajes: todos }) {
  return todos.flatMap((uno, i) => {
    const suyo = [{ clave: uno.id, clase: uno.de, uno, activa: i === todos.length - 1 }];
    if (uno.estado === 'espera') suyo.push({ clave: `${uno.id} espera`, clase: 'espera', uno });
    if (uno.estado === 'fallo') suyo.push({ clave: `${uno.id} fallo`, clase: 'fallo', uno });
    if (separador?.tras === uno.id)
      suyo.push({ clave: 'separador', clase: 'nota', uno: separador });
    return suyo;
  });
}

/** Una burbuja que dice de quién es también a quien no ve de qué lado está. */
function burbuja(clase, contenido) {
  const caja = hacer('div', `mensaje ${clase}`);
  const quien = clase.startsWith('cliente') ? segun('Tú', 'Usted') : 'Asistente';
  caja.append(hacer('span', 'solo-lector', `${quien}: `), contenido);
  return caja;
}

const CREAR = {
  cliente: ({ texto }) => burbuja('cliente', hacer('p', 'texto', texto)),
  bot: ({ texto, opciones }) => burbuja('bot', escribirRespuesta(texto, opciones, pulsarOpcion)),
  nota: ({ texto }) => hacer('p', 'nota', texto),
  espera() {
    const rueda = new Image(28, 28);
    rueda.src = '/rueda.svg';
    rueda.alt = '';
    rueda.className = 'rueda';
    const caja = burbuja('bot espera', rueda);
    // La cuenta se ve, pero leerla cada segundo en voz alta no dejaría oír nada más.
    const cuenta = hacer('span', 'cuenta');
    cuenta.setAttribute('aria-hidden', 'true');
    caja.append(hacer('span', 'que-hace'), cuenta);
    return caja;
  },
  fallo({ id, error }) {
    const texto = hacer('p', 'texto');
    texto.append(...conContactos(error));
    const caja = burbuja('bot fallo', texto);
    const reintentar = hacer('button', '', 'Reintentar');
    reintentar.type = 'button';
    reintentar.addEventListener('click', () => {
      if (!reenviar(id)) return;
      seguirEscribiendo(reintentar);
    });
    caja.append(reintentar);
    return caja;
  },
};

function actualizar(elemento, { clase, uno, activa }) {
  if (clase === 'bot') {
    // Los de respuestas anteriores se quedan como texto: pulsarlos ya no contestaría a esa pregunta.
    for (const boton of elemento.querySelectorAll('.opciones button')) boton.disabled = !activa;
  }
  if (clase === 'cliente' && uno.estado === 'dejado' && !elemento.querySelector('.sin-respuesta')) {
    elemento.append(hacer('span', 'sin-respuesta', 'Sin respuesta'));
  }
  if (clase === 'cliente' && uno.estado !== 'dejado') {
    elemento.querySelector('.sin-respuesta')?.remove();
  }
  if (clase === 'espera') contarEspera(elemento, uno);
}

function contarEspera(elemento, { cuando }) {
  const segundos = Math.max(0, Math.floor((Date.now() - cuando) / 1000));
  const texto = ESPERAS.find(([desde]) => segundos >= desde)[1];
  const queHace = elemento.querySelector('.que-hace');
  if (queHace.textContent !== texto) {
    queHace.textContent = texto;
    // Al ocupar otra línea no debe quedar por debajo del borde.
    if (elemento === mirada && seguia) mirar(elemento);
  }
  elemento.querySelector('.cuenta').textContent = segundos >= 8 ? `${segundos} s` : '';
}

/** Pone en la página lo que ha cambiado, sin tocar lo que ya estaba. */
function pintar({ alAbrir = false, siempreAbajo = false } = {}) {
  const conversacion = leerConversacion();
  const lista = enOrden(conversacion);
  const siguiendo = siempreAbajo || alAbrir || vaAlDia();
  const claves = new Set(lista.map(({ clave }) => clave));
  for (const [clave, elemento] of pintadas) {
    if (claves.has(clave)) continue;
    elemento.remove();
    pintadas.delete(clave);
  }

  const nuevas = [];
  let anterior = bienvenida;
  for (const cosa of lista) {
    let elemento = pintadas.get(cosa.clave);
    if (!elemento) {
      elemento = CREAR[cosa.clase](cosa.uno);
      pintadas.set(cosa.clave, elemento);
      nuevas.push(elemento);
    }
    actualizar(elemento, cosa);
    if (anterior.nextElementSibling !== elemento) anterior.after(elemento);
    anterior = elemento;
  }

  const esperando = lista.some(({ clase }) => clase === 'espera');
  botonEnviar.toggleAttribute('aria-busy', false);
  if (esperando) botonEnviar.setAttribute('aria-busy', 'true');
  botonEnviar.firstElementChild.textContent = esperando ? 'Enviando' : 'Enviar';
  if (!esperando) decir('');
  botonBorrar.hidden = !lista.length;

  if (!nuevas.length) return;
  if (siguiendo) {
    mirar(anterior);
    if (!alAbrir) frenar();
  } else botonBajar.hidden = false;
  for (const [i, elemento] of (alAbrir ? nuevas.slice(-6) : nuevas).entries()) {
    const desde = elemento.classList.contains('cliente') ? 'right bottom' : 'left bottom';
    elemento.style.transformOrigin = desde;
    mover(elemento, [{ opacity: 0, transform: 'translateY(8px) scale(0.96)' }, {}], {
      duration: 260,
      delay: alAbrir ? 40 * i : 0,
    });
  }
}

/* --- Qué parte de la conversación se tiene a la vista --- */

/** Si está en lo último, o donde se le dejó. Quien ha subido a leer no quiere que se le mueva. */
const vaAlDia = () =>
  Math.abs(mensajes.scrollTop - altura) < 4 ||
  mensajes.scrollHeight - mensajes.clientHeight - mensajes.scrollTop < 40;

/**
 * Baja hasta el mensaje. Si no cabe entero, deja a la vista su principio, salvo que acabe
 * preguntando algo: entonces se ve el final, para que se sepa que falta contestar.
 */
function mirar(cual) {
  mirada = cual;
  const pregunta =
    /¿[^\n]*$/.test(
      cual.querySelector('.texto > .parrafo:last-of-type')?.textContent.trim() ?? '',
    ) ||
    (cual !== bienvenida && cual.querySelector('.opciones button:enabled'));
  const antes = mensajes.scrollTop;
  mensajes.scrollTop = pregunta ? mensajes.scrollHeight : cual.offsetTop - 16;
  altura = mensajes.scrollTop;
  if (Math.abs(altura - antes) > 1) frenar();
  botonBajar.hidden = true;
}

// El teclado del móvil o el aviso encogen la lista y taparían lo último.
new ResizeObserver(() => {
  if (seguia && mirada.isConnected) mirar(mirada);
}).observe(mensajes);
mensajes.addEventListener(
  'scroll',
  () => {
    seguia = vaAlDia();
    if (seguia) botonBajar.hidden = true;
  },
  { passive: true },
);
botonBajar.addEventListener('click', () => {
  mirar([...pintadas.values()].at(-1) ?? bienvenida);
  mensajes.focus({ preventScroll: true });
});

// En iOS el teclado tapa la página en vez de encogerla.
const { visualViewport: ventana } = globalThis;
function ajustarAlTeclado() {
  if (ventana.scale > 1.01) return;
  const { style } = document.documentElement;
  style.setProperty('--alto', `${ventana.height}px`);
  style.setProperty('--arriba', `${ventana.offsetTop}px`);
}
if (ventana) {
  ventana.addEventListener('resize', ajustarAlTeclado);
  ventana.addEventListener('scroll', ajustarAlTeclado);
}

setInterval(() => {
  const uno = pendiente();
  const elemento = uno && pintadas.get(`${uno.id} espera`);
  if (elemento) contarEspera(elemento, uno);
}, 1000);

/* --- Mandar y recibir --- */

const enMarcha = new Set();

async function pedir({ sesion, mensajes: todos }, { id, texto }) {
  try {
    const respuesta = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sesion,
        mensaje: texto,
        id,
        seguida: todos.some(({ de }) => de === 'bot'),
        sinRespuesta: todos
          .filter(({ estado }) => estado === 'dejado')
          .map((uno) => uno.id)
          .slice(-20),
      }),
      signal: AbortSignal.timeout(ESPERA_MAXIMA_MS),
    });
    const datos = await respuesta.json();
    return respuesta.ok ? datos : { error: datos.error };
  } catch {
    return {
      error: `No hay conexión con el chat. ${segun('Comprueba tu', 'Compruebe su')} red y ${segun('vuelve', 'vuelva')} a probar: ${segun('tu', 'su')} mensaje sigue aquí.`,
    };
  }
}

const OLVIDO = `He perdido el hilo de lo que hablábamos, así que lo que estuviera a medias hay que volver a pedirlo. Las citas que ya ${segun('tienes', 'tiene')} reservadas siguen en pie.`;

/** Pone una respuesta detrás de su mensaje, si no la había puesto ya otra pestaña. */
function anotar(todos, id, texto, opciones, nota) {
  const suyo = todos.findIndex((uno) => uno.id === id);
  const clave = `${id} respuesta`;
  if (suyo < 0) return;
  todos[suyo].estado = 'contestado';
  if (todos.some((uno) => uno.id === clave)) return;
  const nuevas = [{ id: clave, de: 'bot', texto, opciones }];
  if (nota) nuevas.unshift({ id: `${id} nota`, de: 'nota', texto: nota });
  todos.splice(suyo + 1, 0, ...nuevas);
}

/** Pide la respuesta al mensaje que esté esperando. Repetirlo no hace nada dos veces. */
async function atender() {
  const uno = pendiente();
  if (!uno || enMarcha.has(uno.id)) return;
  const conversacion = structuredClone(leerConversacion());
  const { sesion } = conversacion;
  if (Date.now() - uno.cuando > SE_REENVIA_MS) {
    dejarEnFallo(sesion, uno.id, 'La página se cerró antes de que llegara la respuesta.');
    return;
  }
  enMarcha.add(uno.id);
  const datos = await pedir(conversacion, uno);
  enMarcha.delete(uno.id);
  if (!datos.respuesta) {
    dejarEnFallo(sesion, uno.id, datos.error ?? 'No ha llegado la respuesta.');
    return;
  }
  cambiarConversacion(({ mensajes: todos }) => {
    for (const { id, respuesta } of datos.atrasadas ?? []) anotar(todos, id, respuesta, []);
    anotar(todos, uno.id, datos.respuesta, datos.opciones, datos.olvidada && OLVIDO);
  }, sesion);
  pintar();
  if (/^Cita reservada\./.test(datos.respuesta)) {
    mover(ruedaDelTaller, [{ rotate: '-1turn' }, {}], { duration: 900 });
  }
}

function dejarEnFallo(sesion, id, error) {
  cambiarConversacion(({ mensajes: todos }) => {
    const uno = todos.find((otro) => otro.id === id);
    if (uno?.estado === 'espera') Object.assign(uno, { estado: 'fallo', error });
  }, sesion);
  pintar();
  const caja = pintadas.get(`${id} fallo`);
  if (caja) {
    mover(caja, [{}, { translate: '-6px' }, { translate: '6px' }, { translate: '-6px' }, {}], {
      duration: 320,
      delay: 200,
    });
  }
}

function decir(texto) {
  if (aviso.textContent !== texto) aviso.textContent = texto;
}

/** Vuelve a pedir la respuesta con el mismo identificador: si ya se atendió, llega la de entonces. */
function reenviar(id) {
  if (pendiente()) return false;
  cambiarConversacion(({ mensajes: todos }) => {
    const uno = todos.find((otro) => otro.id === id);
    if (uno?.estado === 'fallo') {
      uno.estado = 'espera';
      uno.cuando = Date.now();
    }
  });
  pintar({ siempreAbajo: true });
  atender();
  return true;
}

function enviar(texto) {
  if (pendiente()) {
    decir(`${segun('Espera', 'Espere')} a la respuesta para enviar el siguiente mensaje.`);
    return false;
  }
  const ultimo = leerConversacion().mensajes.at(-1);
  // Escribir otra vez lo mismo tras un fallo es reintentarlo.
  if (ultimo?.estado === 'fallo' && ultimo.texto === texto) return reenviar(ultimo.id);
  cambiarConversacion(({ mensajes: todos }) => {
    for (const uno of todos) if (uno.estado === 'fallo') uno.estado = 'dejado';
    todos.push({
      id: crypto.randomUUID(),
      de: 'cliente',
      texto,
      estado: 'espera',
      cuando: Date.now(),
    });
  });
  pintar({ siempreAbajo: true });
  atender();
  return true;
}

/** El botón pulsado deja de estar: el foco va al campo, o a la lista si eso sacaría el teclado. */
function seguirEscribiendo(boton) {
  const { activeElement: conFoco } = document;
  if (conFoco !== boton && conFoco !== document.body) return;
  (conRaton.matches ? campo : mensajes).focus({ preventScroll: true });
}

function pulsarOpcion(dice, boton) {
  if (enviar(dice)) seguirEscribiendo(boton);
}

for (const boton of bienvenida.querySelectorAll('button')) {
  boton.addEventListener('click', () => pulsarOpcion(boton.dataset.dice, boton));
}

/* --- Escribir --- */

const BORRADOR = 'sin-enviar';
/** Lo que está escrito y sin enviar tampoco se pierde al recargar. */
function guardarBorrador() {
  try {
    sessionStorage.setItem(BORRADOR, campo.value);
  } catch {
    // Sin permiso para guardar, se queda solo en el campo.
  }
}
function recuperarBorrador() {
  try {
    campo.value = sessionStorage.getItem(BORRADOR) ?? '';
  } catch {
    // No había nada.
  }
}

/** El campo crece con lo que se escribe, hasta su altura máxima. */
function ajustarCampo() {
  campo.style.height = 'auto';
  campo.style.height = `${campo.scrollHeight + campo.offsetHeight - campo.clientHeight}px`;
}

const sobran = () => campo.value.trim().length - MAXIMO;
const decirQueSobran = () =>
  decir(
    `${segun('Te pasas', 'Se pasa')} por ${sobran()} ${sobran() === 1 ? 'letra' : 'letras'}: caben ${MAXIMO}.`,
  );

campo.addEventListener('input', () => {
  ajustarCampo();
  guardarBorrador();
  if (sobran() > 0) decirQueSobran();
  else if (!pendiente()) decir('');
});
campo.addEventListener('keydown', (evento) => {
  if (evento.key !== 'Enter' || evento.shiftKey || evento.isComposing) return;
  evento.preventDefault();
  if (!evento.repeat) formulario.requestSubmit();
});

formulario.addEventListener('submit', (evento) => {
  evento.preventDefault();
  const texto = campo.value.trim();
  if (!texto && !pendiente()) {
    decir(`${segun('Escribe', 'Escriba')} un mensaje antes de enviarlo.`);
    campo.focus();
    return;
  }
  if (sobran() > 0) {
    decirQueSobran();
    campo.focus();
    return;
  }
  if (!enviar(texto)) return;
  campo.value = '';
  ajustarCampo();
  guardarBorrador();
});

/* --- Borrar --- */

botonBorrar.addEventListener('click', () => {
  if (pendiente()) {
    decir(`${segun('Espera', 'Espere')} a la respuesta antes de borrar.`);
    return;
  }
  const codigos = leerConversacion().mensajes.flatMap(({ de, texto }) =>
    de === 'bot' ? codigosDe(texto) : [],
  );
  const unicos = [...new Set(codigos)];
  const conCodigo = unicos.length
    ? ` ${segun('Apunta', 'Apunte')} antes ${unicos.length > 1 ? 'los códigos' : 'el código'} de ${segun('tu', 'su')} cita, porque no se puede recuperar: ${unicos.join(', ')}.`
    : '';
  parte('#detalle-borrar').textContent =
    `Se borra de este navegador. No se cancela ninguna cita.${conCodigo}`;
  confirmar.showModal();
  frenar();
});
// Al cerrarse, lo que había debajo queda donde estaba el dedo.
confirmar.addEventListener('close', frenar);
/** El aviso de que se ha cerrado llega un instante tarde: no basta con esperarlo. */
function cerrarVentana() {
  confirmar.close();
  frenar();
}
parte('#conservar').addEventListener('click', cerrarVentana);
parte('#borrar-ya').addEventListener('click', () => {
  separador = undefined;
  borrarConversacion();
  pintar();
  mirar(bienvenida);
  cerrarVentana();
  campo.focus({ preventScroll: true });
});

/* --- Al abrir --- */

function abrir() {
  const { cuando, mensajes: todos } = leerConversacion();
  const ultimo = todos.at(-1);
  if (ultimo && ultimo.estado !== 'espera' && Date.now() - cuando > UN_RATO_MS) {
    const dia = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long' });
    const hora = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' });
    const texto = `Hasta aquí, lo hablado el ${dia.format(cuando)} a las ${hora.format(cuando)}`;
    separador = { tras: ultimo.id, texto };
  }
  // Lo de antes no se lee entero en voz alta al entrar.
  mensajes.setAttribute('aria-live', 'off');
  pintar({ alAbrir: true });
  setTimeout(() => mensajes.removeAttribute('aria-live'), 1000);
  recuperarBorrador();
  ajustarCampo();
  if (conRaton.matches) campo.focus({ preventScroll: true });
  atender();
}

alCambiarFuera(() => {
  pintar();
  atender();
});
abrir();
