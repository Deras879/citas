const mensajes = document.querySelector('#mensajes');
const aviso = document.querySelector('#aviso');
const formulario = document.querySelector('#formulario');
const campo = document.querySelector('#texto');
const boton = formulario.querySelector('button');

// Por encima de lo que tarda el servidor en rendirse: solo salta si el servidor tampoco contesta.
const ESPERA_MAXIMA_MS = 90_000;
const ESPERA_LARGA_MS = 8_000;
const sesion = crypto.randomUUID();
let esperando = false;

let mirada;
let altura = 0;

/**
 * Baja hasta el mensaje. Si no cabe entero, deja a la vista su principio, salvo que acabe
 * preguntando algo: entonces se ve el final, para que se sepa que falta contestar.
 */
function mirar(burbuja) {
  mirada = burbuja;
  const principio = burbuja.offsetTop - mensajes.offsetTop - 16;
  const pregunta = /¿[^\n]*$/.test(burbuja.textContent);
  mensajes.scrollTop = pregunta ? mensajes.scrollHeight : principio;
  altura = mensajes.scrollTop;
}

// El aviso de dos líneas o el teclado del móvil encogen la lista y taparían lo último. Si quien
// escribe ha subido a leer, no se le mueve.
new ResizeObserver(() => {
  if (mirada?.isConnected && Math.abs(mensajes.scrollTop - altura) < 2) mirar(mirada);
}).observe(mensajes);

function mostrar(clase, texto) {
  const burbuja = document.createElement('div');
  burbuja.className = `mensaje ${clase}`;
  burbuja.textContent = texto;
  mensajes.append(burbuja);
  mirar(burbuja);
  return burbuja;
}

function mostrarEspera() {
  const burbuja = mostrar('bot espera', '');
  const rueda = new Image(24, 24);
  rueda.src = '/rueda.svg';
  rueda.alt = '';
  rueda.className = 'rueda';
  const texto = document.createElement('span');
  texto.textContent = 'Un momento…';
  burbuja.append(rueda, texto);
  mirar(burbuja);
  const reloj = setTimeout(() => {
    texto.textContent = 'Está tardando más de lo normal. Sigo en ello…';
    mirar(burbuja);
  }, ESPERA_LARGA_MS);
  return () => {
    clearTimeout(reloj);
    burbuja.remove();
  };
}

function mostrarError(texto, mensaje) {
  const burbuja = mostrar('bot error', texto);
  const reintentar = document.createElement('button');
  reintentar.type = 'button';
  reintentar.textContent = 'Reintentar';
  reintentar.addEventListener('click', () => {
    if (esperando) return;
    burbuja.remove();
    campo.focus();
    preguntar(mensaje);
  });
  burbuja.append(reintentar);
  mirar(burbuja);
}

async function pedirRespuesta(mensaje) {
  let respuesta;
  try {
    respuesta = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sesion, mensaje }),
      signal: AbortSignal.timeout(ESPERA_MAXIMA_MS),
    });
    const datos = await respuesta.json();
    return respuesta.ok ? { texto: datos.respuesta } : { error: datos.error };
  } catch {
    return { error: 'No hay conexión con el chat. Comprueba tu red y vuelve a probar.' };
  }
}

async function preguntar(mensaje) {
  esperando = true;
  boton.setAttribute('aria-busy', 'true');
  boton.firstElementChild.textContent = 'Enviando';
  const quitarEspera = mostrarEspera();
  const { texto, error } = await pedirRespuesta(mensaje);
  quitarEspera();
  if (error) mostrarError(error, mensaje);
  else mostrar('bot', texto);
  esperando = false;
  boton.removeAttribute('aria-busy');
  boton.firstElementChild.textContent = 'Enviar';
  aviso.textContent = '';
}

formulario.addEventListener('submit', (evento) => {
  evento.preventDefault();
  const mensaje = campo.value.trim();
  if (esperando) {
    aviso.textContent = 'Espera a la respuesta para enviar el siguiente mensaje.';
    return;
  }
  if (!mensaje) {
    aviso.textContent = 'Escribe un mensaje antes de enviarlo.';
    campo.focus();
    return;
  }
  aviso.textContent = '';
  campo.value = '';
  mostrar('cliente', mensaje);
  preguntar(mensaje);
});

campo.addEventListener('input', () => {
  if (!esperando) aviso.textContent = '';
});
campo.focus({ preventScroll: true });
