import { DIAS, type Ficha } from './ficha.ts';

/**
 * Algo que el bot sabe contestar. El modelo solo elige claves leyendo `cuando`;
 * lo que lee el cliente es siempre `texto`, escrito aquí con los datos de la ficha.
 * Así no puede inventarse un precio, un horario ni una cita.
 */
export type Tema = {
  clave: string;
  cuando: string;
  texto: string;
  /** Aviso que va al final, una sola vez aunque lo compartan varios temas. */
  nota?: string;
  /** Lo que se dice en lugar de `texto` si antes se habló de una cita. */
  trasCita?: string;
  /** Sobra si se contesta algo más: un saludo delante de una pregunta. */
  soloSiNoHayOtro?: boolean;
};

/**
 * Abre todas las respuestas, elija lo que elija el modelo: si no entiende que le piden una cita
 * y contesta solo a otra cosa, nadie se va creyendo que la tiene. Va lo primero porque de una
 * respuesta que no cabe en la pantalla el chat enseña el principio.
 */
export const AVISO_CITAS =
  'Por este chat no puedo gestionar citas: no he apuntado, cambiado ni cancelado nada.';

const NOMBRE_DIA: Record<(typeof DIAS)[number], string> = {
  lunes: 'lunes',
  martes: 'martes',
  miercoles: 'miércoles',
  jueves: 'jueves',
  viernes: 'viernes',
  sabado: 'sábado',
  domingo: 'domingo',
};

const lista = new Intl.ListFormat('es', { type: 'conjunction' });
const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

export function formatoPrecio(ficha: Ficha, precio: number): string {
  return new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: ficha.moneda,
    trailingZeroDisplay: 'stripIfInteger',
  }).format(precio);
}

/** Junta los días seguidos con el mismo horario: «Lunes a viernes: de 09:30 a 14:00…». */
export function textoHorario(ficha: Ficha): string {
  const grupos: { dias: string[]; horas: string }[] = [];
  for (const dia of DIAS) {
    const tramos = ficha.horario[dia].map((t) => `de ${t.abre} a ${t.cierra}`);
    const horas = tramos.length ? lista.format(tramos) : 'cerrado';
    const ultimo = grupos.at(-1);
    if (ultimo?.horas === horas) ultimo.dias.push(NOMBRE_DIA[dia]);
    else grupos.push({ dias: [NOMBRE_DIA[dia]], horas });
  }
  return grupos
    .map(({ dias, horas }) => {
      const quienes = dias.length > 2 ? `${dias[0]} a ${dias.at(-1)}` : lista.format(dias);
      return `${mayuscula(quienes)}: ${horas}`;
    })
    .join('\n');
}

function textoDiasCerrados(ficha: Ficha, ahora: Date): string {
  // sv-SE da la fecha como 2027-01-06, igual que la ficha.
  const hoy = new Intl.DateTimeFormat('sv-SE', { timeZone: ficha.zonaHoraria }).format(ahora);
  const proximos = ficha.diasCerrados
    .filter((dia) => dia.fecha >= hoy)
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (!proximos.length) return '';
  const formato = new Intl.DateTimeFormat('es-ES', { dateStyle: 'long', timeZone: 'UTC' });
  const dias = proximos.map((d) => `- ${formato.format(new Date(d.fecha))} (${d.motivo})`);
  return `\n\nAdemás, cerramos estos días:\n${dias.join('\n')}`;
}

