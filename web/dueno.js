import {
  aMinutos,
  contactosDe,
  diaDeLaSemana,
  enCorto,
  enLargo,
  loQueFalta,
  loQueHace,
  lunesDe,
  mayuscula,
  semanaDel,
  sumarDias,
  telefonoLegible,
} from './fechas.js';
import { escribir, hacer, llegar, mover, poner, vaciar } from './listas.js';
import { limpiarReloj, pintarReloj } from './reloj.js';
import { frenarToques } from './toques.js';

const REINTENTO_MS = 2_000;
/** El servidor manda la hora cada diez segundos. Si deja de llegar, la conexión se ha perdido. */
const SILENCIO_MS = 30_000;
const SEMANAS = 53;
/** Con más citas que estas en la semana, solo se abre el primer día que toca. */
const CABEN_ABIERTAS = 20;
const AVISOS_A_LA_VISTA = 3;
const CAMBIOS_A_LA_VISTA = 5;

const uno = (cual, dentro = document) => dentro.querySelector(cual);
const reloj = uno('#reloj');
const principal = uno('main');
const entrada = uno('#entrada');
const campo = uno('#clave');
const pega = uno('#pega');
const conexion = uno('#conexion');
const pendientes = uno('#pendientes');

let estado;
let ahora;
/** Lunes de la semana que se está viendo. */
let lunes;
let vista = 'hoy';
let masAvisos = false;
let masCambios = false;
/** Días de la semana que el dueño ha abierto o cerrado a mano. */
const abiertos = new Map();
let ultimoAtendido;

// ---------------------------------------------------------------- Conexión

let fuente;
let ultimaSenal = 0;
let intento = 0;
let reintento;

async function pedir(que, datos) {
  let respuesta;
  try {
    respuesta = await fetch(`/api/dueno/${que}`, {
      signal: AbortSignal.timeout(10_000),
      ...(datos && {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(datos),
      }),
    });
    return { estado: respuesta.status, ...(await respuesta.json()) };
  } catch {
    return {
      estado: 0,
      error: 'El programa del taller no contesta. Comprueba que sigue en marcha.',
    };
  }
}

function desconectar() {
  intento++;
  clearTimeout(reintento);
  fuente?.close();
  fuente = undefined;
}

async function conectar() {
  desconectar();
  const este = intento;
  const sesion = await pedir('sesion');
  if (este !== intento) return;
  if (sesion.estado !== 200) return perder();
  if (!sesion.abierta) {
    verEntrada(estado ? 'La sesión se ha cerrado. Escribe la clave para volver a entrar.' : '');
    return;
  }
  fuente = new EventSource('/api/dueno/eventos');
  ultimaSenal = Date.now();
  fuente.addEventListener('hora', ({ data }) => {
    ultimaSenal = Date.now();
    const nueva = JSON.parse(data);
    const avanza = nueva.hora !== ahora?.hora;
    ahora = nueva;
    ponerConexion(true);
    // Al cambiar de día llega también el panel nuevo, y se pinta con él.
    if (estado && avanza && estado.hoy === ahora.fecha) pintar();
  });
  fuente.addEventListener('panel', ({ data }) => recibir(JSON.parse(data)));
  fuente.addEventListener('error', perder);
}

function perder() {
  desconectar();
  ponerConexion(false);
  reintento = setTimeout(conectar, REINTENTO_MS);
}

setInterval(() => {
  if (fuente && Date.now() - ultimaSenal > SILENCIO_MS) perder();
}, 5_000);

function ponerConexion(hay) {
  conexion.classList.toggle('perdida', !hay);
  if (hay) {
    // Escrito una sola vez: un lector de pantalla no tiene que leer cada minuto que pasa.
    if (conexion.textContent !== 'En directo') conexion.textContent = 'En directo';
    return;
  }
  const texto = ahora
    ? `Sin conexión. Esto es lo que había a las ${ahora.hora}`
    : 'El programa del taller no contesta. Volviendo a probar…';
  if (conexion.textContent !== texto) conexion.textContent = texto;
}

// ---------------------------------------------------------------- Entrar y salir

