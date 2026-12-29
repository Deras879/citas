/**
 * Fechas como «2027-02-01» y horas como «10:30», siempre las del negocio. Aquí no se mira el reloj
 * de este aparato, que puede estar en otra zona horaria.
 */

const DIA_MS = 24 * 60 * 60_000;
const enUTC = (fecha, hora = '00:00') => Date.parse(`${fecha}T${hora}:00Z`);
const formato = (opciones) => {
  const uno = new Intl.DateTimeFormat('es', { timeZone: 'UTC', ...opciones });
  return (fecha) => uno.format(enUTC(fecha));
};
const conAno = formato({ year: 'numeric' });
const diaLargo = formato({ weekday: 'long', day: 'numeric', month: 'long' });
const diaCorto = formato({ weekday: 'short', day: 'numeric', month: 'short' });
const diaDelMes = formato({ day: 'numeric', month: 'long' });

export const aMinutos = (hora) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));
export const sumarDias = (fecha, dias) =>
  new Date(enUTC(fecha) + dias * DIA_MS).toISOString().slice(0, 10);
/** De 0, lunes, a 6, domingo. */
export const diaDeLaSemana = (fecha) => (new Date(enUTC(fecha)).getUTCDay() + 6) % 7;
export const lunesDe = (fecha) => sumarDias(fecha, -diaDeLaSemana(fecha));
export const mayuscula = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1);

const conSuAno = (texto, fecha, hoy) =>
  fecha.slice(0, 4) === hoy.slice(0, 4) ? texto : `${texto} de ${conAno(fecha)}`;
/** «martes, 2 de febrero», con el año si no es este. */
export const enLargo = (fecha, hoy) => conSuAno(diaLargo(fecha), fecha, hoy);
export const enCorto = (fecha, hoy) => conSuAno(diaCorto(fecha).replace(/[.,]/g, ''), fecha, hoy);

export function semanaDel(lunes, hoy) {
  const domingo = sumarDias(lunes, 6);
  const mismoMes = lunes.slice(0, 7) === domingo.slice(0, 7);
  const desde = mismoMes ? Number(lunes.slice(8)) : diaDelMes(lunes);
  return `Del ${desde} al ${conSuAno(diaDelMes(domingo), domingo, hoy)}`;
}

const minutosEntre = (antes, despues) =>
  (enUTC(despues.fecha, despues.hora) - enUTC(antes.fecha, antes.hora)) / 60_000;

/** Cuánto falta: «en 18 min», «en 2 h 5 min», «mañana» o «el martes, 2 de febrero». */
export function loQueFalta(ahora, cita) {
  if (cita.fecha === ahora.fecha) {
    const minutos = minutosEntre(ahora, cita);
    const horas = Math.floor(minutos / 60);
    const resto = minutos % 60;
    return `en ${[horas && `${horas} h`, resto && `${resto} min`].filter(Boolean).join(' ')}`;
  }
  if (cita.fecha === sumarDias(ahora.fecha, 1)) return 'mañana';
  return `el ${enLargo(cita.fecha, ahora.fecha)}`;
}

/** Cuánto hace: «hace 5 min», «hoy a las 9:10», «ayer a las 18:20» o el día. */
export function loQueHace(ahora, momento) {
  const minutos = minutosEntre(momento, ahora);
  if (minutos < 1) return 'ahora mismo';
  if (minutos < 60) return `hace ${minutos} min`;
  if (momento.fecha === ahora.fecha) return `hoy a las ${momento.hora}`;
  if (momento.fecha === sumarDias(ahora.fecha, -1)) return `ayer a las ${momento.hora}`;
  return `${enCorto(momento.fecha, ahora.fecha)} a las ${momento.hora}`;
}

export function telefonoLegible(telefono) {
  const [, prefijo = '', cifras] = telefono.match(/^(\+34)?(\d{9})$/) ?? [];
  if (!cifras) return telefono;
  return `${prefijo} ${cifras.replace(/(\d{3})(?=\d)/g, '$1 ')}`.trim();
}

/** Lo que dejó escrito el cliente para que le contesten: teléfonos, correos o las dos cosas. */
export const contactosDe = (contacto) =>
  contacto.split(', ').map((uno) => {
    if (/^\+?\d{9,15}$/.test(uno)) return { texto: telefonoLegible(uno), enlace: `tel:${uno}` };
    if (/^[^\s@]+@[^\s@]+$/.test(uno)) {
      return { texto: uno, enlace: `mailto:${encodeURIComponent(uno).replace('%40', '@')}` };
    }
    return { texto: uno };
  });