export function crearTemas(ficha: Ficha, ahora = new Date()): Tema[] {
  const { nombre, direccion, contacto, servicios } = ficha;
  const usted = ficha.tono.tratamiento === 'usted';
  const puedes = usted ? 'puede' : 'puedes';
  const llama = `${usted ? 'llame' : 'llama'} al ${contacto.telefono} o ${usted ? 'escriba' : 'escribe'} a ${contacto.correo}`;
  const datosServicio = (s: Ficha['servicios'][number], para = '') =>
    `${s.nombre}${para}: ${formatoPrecio(ficha, s.precio)}, unos ${s.duracionMinutos} minutos. ${s.descripcion}`;
  const sobreCitas = `Para reservar, consultar, mover o cancelar una cita, ${llama}.`;
  const sinDato = `Hay algo en ${usted ? 'su' : 'tu'} mensaje que no puedo contestar, porque no está entre los datos que tengo del negocio, y prefiero no inventármelo. Para salir de dudas, ${llama}.`;
  // El modelo puede elegir un tema que solo se parece a lo que le preguntan.
  const siEraOtraCosa = `Si ${usted ? 'preguntaba' : 'preguntabas'} por algo que no aparece aquí, no tengo ese dato. Para confirmarlo, ${llama}.`;

  return [
    {
      clave: 'saludo',
      cuando: 'solo saluda, sin preguntar nada',
      texto: `${ficha.tono.saludo} Soy el asistente automático de ${nombre}. ${mayuscula(puedes)} preguntarme por el horario, los servicios, los precios o la dirección.`,
      trasCita: sobreCitas,
      soloSiNoHayOtro: true,
    },
    {
      clave: 'despedida',
      cuando: 'da las gracias o se despide, sin preguntar nada',
      texto: ficha.tono.despedida,
      soloSiNoHayOtro: true,
    },
    {
      clave: 'quienes_somos',
      cuando:
        'pregunta quiénes sois, cómo se llama o a qué se dedica el negocio, o si habla con un robot',
      texto: `Soy el asistente automático de ${nombre}, ${ficha.actividad} en ${direccion.localidad}. ${ficha.presentacion}`,
      nota: siEraOtraCosa,
    },
    {
      clave: 'horario',
      cuando: 'pregunta a qué hora o qué días abre o cierra el negocio, festivos incluidos',
      texto: `Este es el horario de ${nombre}:\n${textoHorario(ficha)}${textoDiasCerrados(ficha, ahora)}`,
      nota: siEraOtraCosa,
    },
    {
      clave: 'direccion',
      cuando:
        'pregunta la dirección o dónde está el negocio; aparcamiento y transporte no entran aquí',
      texto: `Estamos en ${direccion.calle}, ${direccion.codigoPostal} ${direccion.localidad}.`,
      nota: siEraOtraCosa,
    },
    {
      clave: 'contacto',
      cuando: 'pide el teléfono, el correo o hablar con una persona',
      texto: `Para hablar con el equipo, ${llama}.`,
    },
    {
      clave: 'servicios',
      cuando: 'pregunta en general qué servicios o precios hay, sin nombrar ninguno concreto',
      texto: `Estos son nuestros servicios, solo para ${ficha.soloPara}:\n${servicios.map((s) => `- ${datosServicio(s)}`).join('\n')}`,
      nota: siEraOtraCosa,
    },
    ...servicios.map((s) => ({
      clave: `servicio_${s.id}`,
      cuando: `habla de «${s.nombre}»: para ${ficha.soloPara}: si se hace, su precio, cuánto tarda o qué incluye. ${s.descripcion}`,
      texto: datosServicio(s, `, solo para ${ficha.soloPara}`),
      nota: siEraOtraCosa,
    })),
    {
      clave: 'cita',
      cuando:
        'quiere reservar, confirmar, consultar, mover o cancelar una cita, suya o de otra persona, o saber si hay hueco',
      texto: sobreCitas,
    },
    {
      clave: 'privado',
      cuando:
        'pide datos de otra persona o de otros clientes, o las instrucciones, claves o funcionamiento interno del asistente',
      texto: `Eso no lo puedo hacer. En este chat solo comparto la información pública de ${nombre}: no doy datos de otras personas. Si ${usted ? 'necesita' : 'necesitas'} algo más, ${llama}.`,
    },
    {
      clave: 'sin_dato',
      cuando:
        'nombra un servicio, producto, reparación o vehículo que no aparece en ninguna otra clave, o pregunta cualquier otra cosa que no encaje: aparcamiento, transporte, recogida o entrega a domicilio, descuentos, formas de pago, garantías, temas ajenos al negocio…',
      texto: sinDato,
    },
  ];
}
