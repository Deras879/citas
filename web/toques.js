/** Lo que tarda como mucho el segundo toque de un doble toque, con margen para manos lentas. */
const SE_ASIENTA_MS = 700;

/**
 * Lo que acaba de aparecer o de moverse bajo el dedo no se puede pulsar hasta que se asienta: el
 * segundo toque de un doble toque caería en un botón que nadie ha llegado a leer. Se ve atenuado
 * mientras tanto, y cada toque perdido alarga la espera, por si sigue pulsando.
 *
 * Devuelve lo que hay que llamar cada vez que algo se mueve. El teclado y los lectores de pantalla
 * no pasan por aquí, porque dicen qué botón pulsan y no en qué sitio. Abrir o cerrar un desplegable
 * tampoco espera: no hace nada que no se pueda deshacer con otro toque.
 */
export function frenarToques(...zonas) {
  let hasta = 0;
  let reloj;
  let perdido = false;
  function frenar() {
    hasta = performance.now() + SE_ASIENTA_MS;
    for (const zona of zonas) zona.classList.add('asentando');
    clearTimeout(reloj);
    reloj = setTimeout(() => {
      for (const zona of zonas) zona.classList.remove('asentando');
    }, SE_ASIENTA_MS);
  }
  const asentandose = () => performance.now() < hasta;
  for (const zona of zonas) {
    // Cuenta cuándo se apoya el dedo, no cuándo se levanta.
    zona.addEventListener(
      'pointerdown',
      ({ target }) => {
        perdido = asentandose();
        if (perdido && target.closest('button, a')) frenar();
      },
      true,
    );
    zona.addEventListener(
      'click',
      (evento) => {
        if (!evento.detail || !(perdido || asentandose())) return;
        if (evento.target.closest('summary')) return;
        evento.preventDefault();
        evento.stopImmediatePropagation();
      },
      true,
    );
  }
  return frenar;
}
