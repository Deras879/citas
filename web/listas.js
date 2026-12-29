/** Listas que se ponen al día sin volver a dibujarse, y el movimiento de lo que cambia en ellas. */

const quieto = matchMedia('(prefers-reduced-motion: reduce)');
export const ASENTAR = 'cubic-bezier(0.16, 1, 0.3, 1)';

/** Con movimiento reducido no hace nada: cada cosa aparece ya en su sitio. */
export function mover(elemento, fotogramas, opciones) {
  if (quieto.matches || !elemento.isConnected) return undefined;
  return elemento.animate(fotogramas, { easing: ASENTAR, fill: 'backwards', ...opciones });
}

export function hacer(etiqueta, clase = '', texto = '') {
  const elemento = document.createElement(etiqueta);
  if (clase) elemento.className = clase;
  if (texto) elemento.textContent = texto;
  return elemento;
}

/** Cambia un texto. Si ya había otro, el nuevo entra desde abajo. */
export function escribir(elemento, texto, conMovimiento = true) {
  if (elemento.textContent === texto) return;
  const habia = elemento.textContent !== '';
  elemento.textContent = texto;
  if (!habia || !conMovimiento) return;
  mover(elemento, [{ opacity: 0, transform: 'translateY(0.35em)' }, {}], { duration: 260 });
}

/** Las filas llegan desde el borde, cada una un poco menos separada de la anterior. */
export function llegar(filas) {
  filas.slice(0, 24).forEach((fila, i) => {
    mover(fila, [{ opacity: 0.3, transform: 'translateX(-40px)' }, {}], {
      duration: 420,
      delay: 260 * (1 - 0.82 ** i),
    });
  });
}

const destellar = (elemento) =>
  mover(elemento, [{ backgroundColor: '#fbe7a8' }, {}], { duration: 1600, easing: 'ease-out' });

/** Lo que se va deja su hueco enseguida y se desvanece encima. */
function despedir(elemento, contenedor, sitio) {
  elemento.remove();
  if (quieto.matches || !sitio) return;
  const resto = elemento.cloneNode(true);
  resto.inert = true;
  resto.setAttribute('aria-hidden', 'true');
  resto.dataset.resto = '';
  for (const conId of resto.querySelectorAll('[id]')) conId.removeAttribute('id');
  const marco = contenedor.getBoundingClientRect();
  Object.assign(resto.style, {
    position: 'absolute',
    top: `${sitio.top - marco.top}px`,
    left: `${sitio.left - marco.left}px`,
    width: `${sitio.width}px`,
  });
  contenedor.append(resto);
  const salida = mover(resto, [{}, { opacity: 0, transform: 'translateX(32px)' }], {
    duration: 180,
    fill: 'forwards',
  });
  if (salida) salida.onfinish = () => resto.remove();
  else resto.remove();
}

const puestas = new WeakMap();

/**
 * Deja en `contenedor` un elemento por dato, en su orden, y conserva los que ya estaban: así no se
 * pierde el foco ni lo que se tenía abierto. Con `aviva`, lo nuevo y lo que cambia se nota.
 */
export function poner(contenedor, datos, { clave, huella = JSON.stringify, crear, pintar, aviva }) {
  const antes = puestas.get(contenedor) ?? new Map();
  const ahora = new Map();
  const visible = aviva && contenedor.offsetParent !== null;
  const sitios = new Map();
  if (visible)
    for (const [k, { elemento }] of antes) sitios.set(k, elemento.getBoundingClientRect());

  const claves = new Set(datos.map((dato) => String(clave(dato))));
  for (const [k, { elemento }] of antes) {
    if (!claves.has(k)) despedir(elemento, contenedor, sitios.get(k));
  }
  let cursor = contenedor.firstElementChild;
  const cambiadas = [];
  for (const dato of datos) {
    const k = String(clave(dato));
    const previo = antes.get(k);
    const elemento = previo?.elemento ?? crear(dato);
    const suya = huella(dato);
    pintar(elemento, dato);
    if (elemento === cursor) cursor = cursor.nextElementSibling;
    else contenedor.insertBefore(elemento, cursor);
    ahora.set(k, { elemento, huella: suya });
    if (previo && previo.huella !== suya) cambiadas.push(elemento);
  }
  puestas.set(contenedor, ahora);
  if (!visible) return;

  for (const [k, { elemento }] of ahora) {
    const sitio = sitios.get(k);
    if (!sitio) {
      mover(elemento, [{ opacity: 0, transform: 'translateX(-40px)' }, {}], { duration: 420 });
      destellar(elemento);
      continue;
    }
    const salto = sitio.top - elemento.getBoundingClientRect().top;
    if (Math.abs(salto) > 1) {
      mover(elemento, [{ transform: `translateY(${salto}px)` }, {}], { duration: 280 });
    }
  }
  cambiadas.forEach(destellar);
}

/** Vacía las listas y olvida lo que había: al salir no queda ningún dato en la página. */
export function vaciar(contenedor) {
  puestas.delete(contenedor);
  contenedor.replaceChildren();
}
