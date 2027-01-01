import { hacer, mover } from './listas.js';

/**
 * Lo que se ve de cada mensaje. Todo entra en la página como texto, venga de quien venga: aquí no
 * se interpreta HTML en ningún sitio.
 */

const { telefono, correo } = document.body.dataset;
const CONTACTOS = [
  [telefono, `tel:${telefono.replace(/[^\d+]/g, '')}`],
  [correo, `mailto:${correo}`],
];
/** Lo que se hace de verdad en la agenda se dice en la primera línea. */
const HECHO = /^(?:Cita (?:reservada|movida|cancelada)|Aviso (?:guardado|actualizado))\./;
/** «- Hora: 10:00». Los datos de una cita se leen en columna; las demás listas, seguidas. */
const DATO = /^- (Código|Servicio|Día|Hora|Nombre|Teléfono|Ahora|Pasa a): (.+)$/;
const HORA = /^\d\d:\d\d$/;
const CODIGO = /^[2-9A-Z]{5}-[2-9A-Z]{5}$/;

/** El teléfono y el correo del negocio se pueden pulsar. Nada más se convierte en enlace. */
export function conContactos(texto) {
  for (const [dato, enlace] of CONTACTOS) {
    const donde = texto.indexOf(dato);
    if (donde < 0) continue;
    const contacto = hacer('a', '', dato);
    contacto.href = enlace;
    const detras = texto.slice(donde + dato.length);
    return [...conContactos(texto.slice(0, donde)), contacto, ...conContactos(detras)];
  }
  return texto ? [texto] : [];
}

function ponerBotones(grupo, alPulsar) {
  const caja = hacer('div', 'opciones');
  caja.setAttribute('role', 'group');
  caja.setAttribute('aria-label', grupo.titulo ?? 'Respuestas rápidas');
  if (grupo.titulo) caja.append(hacer('span', 'titulo', grupo.titulo));
  if (grupo.botones.every(({ letrero }) => HORA.test(letrero))) caja.classList.add('horas');
  for (const { letrero, dice, principal } of grupo.botones) {
    const boton = hacer('button', principal ? 'principal' : '', letrero);
    boton.type = 'button';
    boton.addEventListener('click', () => alPulsar(dice, boton));
    caja.append(boton);
  }
  return caja;
}

function ponerCodigo(codigo) {
  const caja = hacer('span', 'codigo');
  const cifras = hacer('strong', '', codigo);
  const boton = hacer('button', '', 'Copiar');
  boton.type = 'button';
  boton.setAttribute('aria-label', 'Copiar el código');
  const estado = hacer('span', 'solo-lector');
  estado.setAttribute('role', 'status');
  let reloj;
  const decir = (letrero, dicho) => {
    clearTimeout(reloj);
    boton.textContent = letrero;
    estado.textContent = dicho;
    mover(boton, [{ transform: 'scale(0.94)' }, {}], { duration: 260 });
    reloj = setTimeout(() => {
      boton.textContent = 'Copiar';
      estado.textContent = '';
    }, 2500);
  };
  boton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(codigo);
      decir('Copiado', 'Código copiado');
    } catch {
      // Sin permiso para el portapapeles: queda seleccionado para copiarlo a mano.
      getSelection().selectAllChildren(cifras);
      decir('Marcado', 'No se ha podido copiar. El código está seleccionado.');
    }
  });
  caja.append(cifras, ' ', boton, estado);
  return caja;
}

function ponerLinea(linea) {
  const [, que, valor] = linea.match(DATO) ?? [];
  if (que) {
    const dato = hacer('p', 'dato');
    dato.append(hacer('span', 'que', `${que}: `));
    if (que === 'Código' && CODIGO.test(valor)) dato.append(ponerCodigo(valor));
    else dato.append(hacer('span', '', valor));
    return dato;
  }
  const parrafo = hacer('p', linea.startsWith('- ') ? 'punto' : '');
  parrafo.append(...conContactos(linea.replace(/^- /, '')));
  return parrafo;
}

/** «Cita reservada.» va aparte y más grande que lo que le sigue. */
function separarHecho(texto) {
  const hecho = texto.match(HECHO)?.[0];
  return hecho ? [hecho, texto.slice(hecho.length).trim()] : ['', texto];
}

/** La respuesta del bot, con los botones en el sitio de la línea que traen o al final. */
export function escribirRespuesta(texto, opciones = [], alPulsar = () => {}) {
  const caja = hacer('div', 'texto');
  const porLinea = new Map(opciones.map((grupo) => [grupo.linea, grupo]));
  const [hecho, resto] = separarHecho(texto);
  if (hecho) caja.append(hacer('p', 'logrado', hecho), '\n');
  for (const bloque of resto.split('\n\n').filter(Boolean)) {
    const parrafo = hacer('div', 'parrafo');
    for (const linea of bloque.split('\n')) {
      const grupo = porLinea.get(linea);
      parrafo.append(grupo ? ponerBotones(grupo, alPulsar) : ponerLinea(linea), '\n');
    }
    caja.append(parrafo);
  }
  const alFinal = porLinea.get(undefined);
  if (alFinal) {
    const botones = ponerBotones(alFinal, alPulsar);
    botones.classList.add('final');
    caja.append(botones);
  }
  return caja;
}