function verEntrada(motivo = '') {
  desconectar();
  estado = undefined;
  ahora = undefined;
  ultimoAtendido = undefined;
  abiertos.clear();
  vista = 'hoy';
  lunes = undefined;
  masAvisos = false;
  masCambios = false;
  document.body.dataset.vista = 'entrada';
  document.title = document.title.replace(/^\(\d+\) /, '');
  principal.hidden = true;
  for (const cual of ['#siguiente', '#llamada', '#salir', '#hecho']) uno(cual).hidden = true;
  for (const lista of document.querySelectorAll('main ol, #semana')) vaciar(lista);
  for (const texto of document.querySelectorAll(
    '#siguiente p, #siguiente h1, #siguiente a, #hecho span, .cifra, #novedad, #conexion',
  )) {
    texto.textContent = '';
  }
  uno('.telefono').removeAttribute('href');
  limpiarReloj(reloj);
  reloj.setAttribute('aria-label', 'Rueda del taller');
  conexion.classList.remove('perdida');
  pega.textContent = motivo;
  entrada.hidden = false;
  esperar(false);
  campo.focus({ preventScroll: true });
}

function esperar(si) {
  const boton = uno('button[type="submit"]', entrada);
  boton.textContent = si ? 'Entrando' : 'Entrar';
  if (si) boton.setAttribute('aria-busy', 'true');
  else boton.removeAttribute('aria-busy');
  document.body.classList.toggle('esperando', si);
}

entrada.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (document.body.classList.contains('esperando')) return;
  const clave = campo.value.trim();
  if (!clave) return negar('Escribe la clave.');
  pega.textContent = '';
  esperar(true);
  const respuesta = await pedir('entrar', { clave });
  if (respuesta.estado === 200) return conectar();
  esperar(false);
  negar(respuesta.error);
});

function negar(texto) {
  pega.textContent = texto;
  campo.setAttribute('aria-invalid', 'true');
  campo.select();
  campo.focus();
  mover(campo.parentElement, [{}, { translate: '-6px' }, { translate: '6px' }, {}], {
    duration: 300,
  });
}
campo.addEventListener('input', () => {
  campo.removeAttribute('aria-invalid');
  pega.textContent = '';
});

uno('#ver-clave').addEventListener('click', ({ currentTarget }) => {
  const ver = campo.type === 'password';
  campo.type = ver ? 'text' : 'password';
  currentTarget.textContent = ver ? 'Ocultar' : 'Ver';
  currentTarget.setAttribute('aria-pressed', `${ver}`);
});

uno('#salir').addEventListener('click', async () => {
  const { estado: codigo, error } = await pedir('salir', {});
  // Sin respuesta la sesión seguiría abierta: no se puede decir que se ha salido.
  if (codigo === 200 || codigo === 401) verEntrada();
  else conexion.textContent = `No se ha podido salir. ${error}`;
});

/** La rueda de la entrada pasa a ser la del día, y la agenda sube desde abajo. */
function abrirPanel(desdeLaEntrada) {
  const antes = reloj.getBoundingClientRect();
  entrada.hidden = true;
  campo.value = '';
  campo.type = 'password';
  uno('#ver-clave').textContent = 'Ver';
  uno('#ver-clave').setAttribute('aria-pressed', 'false');
  esperar(false);
  document.body.dataset.vista = 'panel';
  for (const cual of ['main', '#siguiente', '#llamada', '#salir']) uno(cual).hidden = false;
  scrollTo(0, 0);
  pintar({ aviva: false, dibujar: true });

  const despues = reloj.getBoundingClientRect();
  const x = antes.left - despues.left;
  const y = antes.top - despues.top;
  const escala = antes.width / despues.width;
  mover(
    reloj,
    [
      {
        transformOrigin: '0 0',
        transform: `translate(${x}px, ${y}px) scale(${escala})`,
      },
      { transformOrigin: '0 0', transform: 'none' },
    ],
    { duration: desdeLaEntrada ? 900 : 600 },
  );
  mover(uno('.radios', reloj), [{ transform: 'rotate(-360deg)' }, {}], { duration: 1200 });
  // Las piezas y no el bloque: en el móvil el bloque no tiene caja propia que mover.
  for (const pieza of uno('#siguiente').children) {
    mover(pieza, [{ opacity: 0, transform: 'translateX(-32px)' }, {}], {
      duration: 600,
      delay: 120,
    });
  }
  mover(uno('#llamada'), [{ opacity: 0, transform: 'scale(0.9)' }, {}], {
    duration: 420,
    delay: 260,
  });
  if (desdeLaEntrada) {
    const hueco = Math.max(0, innerHeight - principal.getBoundingClientRect().top);
    mover(principal, [{ transform: `translateY(${hueco}px)` }, {}], { duration: 800 });
    uno('#cuando').focus({ preventScroll: true });
  } else {
    llegar([...document.querySelectorAll('.citas > li, #pendientes > li, #cambios > li')]);
  }
}

