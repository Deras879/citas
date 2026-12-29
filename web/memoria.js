/**
 * La conversación, guardada en este navegador para que siga ahí al volver o al recargar. Se lee
 * entera antes de cada cambio, porque puede haber otra pestaña abierta con la misma.
 */

const CLAVE = 'conversacion';
/** Sin usarla este tiempo se olvida: lleva el nombre, el teléfono y el código de quien escribe. */
const CADUCA_MS = 30 * 24 * 60 * 60_000;
const MAXIMO_MENSAJES = 200;

/**
 * `mensajes` son de tres clases, según `de`:
 * - `cliente`: con `estado` «espera», «fallo» (y su `error`), «dejado» o «contestado».
 * - `bot`: la respuesta a uno del cliente, con los botones que traía.
 * - `nota`: algo que dice la página.
 */
const nueva = () => ({ sesion: crypto.randomUUID(), mensajes: [], cuando: Date.now() });

/** La última que se ha leído. Si el navegador no deja guardar, es la única que hay. */
let enMano = nueva();
let sePuedeGuardar = true;

export function leerConversacion() {
  if (!sePuedeGuardar) return enMano;
  try {
    const guardada = JSON.parse(localStorage.getItem(CLAVE) ?? 'null');
    if (Array.isArray(guardada?.mensajes) && Date.now() - guardada.cuando < CADUCA_MS) {
      enMano = guardada;
    } else if (enMano.mensajes.length) {
      // La han borrado en otra pestaña, o ha caducado.
      enMano = nueva();
    }
  } catch {
    sePuedeGuardar = false;
  }
  return enMano;
}

/**
 * Cambia la conversación y la guarda. Con `sesion`, solo si sigue siendo esa: una respuesta que
 * llega después de borrarla no la devuelve.
 */
export function cambiarConversacion(hacer, sesion) {
  const conversacion = leerConversacion();
  if (sesion && conversacion.sesion !== sesion) return;
  hacer(conversacion);
  conversacion.cuando = Date.now();
  conversacion.mensajes = conversacion.mensajes.slice(-MAXIMO_MENSAJES);
  try {
    localStorage.setItem(CLAVE, JSON.stringify(conversacion));
  } catch {
    sePuedeGuardar = false;
  }
}

export function borrarConversacion() {
  enMano = nueva();
  try {
    localStorage.removeItem(CLAVE);
  } catch {
    sePuedeGuardar = false;
  }
}

/** Avisa si otra pestaña cambia la conversación. */
export const alCambiarFuera = (hacer) =>
  addEventListener('storage', ({ key }) => {
    if (key === CLAVE || key === null) hacer();
  });
