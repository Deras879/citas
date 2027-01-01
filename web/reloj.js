import { aMinutos } from './fechas.js';
import { mover } from './listas.js';

/**
 * La rueda del día: un reloj cuya cubierta es la jornada. La parte ancha es cuando se abre, cada
 * cita ocupa su trozo y la siguiente lleva el reflectante. La aguja es la de las horas.
 */

const SVG = 'http://www.w3.org/2000/svg';
const RADIO = 86;
/** Separación entre dos citas seguidas, en grados. */
const HUECO = 1.6;

function parte(etiqueta, clase, atributos = {}) {
  const elemento = document.createElementNS(SVG, etiqueta);
  if (clase) elemento.setAttribute('class', clase);
  for (const [cual, valor] of Object.entries(atributos)) elemento.setAttribute(cual, valor);
  return elemento;
}

function punto(grados, radio = RADIO) {
  const giro = ((grados - 90) * Math.PI) / 180;
  return `${(100 + radio * Math.cos(giro)).toFixed(2)} ${(100 + radio * Math.sin(giro)).toFixed(2)}`;
}

function arco(desde, hasta) {
  const fin = Math.max(hasta, desde + 0.5);
  return `M${punto(desde)}A${RADIO} ${RADIO} 0 ${fin - desde > 180 ? 1 : 0} 1 ${punto(fin)}`;
}

/** La rueda sin datos: cubierta, radios, eje y el reflectante del dibujo del taller. */
function armar(svg) {
  const radios = parte('g', 'radios');
  for (let i = 0; i < 12; i++) {
    radios.append(
      parte('path', '', { d: `M${punto(i * 30, 18)}L${punto(i * 30, i % 3 ? 73 : 50)}` }),
    );
  }
  const cifras = parte('g', 'cifras');
  svg.replaceChildren(
    parte('circle', 'llanta', { cx: 100, cy: 100, r: RADIO }),
    parte('g', 'abierto'),
    parte('g', 'ocupado'),
    parte('path', 'reflector', { d: arco(24, 52) }),
    radios,
    cifras,
    parte('path', 'aguja', { d: 'M100 100V30' }),
    parte('circle', 'eje', { cx: 100, cy: 100, r: 12 }),
  );
}

/** Pone un arco por dato y conserva los que ya estaban. Los nuevos se dibujan. */
function ponerArcos(grupo, arcos, conMovimiento) {
  const habia = new Map([...grupo.children].map((uno) => [uno.dataset.clave, uno]));
  for (const { clave, desde, hasta, clase } of arcos) {
    const trazo = habia.get(clave) ?? parte('path', '', { pathLength: 1 });
    habia.delete(clave);
    trazo.setAttribute('d', arco(desde, hasta));
    trazo.setAttribute('class', clase);
    if (trazo.isConnected) continue;
    trazo.dataset.clave = clave;
    grupo.append(trazo);
    if (!conMovimiento) continue;
    mover(
      trazo,
      [
        { strokeDasharray: '1 1', strokeDashoffset: 1 },
        { strokeDasharray: '1 1', strokeDashoffset: 0 },
      ],
      { duration: 700 },
    );
  }
  for (const sobra of habia.values()) sobra.remove();
}

/**
 * `ahora` son los minutos del día, o nada si ese día no es hoy. `siguiente` es el id de la cita que
 * lleva el reflectante.
 */
export function pintarReloj(svg, { tramos, citas, ahora, siguiente, conMovimiento = false }) {
  if (!svg.firstChild) armar(svg);
  const horas = [...tramos, ...citas.map(({ hora, termina }) => ({ abre: hora, cierra: termina }))];
  const abre = Math.min(...horas.map((uno) => aMinutos(uno.abre)));
  const cierra = Math.max(...horas.map((uno) => aMinutos(uno.cierra)));
  // Una jornada de más de doce horas se pisaría a sí misma en un reloj corriente.
  const vuelta = horas.length && cierra - abre > 12 * 60 ? 24 : 12;
  const grados = (minutos) => (minutos / (vuelta * 60)) * 360;

  ponerArcos(
    svg.querySelector('.abierto'),
    tramos.map((tramo) => ({
      clave: `${tramo.abre}-${tramo.cierra}`,
      desde: grados(aMinutos(tramo.abre)),
      hasta: grados(aMinutos(tramo.cierra)),
      clase: '',
    })),
    conMovimiento,
  );
  ponerArcos(
    svg.querySelector('.ocupado'),
    citas.map(({ id, hora, termina }) => ({
      clave: `${id}`,
      desde: grados(aMinutos(hora)) + HUECO / 2,
      hasta: grados(aMinutos(termina)) - HUECO / 2,
      clase:
        id === siguiente
          ? 'siguiente'
          : ahora !== undefined && aMinutos(termina) <= ahora
            ? 'pasada'
            : '',
    })),
    conMovimiento,
  );
  // La siguiente se pinta la última: así ninguna la tapa.
  const marcada = svg.querySelector('.siguiente');
  if (marcada?.nextSibling) marcada.parentNode.append(marcada);

  const cifras = svg.querySelector('.cifras');
  if (cifras.dataset.vuelta !== `${vuelta}`) {
    cifras.dataset.vuelta = `${vuelta}`;
    cifras.replaceChildren(
      ...[0, 1, 2, 3].map((cuarto) => {
        const [x, y] = punto(cuarto * 90, 62).split(' ');
        const cifra = parte('text', '', { x, y });
        cifra.textContent = `${cuarto ? (cuarto * vuelta) / 4 : vuelta}`;
        return cifra;
      }),
    );
  }
  svg.classList.toggle('con-hora', ahora !== undefined);
  if (ahora !== undefined) {
    svg.querySelector('.aguja').style.transform = `rotate(${grados(ahora).toFixed(2)}deg)`;
  }
}

/** Deja la rueda como en el dibujo del taller, sin ninguna cita. */
export const limpiarReloj = (svg) => armar(svg);