// ---------------------------------------------------------------- Pintar

function recibir(nuevo) {
  const anterior = estado;
  estado = nuevo;
  if (!anterior) {
    abrirPanel(document.body.dataset.vista === 'entrada');
    return;
  }
  pintar();
  contar(anterior, nuevo);
}

/** Lo que acaba de pasar, dicho una vez a quien usa un lector de pantalla. */
function contar(anterior, nuevo) {
  const ultimo = anterior.cambios[0]?.id ?? 0;
  const frases = nuevo.cambios
    .filter(({ id }) => id > ultimo)
    .map((cambio) => `${TIPOS[cambio.tipo].nombre}: ${cambio.cita.nombre}, ${cuandoEs(cambio)}.`);
  const vistos = new Map(anterior.pendientes.map(({ id, version }) => [id, version]));
  const sinVer = nuevo.pendientes.filter(({ id, version }) => (vistos.get(id) ?? 0) < version);
  if (sinVer.length && nuevo.pendientes.length >= anterior.pendientes.length) {
    frases.push(`Aviso de ${sinVer[0].nombre ?? sinVer[0].contacto}.`);
  }
  if (frases.length) uno('#novedad').textContent = frases.join(' ');
}

const alInstante = ({ fecha, hora }) => `${fecha} ${hora}`;
const yaEmpezo = (cita) => alInstante(cita) <= alInstante(ahora);
const yaAcabo = (cita) =>
  alInstante({ fecha: cita.fecha, hora: cita.termina }) <= alInstante(ahora);

/** `dibujar` traza las citas de la rueda una a una, solo al abrir la página. */
function pintar({ aviva = true, dibujar = aviva } = {}) {
  if (!estado || !ahora) return;
  const siguiente = estado.citas.find((cita) => !yaEmpezo(cita));
  pintarSiguiente(siguiente, aviva, dibujar);
  pintarAgenda(siguiente, aviva);
  pintarAvisos(aviva);
  pintarCambios(aviva);
}

const delDia = (fecha) => estado.citas.filter((cita) => cita.fecha === fecha);
const tramosDe = (fecha) =>
  cierreDe(fecha) === undefined ? estado.horario[diaDeLaSemana(fecha)] : [];
/** Por qué está cerrado ese día. Vacío si es el descanso de cada semana, y nada si se abre. */
function cierreDe(fecha) {
  const suelto = estado.diasCerrados.find((dia) => dia.fecha === fecha);
  if (suelto) return suelto.motivo;
  return estado.horario[diaDeLaSemana(fecha)].length ? undefined : '';
}
function aperturaDe(fecha) {
  const cierre = cierreDe(fecha);
  if (cierre !== undefined) return cierre ? `Cerrado: ${cierre}` : 'Cerrado';
  return `Abierto de ${tramosDe(fecha)
    .map(({ abre, cierra }) => `${abre} a ${cierra}`)
    .join(' y de ')}`;
}
const cuantas = (numero) => (numero === 1 ? 'Una cita' : `${numero || 'Ninguna'} citas`);
const cuantasHay = (numero) => (numero ? cuantas(numero) : 'Sin citas');

function pintarSiguiente(cita, aviva, dibujar) {
  const bloque = uno('#siguiente');
  const pon = (cual, texto) => {
    const sitio = uno(cual, bloque);
    escribir(sitio, texto, aviva);
    sitio.hidden = !texto;
  };
  bloque.classList.toggle('sin-cita', !cita);
  // Cambia cada minuto: aquí no se mueve nada.
  const cuando = cita ? `Siguiente cita, ${loQueFalta(ahora, cita)}` : 'No hay más citas apuntadas';
  if (uno('#cuando').textContent !== cuando) uno('#cuando').textContent = cuando;
  pon('.hora', cita?.hora ?? '');
  pon('.quien', cita?.nombre ?? '');
  pon('.que', cita ? `${cita.servicio}, hasta las ${cita.termina}` : '');
  bloque.classList.toggle('nombre-largo', (cita?.nombre.length ?? 0) > 36);
  const telefono = uno('.telefono', bloque);
  telefono.hidden = !cita;
  if (cita) ponerTelefono(telefono, cita.telefono);
  const enCurso = delDia(ahora.fecha).find((una) => yaEmpezo(una) && !yaAcabo(una));
  pon('.en-curso', enCurso ? `Ahora: ${enCurso.nombre}, hasta las ${enCurso.termina}` : '');

  const hoy = delDia(ahora.fecha);
  pintarReloj(reloj, {
    tramos: tramosDe(ahora.fecha),
    citas: hoy,
    ahora: aMinutos(ahora.hora),
    siguiente: cita?.id,
    conMovimiento: dibujar,
  });
  const quedan = hoy.filter((una) => !yaEmpezo(una)).length;
  reloj.setAttribute(
    'aria-label',
    `La jornada de hoy en un reloj. ${cuantasHay(hoy.length)}; ${quedan === 1 ? 'queda una' : `quedan ${quedan}`} por empezar.`,
  );

  const avisos = estado.pendientes.length;
  const llamada = uno('#llamada');
  const numero = uno('.cuantos', llamada);
  if (aviva && avisos > Number(numero.textContent)) {
    mover(llamada, [{ transform: 'scale(1.08)' }, {}], { duration: 420 });
  }
  numero.textContent = avisos || '';
  uno('.letrero', llamada).textContent = avisos
    ? `${avisos === 1 ? 'aviso' : 'avisos'} sin atender`
    : 'Ningún aviso sin atender';
  llamada.classList.toggle('en-paz', !avisos);
  const titulo = document.title.replace(/^\(\d+\) /, '');
  document.title = avisos ? `(${avisos}) ${titulo}` : titulo;
}

function ponerTelefono(enlace, telefono) {
  enlace.href = `tel:${telefono}`;
  enlace.textContent = telefonoLegible(telefono);
}

function crearCita() {
  const fila = hacer('li', 'cita');
  const horas = hacer('p', 'horas');
  horas.append(hacer('strong'), hacer('span'));
  const datos = hacer('div', 'datos');
  datos.append(hacer('p', 'nombre'), hacer('p', 'servicio'), hacer('p', 'momento'));
  fila.append(horas, datos, hacer('a', 'telefono'));
  return fila;
}

const listaDeCitas = (siguiente, aviva) => ({
  clave: ({ id }) => id,
  crear: crearCita,
  aviva,
  pintar(fila, cita) {
    uno('.horas strong', fila).textContent = cita.hora;
    uno('.horas span', fila).textContent = `a ${cita.termina}`;
    uno('.nombre', fila).textContent = cita.nombre;
    uno('.servicio', fila).textContent = cita.servicio;
    ponerTelefono(uno('.telefono', fila), cita.telefono);
    const momento = yaAcabo(cita)
      ? 'pasada'
      : yaEmpezo(cita)
        ? 'en-curso'
        : cita.id === siguiente?.id
          ? 'siguiente'
          : '';
    fila.className = `cita ${momento}`;
    const letreros = { pasada: 'Ya ha pasado', 'en-curso': 'Ahora', siguiente: 'Siguiente' };
    uno('.momento', fila).textContent = letreros[momento] ?? '';
    uno('.momento', fila).hidden = !momento;
  },
});

function pintarAgenda(siguiente, aviva) {
  const hoy = delDia(ahora.fecha);
  const estaSemana = lunesDe(ahora.fecha);
  if (!lunes || lunes < estaSemana) lunes = estaSemana;
  const dias = Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
  const deLaSemana = dias.map((fecha) => ({ fecha, citas: delDia(fecha) }));
  const total = deLaSemana.reduce((suma, { citas }) => suma + citas.length, 0);

  uno('#ver-hoy .cifra').textContent = hoy.length;
  const deEsta = estado.citas.filter(({ fecha }) => fecha <= sumarDias(estaSemana, 6)).length;
  uno('#ver-semana .cifra').textContent = deEsta;
  const enHoy = vista === 'hoy';
  uno('#ver-hoy').setAttribute('aria-pressed', `${enHoy}`);
  uno('#ver-semana').setAttribute('aria-pressed', `${!enHoy}`);
  uno('#hoy').hidden = !enHoy;
  uno('#semana').hidden = enHoy;
  uno('#paso').hidden = enHoy;
  uno('#antes').setAttribute('aria-disabled', `${lunes === estaSemana}`);
  uno('#despues').setAttribute(
    'aria-disabled',
    `${lunes >= sumarDias(estaSemana, 7 * (SEMANAS - 1))}`,
  );
  uno('#titulo-agenda').textContent = enHoy
    ? mayuscula(enLargo(ahora.fecha, ahora.fecha))
    : semanaDel(lunes, ahora.fecha);
  uno('#apertura').textContent = enHoy ? aperturaDe(ahora.fecha) : cuantas(total);

  poner(uno('#hoy .citas'), hoy, listaDeCitas(siguiente, aviva && enHoy));
  const vacio = uno('#hoy .vacio');
  vacio.hidden = hoy.length > 0;
  vacio.textContent =
    cierreDe(ahora.fecha) === undefined
      ? 'Hoy no hay ninguna cita. Si alguien reserva para hoy, aparecerá aquí.'
      : 'Hoy no se abre y no hay ninguna cita.';

  const primero = deLaSemana.find(({ fecha, citas }) => fecha >= ahora.fecha && citas.length);
  const seAbre = ({ fecha }) =>
    abiertos.get(fecha) ??
    (total > CABEN_ABIERTAS ? fecha === primero?.fecha : fecha >= ahora.fecha);
  poner(uno('#semana'), deLaSemana, {
    // Un día sin citas no se puede abrir, así que es otra pieza.
    clave: ({ fecha, citas }) => `${fecha}${citas.length ? '' : ' vacío'}`,
    huella: ({ fecha }) => fecha,
    crear: ({ fecha, citas }) => crearDia(fecha, citas.length > 0),
    aviva: false,
    pintar(pieza, { fecha, citas }) {
      pieza.classList.toggle('es-hoy', fecha === ahora.fecha);
      pieza.classList.toggle('ya-paso', fecha < ahora.fecha);
      const deHoy = fecha === ahora.fecha;
      uno('.dia-nombre', pieza).textContent =
        mayuscula(enLargo(fecha, ahora.fecha)) + (deHoy ? ' (hoy)' : '');
      uno('.dia-resumen', pieza).textContent =
        citas.length || cierreDe(fecha) === undefined
          ? cuantasHay(citas.length)
          : aperturaDe(fecha);
      pintarReloj(uno('.reloj', pieza), {
        tramos: tramosDe(fecha),
        citas,
        siguiente: siguiente?.id,
        ahora: deHoy ? aMinutos(ahora.hora) : fecha < ahora.fecha ? 24 * 60 : undefined,
      });
      if (!citas.length) return;
      pieza.open = seAbre({ fecha });
      poner(uno('.citas', pieza), citas, listaDeCitas(siguiente, aviva && !enHoy));
    },
  });
}

function crearDia(fecha, conCitas) {
  const pieza = hacer(conCitas ? 'details' : 'div', 'dia');
  const cabeza = hacer(conCitas ? 'summary' : 'div', 'dia-cabeza');
  const rueda = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  rueda.setAttribute('viewBox', '0 0 200 200');
  rueda.setAttribute('class', 'reloj');
  rueda.setAttribute('aria-hidden', 'true');
  const textos = hacer('div');
  textos.append(hacer('h3', 'dia-nombre'), hacer('p', 'dia-resumen'));
  cabeza.append(rueda, textos);
  pieza.append(cabeza);
  if (conCitas) {
    cabeza.append(uno('#atendidos summary .icono').cloneNode(true));
    pieza.append(hacer('ol', 'citas'));
    // El clic, y no `toggle`, que también salta cuando lo abre la página.
    cabeza.addEventListener('click', () => abiertos.set(fecha, !pieza.open));
  }
  return pieza;
}

// ---------------------------------------------------------------- Avisos

function crearAviso() {
  const pieza = hacer('li', 'aviso');
  const cabeza = hacer('div', 'aviso-cabeza');
  cabeza.append(hacer('h3', 'nombre'), hacer('p', 'hace'));
  const motivo = hacer('p', 'motivo');
  const entero = hacer('button', 'discreto leer', 'Leer entero');
  entero.type = 'button';
  entero.hidden = true;
  entero.setAttribute('aria-expanded', 'false');
  entero.addEventListener('click', () => {
    const abierto = motivo.classList.toggle('entero');
    entero.setAttribute('aria-expanded', `${abierto}`);
    entero.textContent = abierto ? 'Leer menos' : 'Leer entero';
  });
  const charla = hacer('details', 'charla');
  const resumen = hacer('summary');
  resumen.append(
    uno('#atendidos summary .icono').cloneNode(true),
    hacer('span', '', 'Conversación'),
  );
  charla.append(resumen, hacer('ol', 'frases'));
  const pie = hacer('div', 'contactos');
  const boton = hacer('button', 'atender', 'Marcar como atendido');
  boton.type = 'button';
  pie.append(boton);
  const fallo = hacer('p', 'fallo');
  fallo.setAttribute('role', 'alert');
  pieza.append(
    cabeza,
    hacer('p', 'ampliado', 'Ya lo atendiste, pero el cliente ha vuelto a escribir.'),
    motivo,
    entero,
    charla,
    pie,
    fallo,
  );
  return pieza;
}

/** El botón de leer entero solo sale si de verdad hay algo cortado. */
const alMedir = new ResizeObserver((medidas) => {
  for (const { target: motivo } of medidas) {
    if (motivo.classList.contains('entero') || !motivo.clientHeight) continue;
    motivo.nextElementSibling.hidden = motivo.scrollHeight <= motivo.clientHeight + 2;
  }
});

function pintarAviso(pieza, aviso) {
  uno('.nombre', pieza).textContent = aviso.nombre ?? 'Sin nombre';
  uno('.hace', pieza).textContent = mayuscula(loQueHace(ahora, aviso.cuando));
  // Lo que no cambia con los minutos se deja como está, por si alguien lo está leyendo o copiando.
  const huella = JSON.stringify([aviso.version, aviso.motivo, aviso.contacto, aviso.ampliado]);
  if (pieza.dataset.huella === huella) return;
  pieza.dataset.huella = huella;
  uno('.ampliado', pieza).hidden = !aviso.ampliado;
  const motivo = uno('.motivo', pieza);
  motivo.textContent = aviso.motivo;
  alMedir.unobserve(motivo);
  alMedir.observe(motivo);
  const boton = uno('.atender', pieza);
  for (const viejo of pieza.querySelectorAll('.contactos > :not(.atender)')) viejo.remove();
  boton.before(
    ...contactosDe(aviso.contacto).map(({ texto, enlace }) => {
      const contacto = hacer(enlace ? 'a' : 'span', enlace ? 'telefono' : '', texto);
      if (enlace) contacto.href = enlace;
      return contacto;
    }),
  );
  uno('.charla', pieza).hidden = !aviso.frases.length;
  uno('.frases', pieza).replaceChildren(
    ...aviso.frases.map(({ quien, texto }) => {
      const frase = hacer('li', `mensaje ${quien === 'cliente' ? 'cliente' : 'bot'}`);
      frase.append(
        hacer('span', 'solo-lector', quien === 'cliente' ? 'Cliente: ' : 'Bot: '),
        texto,
      );
      return frase;
    }),
  );
  boton.onclick = () => atender(aviso, true, boton, uno('.fallo', pieza));
}

/** Al irse un aviso, el siguiente sube y su botón queda donde se acaba de pulsar. */
const frenarAvisos = frenarToques(uno('#avisos'));
/** Los avisos que había la última vez, en su orden. */
let habiaAvisos = '';

function pintarAvisos(aviva) {
  const hay = [estado.pendientes, estado.atendidos].map((lista) => lista.map(({ id }) => id));
  if (habiaAvisos && habiaAvisos !== `${hay.join('|')}`) frenarAvisos();
  habiaAvisos = hay.join('|');
  const todos = estado.pendientes;
  // Si el cliente ha vuelto a escribir, decir que está atendido ya no es verdad.
  if (todos.some(({ id }) => id === ultimoAtendido?.id)) {
    ultimoAtendido = undefined;
    uno('#hecho').hidden = true;
  }
  const vistos = masAvisos ? todos : todos.slice(0, AVISOS_A_LA_VISTA);
  uno('#titulo-avisos').textContent = todos.length
    ? `Avisos sin atender: ${todos.length}`
    : 'Avisos sin atender';
  poner(pendientes, vistos, {
    clave: ({ id }) => id,
    huella: ({ version }) => version,
    crear: crearAviso,
    pintar: pintarAviso,
    aviva,
  });
  uno('.avisos > .vacio').hidden = todos.length > 0;
  ponerMas(uno('#mas-avisos'), todos.length - AVISOS_A_LA_VISTA, masAvisos);

  const { atendidos } = estado;
  uno('#atendidos').hidden = !atendidos.length;
  uno('#atendidos summary span').textContent =
    atendidos.length === 1 ? 'Último atendido' : `Últimos ${atendidos.length} atendidos`;
  poner(uno('#atendidos ol'), atendidos, {
    clave: ({ id }) => id,
    huella: ({ version }) => version,
    aviva,
    crear() {
      const pieza = hacer('li', 'atendido');
      const boton = hacer('button', 'discreto', 'Devolver a pendientes');
      boton.type = 'button';
      const fallo = hacer('p', 'fallo');
      fallo.setAttribute('role', 'alert');
      pieza.append(
        hacer('p', 'nombre'),
        hacer('p', 'motivo'),
        hacer('p', 'contacto'),
        boton,
        fallo,
      );
      return pieza;
    },
    pintar(pieza, aviso) {
      uno('.nombre', pieza).textContent = aviso.nombre ?? 'Sin nombre';
      uno('.motivo', pieza).textContent = aviso.motivo;
      uno('.contacto', pieza).textContent = contactosDe(aviso.contacto)
        .map(({ texto }) => texto)
        .join(', ');
      const boton = uno('button', pieza);
      boton.onclick = () => atender(aviso, false, boton, uno('.fallo', pieza));
    },
  });
}

function ponerMas(boton, sobran, abierto) {
  boton.hidden = sobran <= 0;
  boton.textContent = abierto ? 'Ver menos' : `Ver ${sobran} más`;
  boton.setAttribute('aria-expanded', `${abierto}`);
}

/** Marca o devuelve un aviso. La lista cambia sola cuando el servidor cuenta que está guardado. */
async function atender(aviso, atendido, boton, fallo) {
  if (boton.getAttribute('aria-busy')) return;
  const texto = boton.textContent;
  boton.setAttribute('aria-busy', 'true');
  boton.textContent = 'Guardando';
  fallo.textContent = '';
  const { id, version } = aviso;
  const respuesta = await pedir('atender', { id, version, atendido });
  boton.removeAttribute('aria-busy');
  boton.textContent = texto;
  if (respuesta.estado === 401) return conectar();
  if (respuesta.estado !== 200) {
    fallo.textContent = respuesta.error;
    mover(fallo, [{}, { translate: '-6px' }, { translate: '6px' }, {}], { duration: 300 });
    return;
  }
  const hecho = uno('#hecho');
  const quien = aviso.nombre ? `El aviso de ${aviso.nombre}` : 'El aviso';
  uno('span', hecho).textContent =
    `${quien} ${atendido ? 'está atendido.' : 'vuelve a estar pendiente.'}`;
  ultimoAtendido = atendido ? aviso : undefined;
  uno('#deshacer').hidden = !atendido;
  hecho.hidden = false;
  frenarAvisos();
  mover(hecho, [{ opacity: 0, transform: 'translateY(-6px)' }, {}], { duration: 260 });
  // El botón que se ha pulsado se va con su aviso: el foco pasa a lo que lo cuenta.
  hecho.focus({ preventScroll: true });
}

uno('#deshacer').addEventListener('click', ({ currentTarget }) => {
  if (ultimoAtendido) atender(ultimoAtendido, false, currentTarget, uno('#hecho span'));
});

// ---------------------------------------------------------------- Cambios

const TIPOS = {
  reservada: { nombre: 'Cita nueva', trazo: 'M12 5v14M5 12h14' },
  movida: { nombre: 'Cita movida', trazo: 'M5 12h14M13 6l6 6-6 6' },
  cancelada: { nombre: 'Cita cancelada', trazo: 'm6 6 12 12M18 6 6 18' },
};
const momentoCorto = ({ fecha, hora }) => `${enCorto(fecha, ahora.fecha)}, ${hora}`;
const cuandoEs = ({ antes, despues }) =>
  [antes && `era ${momentoCorto(antes)}`, despues && momentoCorto(despues)]
    .filter(Boolean)
    .join(' y ahora es ');

function pintarCambios(aviva) {
  const todos = estado.cambios;
  poner(uno('#cambios'), masCambios ? todos : todos.slice(0, CAMBIOS_A_LA_VISTA), {
    clave: ({ id }) => id,
    aviva,
    crear({ tipo, cita, antes, despues }) {
      const pieza = hacer('li', `cambio ${tipo}`);
      const icono = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icono.setAttribute('viewBox', '0 0 24 24');
      icono.setAttribute('class', 'icono');
      icono.setAttribute('aria-hidden', 'true');
      const trazo = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      trazo.setAttribute('d', TIPOS[tipo].trazo);
      icono.append(trazo);
      const datos = hacer('div', 'datos');
      const que = hacer('p', 'que-ha-pasado');
      que.append(hacer('strong', '', TIPOS[tipo].nombre), ' ', hacer('span', 'hace'));
      const cuando = hacer('p', 'cuando');
      if (antes) cuando.append(hacer('del', '', momentoCorto(antes)), ' ');
      if (despues) cuando.append(hacer(antes ? 'ins' : 'span', '', momentoCorto(despues)));
      const telefono = hacer('a', 'enlace');
      ponerTelefono(telefono, cita.telefono);
      const nombre = hacer('p', 'nombre', `${cita.nombre}, `);
      nombre.append(hacer('span', 'servicio', cita.servicio));
      const pie = hacer('div', 'cuando-y-telefono');
      pie.append(cuando, telefono);
      datos.append(que, nombre, pie);
      pieza.append(icono, datos);
      return pieza;
    },
    pintar(pieza, { cuando }) {
      uno('.hace', pieza).textContent = loQueHace(ahora, cuando);
    },
  });
  uno('.cambios > .vacio').hidden = todos.length > 0;
  ponerMas(uno('#mas-cambios'), todos.length - CAMBIOS_A_LA_VISTA, masCambios);
}

// ---------------------------------------------------------------- Mandos

function cambiarVista(nueva) {
  if (vista === nueva) return;
  vista = nueva;
  pintar({ aviva: false });
  mover(
    uno(nueva === 'hoy' ? '#hoy' : '#semana'),
    [{ opacity: 0.2, transform: `translateX(${nueva === 'hoy' ? -32 : 32}px)` }, {}],
    { duration: 280 },
  );
}
uno('#ver-hoy').addEventListener('click', () => cambiarVista('hoy'));
uno('#ver-semana').addEventListener('click', () => cambiarVista('semana'));

function pasarSemana(boton, semanas) {
  if (boton.getAttribute('aria-disabled') === 'true') return;
  lunes = sumarDias(lunes, 7 * semanas);
  pintar({ aviva: false });
  for (const cual of ['#semana', '#titulo-agenda']) {
    mover(uno(cual), [{ opacity: 0.2, transform: `translateX(${32 * semanas}px)` }, {}], {
      duration: 280,
    });
  }
}
uno('#antes').addEventListener('click', ({ currentTarget }) => pasarSemana(currentTarget, -1));
uno('#despues').addEventListener('click', ({ currentTarget }) => pasarSemana(currentTarget, 1));

uno('#mas-avisos').addEventListener('click', () => {
  masAvisos = !masAvisos;
  pintarAvisos(true);
  frenarAvisos();
});
uno('#mas-cambios').addEventListener('click', () => {
  masCambios = !masCambios;
  pintarCambios(true);
});

uno('#llamada').addEventListener('click', (evento) => {
  evento.preventDefault();
  const titulo = uno('#titulo-avisos');
  titulo.focus({ preventScroll: true });
  titulo.scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  });
});

// Al volver atrás, el navegador puede enseñar la página tal como estaba al salir de ella.
addEventListener('pageshow', ({ persisted }) => {
  if (persisted) conectar();
});

limpiarReloj(reloj);
conectar();
