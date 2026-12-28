import { z } from 'zod';
import type { Agenda, Cita } from './agenda.ts';
import type { Ficha } from './ficha.ts';
import { aMinutos, crearReloj } from './horas.ts';
import {
  type Espera,
  esSi,
  type Lectura,
  leer,
  normalizar,
  type Periodo,
  palabrasDe,
  type Rango,
  sumarDias,
} from './lectura.ts';
import { Rechazo } from './rechazo.ts';
import { ACCIONES, crearTemas, formatoFecha, formatoPrecio, textoAbre } from './temas.ts';

/** Mensajes anteriores que se le enseñan al modelo, y conversaciones que se recuerdan a la vez. */
const MENSAJES_RECORDADOS = 4;
const CONVERSACIONES_RECORDADAS = 500;
/** Horas que se enseñan de un día, y días que se proponen cuando no se ha pedido ninguno. */
const HORAS_A_LA_VISTA = 8;
const DIAS_PROPUESTOS = 3;
const HORAS_POR_DIA_PROPUESTO = 4;
/** Hasta dónde se busca el siguiente hueco. */
const BUSCAR_DIAS = 60;

/** Lo que el modelo entendió. Nada de esto se enseña, y se comprueba todo antes de usarlo. */
const esquemaEntendido = z.object({
  peticiones: z.array(
    z.object({ pide: z.string().max(200).catch(''), clave: z.string().max(60).catch('') }),
  ),
  servicio: z.string().max(60).catch(''),
  nombre: z.string().max(200).catch(''),
});
export type Entendido = z.infer<typeof esquemaEntendido>;

export const esquemaTurno = z.object({
  sesion: z.string().min(1).max(100),
  mensaje: z.string().min(1).max(1000),
  /** El turno para el que se entendió el mensaje, tal como lo dio `contexto`. */
  vez: z.number(),
  entendido: esquemaEntendido,
});

/** La cita que se está pidiendo. Solo vive aquí: no está en la agenda hasta el «sí». */
type Borrador = {
  servicio?: string;
  fecha?: string;
  periodo?: Periodo;
  /** Varios días entre los que duda: «el lunes o el martes». */
  dias?: string[];
  /** Los últimos días propuestos: «el miércoles» es el de esa lista. */
  ofrecidas?: string[];
  cualquierDia?: boolean;
  /** Hora elegida y libre la última vez que se miró. */
  hora?: string;
  /** Horas que pidió y aún hay que contrastar con la agenda. */
  horas: string[];
  rango?: Rango;
  elige?: Lectura['elige'];
  /** Lo que ha dicho que no le viene bien, para no volver a ofrecerlo. */
  noPuede: NoPuede;
  nombre?: string;
  telefono?: string;
};

type Hecha = { codigo: string; cita: Cita };

/** Fechas, horas y días de la semana (0 es lunes) rechazados. */
type NoPuede = { fechas: string[]; horas: string[]; dias: number[] };

type Sesion = {
  vez: number;
  historial: { mensaje: string; entendido: Entendido }[];
  borrador?: Borrador;
  /** Lo último que se le preguntó. Con `si`, lo que tiene delante es el resumen de la cita. */
  espera?: Espera;
  /** Lo reservado en esta conversación. */
  hecha?: Hecha;
  /** Las que reservó antes de esa en la misma conversación. */
  anteriores: Hecha[];
  /** Lo que rechazó al pedir la anterior vale también para la siguiente. */
  noPuede?: NoPuede;
  /** Último servicio por el que preguntó, para el «vale, resérvamelo». */
  servicioHablado?: string;
  /** Otros servicios que pidió a la vez: cada cita es para uno, y van detrás de esta. */
  porReservar: string[];
  /** Pidió algo sobre una cita anterior: hay que dejar claro que no se ha tocado. */
  pidioOtraCita: boolean;
};

/** Pide cita con todas las letras, por si el modelo no lo ve. */
const RESERVA =
  /(?<!\b(?:mi|la|una|tu|su|esa|esta|no) )\breserv(?:a|ar|ame|arme|amela|amelo|arla|arlo|emos|o)\b|\b(?:apunta|agenda)(?:me|r|rme|mela|melo)\b|\bponme\b/;
const QUIERE_HUECO =
  /\b(?:quiero|quisiera|querria|queria|necesito|dame|pedir|coger|hazme|tienes|teneis|tienen|hay|habria)\b.{0,25}(?<!\b(?:que|mi|la) )\b(?:cita|hora|hueco|turno)\b/;
const OTRA_MAS = /\b(?:otra|otro|nueva|tambien|ademas|segunda)\b/;
/** Tocar una cita que ya existe. */
const TOCA_CITA =
  /\b(?:cancel|anul|muev|pospon|posponer|aplaz|modific|retras)\p{L}*|\bmover(?:la|lo|me)?\b|\badelantar(?:la|lo|me)?\b|\bcambi\p{L}*\b.{0,15}\b(?:cita|reserva)\b/u;
const LO_DEJA =
  /\b(?:dejalo|dejemoslo|dejarlo|olvidalo|olvidate|cancela(?:lo|la|r)?|anula(?:lo|la|r)?|me lo pienso|lo pensare|no reserv\p{L}+|ya no (?:la |lo )?quiero|no quiero (?:la |ninguna |una )?(?:cita|reserv\p{L}+|nada))\b/u;
/** «Cambia la hora», «el día está mal»: nombra un dato sin dar el nuevo. */
const CAMBIA = /\b(?:cambi\p{L}*|otr[oa]s?|mal|corrig\p{L}*|equivoc\p{L}*|no es|modific\p{L}*)\b/u;
const PREGUNTA =
  /[?¿]|^(?:y )?(?:cuanto|cuanta|cuantos|que|cual|donde|como|cuando|a que hora|teneis|haceis|puedo)\b/;

/** Comienzos que comparten muchos servicios: nombrarlos no es nombrar uno. */
const GENERICAS = new Set(['arreg', 'cambi', 'servi', 'repar', 'revis', 'compl']);
/** Pregunta por la cita que ha hecho aquí. El código postal es otra cosa. */
const PIDE_SU_CITA =
  /\bcodigos?\b(?! postal)|\blocalizador\b|\bmis? (?:citas?|reservas?)\b|\b(?:que hora|que dia|cuando) (?:era|tengo|me toca|habia|tenia|tengo que ir)\b/;
/** Lo que va entre dos servicios cuando se quieren los dos, y cuando uno sustituye al otro. */
const SUMA = /\b(?:y|e|mas|tambien|ademas|luego)\b|[,+&]/;
const SUSTITUYE = /\b(?:vez|lugar|sino|mejor|no|o|u)\b|\bpor (?:el|la|los|las|unos?|unas?) $/;
const VARIAS = /(?<!\b(?:las|los) )\b(?:dos|tres|cuatro|cinco|seis|[2-9]) (\p{L}{4,})/gu;

/** Palabras sueltas que no pueden ser un nombre, aunque el modelo lo diga. */
const NO_ES_NOMBRE = new Set(
  'si no vale ok hola gracias adios buenas buenos dias perfecto claro bueno pues cita hora dia manana tarde noche hoy lunes martes miercoles jueves viernes sabado domingo quiero nada nadie cliente yo mi el la los las un una de del para por a que se me te lo mujer marido hijo hija padre madre hermano hermana amigo amiga persona nombre telefono numero mismo misma mejor otro otra da igual cualquiera primera esa ese esta este quien cual como'.split(
    ' ',
  ),
);

const lista = new Intl.ListFormat('es', { type: 'conjunction' });
const listaO = new Intl.ListFormat('es', { type: 'disjunction' });
const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);
const minuscula = (texto: string) => texto.charAt(0).toLowerCase() + texto.slice(1);

export type Conversaciones = ReturnType<typeof crearConversaciones>;

type Opciones = { ficha: Ficha; agenda: Agenda; ahora?: () => number };

/**
 * Lleva cada conversación: junta lo que falta para la cita, mira la agenda, reserva cuando el
 * cliente dice que sí y escribe todo lo que se le contesta. El modelo solo clasifica el mensaje.
 */
export function crearConversaciones({ ficha, agenda, ahora = Date.now }: Opciones) {
  const { enNegocio } = crearReloj(ficha.zonaHoraria);
  const sesiones = new Map<string, Sesion>();
  const usted = ficha.tono.tratamiento === 'usted';
  const segun = (deTu: string, deUsted: string) => (usted ? deUsted : deTu);
  const llama = `${segun('llama', 'llame')} al ${ficha.contacto.telefono} o ${segun('escribe', 'escriba')} a ${ficha.contacto.correo}`;
  const hoy = () => enNegocio(ahora()).fecha;
  const dia = (fecha: string) => formatoFecha(fecha, hoy());
  const servicioDe = (id: string | undefined) => ficha.servicios.find((uno) => uno.id === id);
  /** Con precios la primera vez; después basta con recordar cuáles son. */
  const preguntarServicio = (repetida: boolean) => {
    if (repetida) {
      return `Me falta saber qué servicio ${segun('necesitas', 'necesita')}: ${listaO.format(ficha.servicios.map((uno) => minuscula(uno.nombre)))}.`;
    }
    const todos = ficha.servicios.map(
      (uno) => `- ${uno.nombre}: ${formatoPrecio(ficha, uno.precio)}`,
    );
    return `¿Qué servicio ${segun('necesitas', 'necesita')}? Son solo para ${ficha.soloPara}:\n${todos.join('\n')}`;
  };

  function sesionDe(clave: string): Sesion {
    const sesion = sesiones.get(clave) ?? {
      vez: 0,
      historial: [],
      porReservar: [],
      anteriores: [],
      pidioOtraCita: false,
    };
    // Se quita y se vuelve a poner para que la primera del mapa sea la más olvidada.
    sesiones.delete(clave);
    sesiones.set(clave, sesion);
    if (sesiones.size > CONVERSACIONES_RECORDADAS) {
      const [masOlvidada = ''] = sesiones.keys();
      sesiones.delete(masOlvidada);
    }
    return sesion;
  }

  /** Lo que el modelo necesita para entender el mensaje siguiente. */
  function contexto(clave: string) {
    const { vez, historial, borrador, espera, hecha, porReservar } = sesionDe(clave);
    const preguntas: Record<Espera, string> = {
      servicio: 'qué servicio quiere',
      dia: 'qué día quiere venir',
      hora: 'a qué hora quiere venir',
      datos: 'su nombre y su teléfono',
      si: 'si confirma los datos de la cita',
      cambio: 'qué quiere cambiar de la cita',
    };
    let situacion = 'No está pidiendo ninguna cita.';
    if (borrador) {
      const servicio = servicioDe(borrador.servicio)?.nombre ?? 'sin decidir';
      situacion = `Está pidiendo una cita. Servicio: ${servicio}. Se le acaba de preguntar ${preguntas[espera ?? 'dia']}.`;
    } else if (hecha) {
      situacion = 'Acaba de reservar una cita en este chat.';
      if (porReservar.length) situacion += ` Le falta pedir otra cita: ${nombres(porReservar)}.`;
    }
    return { vez, situacion, historial };
  }

  function turno({ sesion: clave, mensaje, vez, entendido }: z.infer<typeof esquemaTurno>): string {
    const sesion = sesionDe(clave);
    const respuesta = contestar(sesion, mensaje, entendido, vez === sesion.vez);
    sesion.vez++;
    sesion.historial = [...sesion.historial, { mensaje, entendido }].slice(-MENSAJES_RECORDADOS);
    return respuesta;
  }

  function contestar(
    sesion: Sesion,
    mensaje: string,
    entendido: Entendido,
    alDia: boolean,
  ): string {
    // Lo único que reserva: un «sí» sin más, en respuesta al resumen que tiene delante.
    if (sesion.borrador && sesion.espera === 'si' && alDia && esSi(mensaje)) {
      return reservar(sesion, sesion.borrador);
    }

    const texto = normalizar(mensaje);
    const { borrador, hecha } = sesion;
    const leido = leer(mensaje, {
      hoy: hoy(),
      espera: borrador && sesion.espera,
      periodo: borrador?.periodo,
      ofrecidas: borrador && !borrador.fecha ? borrador.ofrecidas : [],
      elegidas: [borrador?.fecha ?? '', borrador?.hora ?? ''],
    });
    const claves = new Set(entendido.peticiones.map((una) => una.clave));
    const pregunta = PREGUNTA.test(texto);
    const servicioPreguntado = ficha.servicios.find((uno) => claves.has(`servicio_${uno.id}`));
    const cuando = Boolean(
      leido.fechas.length || leido.horas.length || leido.periodo || leido.fechaRara,
    );
    const rechaza = leido.rechaza.length + leido.rechazaDias.length > 0;
    const daDatos = Boolean(
      cuando || rechaza || leido.rango || leido.telefono || leido.descarta.length,
    );
    const reservaClara = RESERVA.test(texto);
    const pideCita = reservaClara || QUIERE_HUECO.test(texto);
    const tocaCita = TOCA_CITA.test(texto);

    // «Ya no quiero el lunes, mejor el martes» cambia la cita; no la deja.
    const cambiaAlgo =
      (cuando && /\b(?:mejor|sino|cambi\p{L}*|pon\p{L}*)\b/u.test(texto)) ||
      Boolean(servicioDe(entendido.servicio) && entendido.servicio !== borrador?.servicio);
    if (borrador && LO_DEJA.test(texto) && !cambiaAlgo) return dejar(sesion);
    // Un «no» al resumen puede ser solo que algo está mal: se pregunta antes de tirarlo todo.
    const soloNo = sesion.espera === 'si' && /^(?:pues )?no[.!]*$/.test(texto);
    if (borrador && claves.has('dejarlo') && !daDatos && !pideCita && !soloNo) return dejar(sesion);

    const partes: string[] = [];
    // Su código lo tiene que poder pedir siempre, lo entienda el modelo como lo entienda.
    const pideLaSuya = Boolean(hecha) && !tocaCita && PIDE_SU_CITA.test(texto);
    if (hecha && borrador && pideLaSuya && !daDatos) {
      for (const clave of ['sin_dato', 'privado', 'cita_existente']) claves.delete(clave);
      partes.push(yaReservada(sesion, hecha));
    }
    if (!hecha && pregunta && !tocaCita && /\b(?:codigos?(?! postal)|localizador)\b/.test(texto)) {
      if (!borrador) return sinCodigo();
      for (const clave of ['sin_dato', 'privado', 'cita_existente']) claves.delete(clave);
      partes.push(sinCodigo());
    }
    const sobreOtra =
      claves.has('cita_existente') || (tocaCita && /\b(cita|reserva)\b/.test(texto));
    if (
      !borrador &&
      !hecha &&
      sobreOtra &&
      (tocaCita || !(claves.has('reservar') || reservaClara))
    ) {
      sesion.pidioOtraCita = true;
      sesion.espera = undefined;
      return sobreCitaExistente();
    }

    let siguiente: Borrador | undefined;
    if (!borrador && hecha) {
      // «Y ahora el pinchazo, a las 11:15»: nombra otro servicio o le quedaba uno por reservar.
      const nombraOtro = nombrados(texto).some((id) => id !== hecha.cita.servicio.id);
      const pideOtro =
        !CAMBIA.test(texto) &&
        !/\bmejor\b/.test(texto) &&
        (claves.has('reservar') || (daDatos && !pregunta)) &&
        (nombraOtro || (daDatos && sesion.porReservar.length > 0));
      const quiereOtra =
        !tocaCita &&
        (pideOtro ||
          (OTRA_MAS.test(texto) && (claves.has('reservar') || pideCita)) ||
          (pideCita && (daDatos || Boolean(entendido.servicio))));
      if (quiereOtra) siguiente = empezarOtra(sesion, hecha, texto, leido);
      else {
        const suya = pideLaSuya || sobreOtra || tocaCita || pideCita || claves.has('reservar');
        const seDespide = claves.has('despedida') && !tocaCita && !daDatos;
        if ((suya || claves.has('confirmar') || esSi(mensaje)) && !seDespide) {
          if (tocaCita || (daDatos && !pideLaSuya)) return noSePuedeCambiar(sesion, hecha);
          const deOtraPersona =
            /\bde (?:mi (?!cita|reserva)\p{L}+|(?!mis?\b|la\b|el\b)\p{L}+ \p{L}+)/u.test(texto);
          const porLaSuya =
            !deOtraPersona && (pideLaSuya || /\b(?:mis?|me|tengo|ya esta)\b/.test(texto));
          return (sobreOtra || deOtraPersona) && !porLaSuya
            ? `${yaReservada(sesion, hecha)}\n\n${soloLaDeAqui()}`
            : `${yaReservada(sesion, hecha)}${loQueFalta(sesion)}`;
        }
      }
    }

    // «Puesta a punto, esta semana no puedo»: pide cita aunque el modelo solo oiga el «no».
    const pidePeroNo =
      rechaza && !borrador && !hecha && !pregunta && !sobreOtra ? nombradoEn(texto) : undefined;
    const sigueOferta = !borrador && Boolean(sesion.servicioHablado) && !pregunta;
    const quiere =
      Boolean(borrador ?? siguiente ?? pidePeroNo) ||
      claves.has('reservar') ||
      (pideCita && !claves.has('privado')) ||
      // «¿Cuánto es la puesta a punto el jueves?»: el modelo a veces solo ve la pregunta.
      (cuando && Boolean(servicioPreguntado)) ||
      (sigueOferta && (esSi(mensaje) || (cuando && !claves.has('sin_dato'))));

    if (borrador && claves.has('cita_existente') && !daDatos && !pideCita) {
      partes.push(sobreCitaExistente());
    }

    if (servicioPreguntado) sesion.servicioHablado = servicioPreguntado.id;
    const cita = borrador ??
      siguiente ?? {
        horas: [],
        noPuede: nada(),
        servicio: pidePeroNo,
        ...datosDeAntes(hecha),
      };
    const cambios = quiere ? apuntar({ sesion, cita, mensaje, texto, leido, entendido }) : [];
    partes.push(...informar({ claves, texto, leido, pregunta, quiere, cita, cambios }));

    if (!quiere) {
      // «¿Ya está?», tras pedir que se cancele algo: ni un saludo ni una despedida contestan a eso.
      const cortesia = [...claves].every((una) => una === 'saludo' || una === 'despedida');
      if (sesion.pidioOtraCita && pregunta && cortesia) return sobreCitaExistente();
      if (sesion.pidioOtraCita) partes.unshift(nadaTocado());
      else if (!partes.length || (cuando && !claves.has('horario'))) partes.push(sinCita(hecha));
      else if (servicioPreguntado && claves.size === 1) partes.push(oferta());
      return partes.join('\n\n');
    }

    // Un «no» al resumen, sin decir qué está mal.
    const niega = /^(?:pues )?(?:que )?no\b/.test(texto);
    if (borrador && sesion.espera === 'si' && niega && !cambios.length && !partes.length) {
      sesion.espera = 'cambio';
      return `De acuerdo, no la reservo. ¿Qué ${segun('cambias', 'cambia')}: el servicio, el día, la hora, el nombre o el teléfono? Si ${segun('prefieres', 'prefiere')} dejarlo, ${segun('dímelo', 'dígamelo')}.`;
    }

    sesion.borrador = cita;
    sesion.pidioOtraCita = false;
    const listar = claves.has('servicios');
    const paso = pasoSiguiente(sesion, cita, listar);
    const atascado = borrador && !cambios.length && !partes.length && !listar;
    if (atascado && sesion.espera === 'si') {
      partes.push(
        claves.has('confirmar') || /^si\b/.test(texto)
          ? `La cita aún no está reservada. Si está todo bien, ${segun('contesta', 'conteste')} solo «sí».`
          : 'No he entendido qué hay que cambiar, así que la cita sigue igual y aún sin reservar.',
      );
    } else if (atascado) partes.push('La cita aún no está reservada: me falta un dato.');
    return [...partes, ...cambios.filter(Boolean), paso].join('\n\n');
  }

  /**
   * Pasa a la cita lo que el mensaje aporta. Devuelve una entrada por cambio: con texto si hay
   * algo que aclarar, y vacía si basta con seguir.
   */
  function apuntar(datos: {
    sesion: Sesion;
    cita: Borrador;
    mensaje: string;
    texto: string;
    leido: Lectura;
    entendido: Entendido;
  }): string[] {
    const { sesion, cita, mensaje, texto, leido, entendido } = datos;
    const claves = new Set(entendido.peticiones.map((una) => una.clave));
    const cambios: string[] = [];
    const pregunta = PREGUNTA.test(texto);

    // Servicio. Para cambiar uno ya elegido, el mensaje tiene que nombrarlo.
    const teniaServicio = Boolean(cita.servicio);
    const elegido = servicioDe(entendido.servicio);
    // «Pues hazme ese», después de preguntar por otro, y «la primera», después de ver la lista.
    const acabaDePreguntarlo = sesion.historial
      .at(-1)
      ?.entendido.peticiones.some((una) => una.clave === `servicio_${sesion.servicioHablado}`);
    const senalado =
      acabaDePreguntarlo &&
      /\b(?:ese|esa|eso)\b(?! (?:dia|hora|nombre|telefono|semana|tarde|manana))/.test(texto) &&
      !leido.fechas.length &&
      !leido.horas.length &&
      !pregunta &&
      !elegido;
    const puesto =
      /^(?:el|la) (primer|segund|tercer|cuart|ultim)[oa]?[.!]?$/.exec(texto)?.[1] ?? '';
    const ordinal = ['primer', 'segund', 'tercer', 'cuart', 'ultim'].indexOf(puesto);
    if (senalado && claves.has('reservar') && sesion.servicioHablado && cita.servicio) {
      if (cita.servicio !== sesion.servicioHablado) {
        cita.servicio = sesion.servicioHablado;
        cambios.push('');
      }
    } else if (sesion.espera === 'servicio' && !elegido && ordinal >= 0) {
      cita.servicio = ficha.servicios.at(ordinal === 4 ? -1 : ordinal)?.id;
      cambios.push('');
    } else if (sesion.espera === 'servicio' && !elegido && entendido.servicio !== 'otro') {
      cita.servicio = nombradoEn(texto);
      if (cita.servicio) cambios.push('');
    }
    const soloPregunta =
      pregunta && !claves.has('reservar') && [...claves].some((c) => c.startsWith('servicio'));
    const deAntes = cita.servicio;
    const juntos = soloPregunta ? [] : serviciosJuntos(texto, deAntes);
    if (juntos.length) {
      const primero = deAntes && juntos.includes(deAntes) ? deAntes : juntos[0];
      cita.servicio = primero;
      const demas = juntos.filter((id) => id !== primero);
      sesion.porReservar = [...new Set([...sesion.porReservar, ...demas])];
      cambios.push(
        `Cada cita es para un solo servicio. Vamos con ${nombres([primero ?? ''])} y, al terminar, con ${nombres(demas)}.`,
      );
    } else if (elegido && elegido.id !== cita.servicio && !(soloPregunta && cita.servicio)) {
      if (!cita.servicio || nombra(texto, elegido)) {
        cita.servicio = elegido.id;
        cambios.push('');
      }
    } else if (entendido.servicio === 'otro' && !cita.servicio && !claves.has('sin_dato')) {
      cambios.push('Ese servicio no está entre los que ofrecemos.');
    } else if (!cita.servicio && entendido.servicio !== 'otro' && sesion.servicioHablado) {
      cita.servicio = sesion.servicioHablado;
    }

    // «Primero la puesta a punto»: el que estaba pasa a la cola.
    const loCambia = deAntes && cita.servicio !== deAntes && sesion.porReservar.length;
    if (loCambia && /\b(?:primero|antes)\b/.test(texto)) sesion.porReservar.push(deAntes);
    if (/\b(?:solo|solamente)\b/.test(texto) && nombrados(texto).length) sesion.porReservar = [];
    sesion.porReservar = sesion.porReservar.filter((id) => id !== cita.servicio);
    if (!juntos.length && !soloPregunta && pideVarias(leido.resto)) {
      cambios.push(
        `Reservo las citas de una en una: al terminar esta, ${segun('puedes', 'puede')} pedirme la siguiente.`,
      );
    }

    // «Ninguna», «a esa hora no puedo», «ese día no»: hablan de lo que se le acaba de ofrecer.
    const ninguna = /\bningun[oa]?\b(?! dia)/.test(texto);
    const rechaza = (una: string | undefined) => {
      if (!una) return;
      leido.rechaza.push(una);
      leido.descarta.push(una);
    };
    if (ninguna && sesion.espera === 'dia') cita.ofrecidas?.forEach(rechaza);
    if (ninguna && sesion.espera === 'hora') {
      if (cita.horas.length) cita.horas.forEach(rechaza);
      else rechaza(cita.fecha);
    }
    if (/\b(?:no|tampoco|imposible|mal|fatal)\b/.test(texto) && !leido.fechas.length) {
      if (/\besa hora\b/.test(texto)) rechaza(cita.hora);
      if (/\bese dia\b/.test(texto)) rechaza(cita.fecha);
    }

    // Preguntar si abren un día no es pedir la cita para ese día.
    const preguntaHorario =
      pregunta && claves.has('horario') && !claves.has('reservar') && Boolean(cita.fecha);
    if (!preguntaHorario) cambios.push(...apuntarMomento(cita, leido));

    if (leido.telefono) {
      cita.telefono = leido.telefono;
      cambios.push('');
    } else if (leido.telefonoMal) {
      cambios.push(
        'Ese teléfono no parece completo: necesito las nueve cifras, o el prefijo si es de fuera.',
      );
    }

    const nombre = nombreDicho({
      mensaje,
      texto,
      leido,
      propuesto: entendido.nombre,
      loEspera: sesion.espera === 'datos',
      // Mientras solo se informa, un nombre suelto puede ser de cualquiera.
      actual: cita.nombre,
      pregunta,
    });
    if (nombre && nombre !== cita.nombre) {
      cita.nombre = nombre;
      cambios.push('');
    }

    if (entendido.servicio === 'otro' && teniaServicio && !cambios.length && !pregunta) {
      cambios.push(
        `Ese servicio no está entre los que ofrecemos, así que dejo el que ${segun('habías', 'había')} elegido.`,
      );
    }

    // «Cambia la hora», sin decir cuál: se olvida ese dato y se vuelve a preguntar.
    const pideCambio = pregunta
      ? /\b(?:cambi|modific|corrig)|\botr[oa]s? (?:horas?|dias?|fecha|servicio|nombre|telefono)\b/
      : CAMBIA;
    if (!cambios.length && (sesion.espera === 'cambio' || pideCambio.test(texto))) {
      const quita = (palabra: RegExp, hacer: () => void) => {
        if (!palabra.test(texto)) return;
        hacer();
        cambios.push('');
      };
      quita(/\bservicio\b/, () => {
        cita.servicio = undefined;
        sesion.servicioHablado = undefined;
      });
      quita(/\b(?:dia|fecha)\b/, () => {
        cita.fecha = undefined;
        quitarHora(cita);
      });
      quita(/\bhoras?\b/, () => quitarHora(cita));
      quita(/\bnombre\b/, () => {
        cita.nombre = undefined;
      });
      quita(/\b(?:telefono|numero|movil)\b/, () => {
        cita.telefono = undefined;
      });
    }
    return cambios;
  }

  function quitarHora(cita: Borrador): void {
    cita.hora = undefined;
    cita.horas = [];
    cita.rango = undefined;
    cita.elige = undefined;
  }

  function apuntarMomento(cita: Borrador, leido: Lectura): string[] {
    const cambios: string[] = [];
    if (leido.cualquierDia && !cita.fecha) cita.cualquierDia = true;
    if (apuntarRechazos(cita, leido)) cambios.push('');
    const [fecha, ...masFechas] = leido.fechas;
    if (leido.fechaRara) {
      // Quería otro día y no se sabe cuál: el que había ya no vale.
      cita.fecha = undefined;
      cita.dias = undefined;
      cambios.push(leido.fechaRara);
    } else if (fecha && masFechas.length) {
      cita.fecha = undefined;
      cita.dias = leido.fechas;
      cambios.push('');
    } else if (fecha) {
      cita.fecha = fecha;
      cita.periodo = undefined;
      cita.dias = undefined;
      cambios.push('');
    } else if (leido.periodo) {
      cita.periodo = leido.periodo;
      cita.dias = undefined;
      cita.fecha = undefined;
      cambios.push('');
    } else if (cita.fecha && (leido.descarta.includes(cita.fecha) || !vale(cita, cita.fecha))) {
      cita.fecha = undefined;
      // La hora que quería sirve para buscar otro día.
      if (cita.hora) cita.horas = [cita.hora];
      cita.hora = undefined;
      cambios.push('');
    }
    // Dudaba entre dos días y ha dicho que uno no.
    const quedan = cita.dias?.filter((una) => vale(cita, una));
    if (quedan && quedan.length < (cita.dias?.length ?? 0)) {
      cita.dias = quedan.length > 1 ? quedan : undefined;
      if (quedan.length === 1) cita.fecha = quedan[0];
    }

    // «A las 10 no», de las dos que se le ofrecían, deja la otra.
    if (!leido.horas.length)
      cita.horas = cita.horas.filter((una) => !cita.noPuede.horas.includes(una));

    // «¿Las 08:00 o las 20:00?», «de la tarde»: se queda con las que encajan de las pendientes.
    const encajan = leido.rango
      ? cita.horas.filter((hora) => dentro(hora, leido.rango))
      : cita.servicio && cita.fecha
        ? cita.horas
        : [];
    if (!leido.horas.length && (leido.rango || leido.elige) && encajan.length) {
      const unica = leido.elige === 'ultima' ? encajan.slice(-1) : encajan.slice(0, 1);
      cita.horas = leido.elige ? unica : encajan;
      cambios.push('');
    } else if (
      cita.hora &&
      leido.rango &&
      dentro(cita.hora, leido.rango) &&
      !leido.horas.length &&
      !leido.elige
    ) {
      // La que ya tenía encaja en ese rato: no hay nada que volver a preguntar.
      cambios.push('');
    } else if (leido.horas.length || leido.rango || leido.elige) {
      // Tras hablar de la tarde, «a primera hora» es la primera de la tarde. Una hora de otro rato
      // lo cambia.
      const mismoRato = leido.elige || leido.horas.some((hora) => dentro(hora, cita.rango));
      const rango = leido.rango ?? (mismoRato ? cita.rango : undefined);
      quitarHora(cita);
      cita.horas = leido.horas;
      cita.rango = rango;
      cita.elige = leido.elige;
      cambios.push('');
    } else if (cita.hora && leido.descarta.includes(cita.hora)) {
      quitarHora(cita);
      cambios.push('');
    }
    return cambios;
  }

  const diaDeLaSemana = (fecha: string) => (new Date(`${fecha}T00:00:00Z`).getUTCDay() + 6) % 7;
  /** Si el cliente no ha dicho que ese día no puede. */
  const vale = ({ noPuede }: Borrador, fecha: string) =>
    !noPuede.fechas.includes(fecha) && !noPuede.dias.includes(diaDeLaSemana(fecha));

  /** Recuerda lo que rechaza, y olvida el rechazo de lo que ahora pide. */
  function apuntarRechazos(cita: Borrador, leido: Lectura): boolean {
    const { noPuede } = cita;
    const pedidos = new Set(leido.fechas.map(diaDeLaSemana));
    // Dudando entre varios lunes, «el lunes 8 no» o «ese lunes no» no quita los demás.
    const repetidos = (dia: number) =>
      (cita.dias ?? []).filter((una) => diaDeLaSemana(una) === dia).length > 1;
    cita.noPuede = {
      fechas: [
        ...noPuede.fechas.filter((una) => !leido.fechas.includes(una)),
        ...leido.rechaza.filter((una) => una.includes('-')),
      ],
      horas: [
        ...noPuede.horas.filter((una) => !leido.horas.includes(una)),
        ...leido.rechaza.filter((una) => una.includes(':')),
      ],
      dias: [
        ...noPuede.dias.filter((dia) => !pedidos.has(dia)),
        ...leido.rechazaDias.filter((dia) => !pedidos.has(dia) && !repetidos(dia)),
      ],
    };
    return leido.rechaza.length + leido.rechazaDias.length > 0;
  }

  /** El comienzo de cada palabra larga: «pinchazos» y «pinchado» se parecen a «pinchazo». */
  const raices = (texto: string) =>
    new Set(palabrasDe(texto).flatMap((p) => (p.length > 3 ? [p.slice(0, 5)] : [])));

  /** Los servicios que nombra el mensaje, en orden y con el sitio que ocupa cada uno. */
  function menciones(texto: string): { id: string; inicio: number; fin: number }[] {
    const suyas = ficha.servicios.map(({ id, nombre }) => ({ id, raices: raices(nombre) }));
    const vistas: { id: string; inicio: number; fin: number }[] = [];
    // «A las 10 en punto» no es una puesta a punto.
    const limpio = texto.replace(/\ben punto\b/g, (hueco) => ' '.repeat(hueco.length));
    for (const m of limpio.matchAll(/[\p{L}\p{N}]{4,}/gu)) {
      const raiz = m[0].slice(0, 5);
      const [uno, ...mas] = suyas.filter((servicio) => servicio.raices.has(raiz));
      if (!uno || mas.length || GENERICAS.has(raiz)) continue;
      const fin = m.index + m[0].length;
      const ya = vistas.find(({ id }) => id === uno.id);
      if (!ya) vistas.push({ id: uno.id, inicio: m.index, fin });
      else if (ya === vistas.at(-1)) ya.fin = fin;
    }
    return vistas;
  }
  const nombrados = (texto: string) => menciones(texto).map(({ id }) => id);

  /** Los servicios que pide a la vez, si son más de uno: «un pinchazo y una puesta a punto». */
  function serviciosJuntos(texto: string, actual: string | undefined): string[] {
    const vistas = menciones(texto);
    const [primera] = vistas;
    if (!primera || /\b(?:solo|solamente)\b/.test(texto)) return [];
    if (vistas.length === 1) {
      const suma = actual && primera.id !== actual && /\b(?:tambien|ademas)\b/.test(texto);
      return suma ? [actual, primera.id] : [];
    }
    const sumados = vistas.every(({ inicio }, i) => {
      const anterior = vistas[i - 1];
      if (!anterior) return true;
      const entre = texto.slice(anterior.fin, inicio);
      return SUMA.test(entre) && !SUSTITUYE.test(entre);
    });
    return sumados ? vistas.map(({ id }) => id) : [];
  }

  /** «Tres pinchazos», «dos bicis»: más de una cita del mismo servicio. */
  function pideVarias(texto: string): boolean {
    const cosas = [ficha.soloPara, ...ficha.servicios.map((uno) => uno.nombre)].join(' ');
    const comienzos = new Set(
      palabrasDe(cosas).flatMap((p) => (p.length > 3 ? [p.slice(0, 4)] : [])),
    );
    return [...texto.matchAll(VARIAS)].some((m) => comienzos.has((m[1] ?? '').slice(0, 4)));
  }

  /** La cita que sigue a otra ya hecha: conserva quién es y, si quedaba en cola, el día. */
  function empezarOtra(sesion: Sesion, hecha: Hecha, texto: string, leido: Lectura): Borrador {
    const enCola = nombrados(texto).find((id) => sesion.porReservar.includes(id));
    const seguida =
      sesion.porReservar.length > 0 || /\b(?:despues|luego|a continuacion|mismo dia)\b/.test(texto);
    const otroDia = leido.fechas.length || leido.periodo || leido.fechaRara;
    return {
      horas: [],
      noPuede: sesion.noPuede ?? nada(),
      ...datosDeAntes(hecha),
      servicio: enCola ?? sesion.porReservar[0],
      fecha: seguida && !otroDia ? hecha.cita.fecha : undefined,
    };
  }

  const nada = (): NoPuede => ({ fechas: [], horas: [], dias: [] });
  const nombres = (ids: string[]) =>
    lista.format(ids.map((id) => minuscula(servicioDe(id)?.nombre ?? '')));

  /** El único servicio con una palabra de su nombre en el mensaje, por si el modelo no lo vio. */
  function nombradoEn(texto: string): string | undefined {
    const [uno, ...mas] = nombrados(texto);
    return mas.length ? undefined : uno;
  }

  /** Si el mensaje comparte alguna palabra con el nombre o la descripción del servicio. */
  function nombra(texto: string, servicio: Ficha['servicios'][number]): boolean {
    const suyas = raices(`${servicio.nombre} ${servicio.descripcion}`);
    return [...raices(texto)].some((raiz) => suyas.has(raiz));
  }

  /**
   * El nombre tal como lo escribió el cliente. El modelo dice cuál es, pero solo vale si está en
   * el mensaje.
   */
  function nombreDicho(datos: {
    mensaje: string;
    texto: string;
    leido: Lectura;
    propuesto: string;
    loEspera: boolean;
    actual: string | undefined;
    pregunta: boolean;
  }): string | undefined {
    const { mensaje, texto, leido, propuesto, loEspera, actual, pregunta } = datos;
    const seNombra = /\b(?:me llamo|nombre|a nombre de|soy|pon(?:la|lo)?(?: a)?)\b/.test(texto);
    const escritas = mensaje.match(/[\p{L}\p{M}'’-]+/gu) ?? [];
    const simples = escritas.map((una) => palabrasDe(una).join(''));
    const enElMensaje = (nombre: string[]) => {
      if (!nombre.length || nombre.length > 6) return undefined;
      if (nombre.every((palabra) => NO_ES_NOMBRE.has(palabra))) return undefined;
      const servicios = ficha.servicios.flatMap((uno) => palabrasDe(uno.nombre));
      if (nombre.every((palabra) => servicios.includes(palabra))) return undefined;
      while (['soy', 'me', 'llamo', 'nombre', 'a', 'de'].includes(nombre[0] ?? '')) nombre.shift();
      if (!nombre.length) return undefined;
      const inicio = simples.findIndex((_, i) =>
        nombre.every((palabra, j) => simples[i + j] === palabra),
      );
      if (inicio < 0) return undefined;
      const tal = escritas.slice(inicio, inicio + nombre.length).join(' ');
      const bonito = tal === tal.toLowerCase() ? tal.split(' ').map(mayuscula).join(' ') : tal;
      return bonito.slice(0, 80);
    };
    const delModelo = enElMensaje(
      (propuesto.match(/[\p{L}\p{M}'’-]+/gu) ?? []).map((una) => palabrasDe(una).join('')),
    );
    // Para cambiar uno ya dado tiene que presentarse, completarlo o estar dando sus datos.
    const loCompleta =
      delModelo && actual && palabrasDe(delModelo).includes(palabrasDe(actual)[0] ?? '');
    if (actual && !seNombra && !loEspera && !loCompleta) return undefined;
    // Se le ha pedido el nombre y contesta con él y poco más. El modelo a veces deja fuera el
    // apellido: vale lo que escribió.
    const palabras = palabrasDe(leido.resto).filter(
      (palabra) => !['y', 'telefono', 'es', 'movil', 'numero'].includes(palabra),
    );
    while (NO_ES_NOMBRE.has(palabras[0] ?? '') || palabras[0] === 'soy') palabras.shift();
    while (NO_ES_NOMBRE.has(palabras.at(-1) ?? '')) palabras.pop();
    const soloNombre =
      loEspera && !pregunta && palabras.length <= 4 && !/^no\b/.test(texto) && !CAMBIA.test(texto);
    const suelto =
      soloNombre && !palabras.some((p) => NO_ES_NOMBRE.has(p) && !['de', 'la', 'del'].includes(p))
        ? enElMensaje([...palabras])
        : undefined;
    const juntoAlTelefono = mensaje.match(
      /((?:\p{Lu}[\p{L}\p{M}'’-]+ ?){2,4})[,.:]? *\+?\d{3}/u,
    )?.[1];
    if (delModelo) {
      return suelto?.startsWith(delModelo) ? suelto : conApellidos(delModelo, mensaje);
    }
    if (pregunta) return undefined;

    const presentado = texto.match(
      /\b(?:me llamo|mi nombre es|a nombre de)\s+((?:\p{L}+\s?){1,4})/u,
    )?.[1];
    if (presentado) {
      // «A nombre de mi mujer, Lucía»: se saltan las palabras que no son de un nombre.
      const suyas = palabrasDe(presentado);
      const inicio = suyas.findIndex((palabra) => !NO_ES_NOMBRE.has(palabra));
      return inicio < 0 ? undefined : enElMensaje(suyas.slice(inicio));
    }
    if (actual) return undefined;
    // «Iker Sal 600 000 001». Sin el modelo, solo vale si está escrito como un nombre o junto al
    // teléfono: «cuando puedas» o «justo después» no lo son.
    if (juntoAlTelefono && leido.telefono) return enElMensaje(palabrasDe(juntoAlTelefono));
    const comoNombre = suelto && /^\p{Lu}\S* \p{Lu}/u.test(suelto) && mensaje.includes(suelto);
    return comoNombre || leido.telefono ? suelto : undefined;
  }

  /**
   * El modelo a veces solo devuelve el nombre de pila. Se sigue leyendo lo que hay detrás mientras
   * parezca un apellido: con mayúscula, o en minúscula si acaba justo en el teléfono.
   */
  function conApellidos(nombre: string, mensaje: string): string {
    // Palabra entera: «mañana» también lleva dentro un «ana».
    const [sitio] = mensaje.matchAll(
      new RegExp(`(?<!\\p{L})${nombre.replaceAll(' ', '\\s+')}(?!\\p{L})`, 'giu'),
    );
    if (!sitio) return nombre;
    const detras = mensaje.slice(sitio.index + sitio[0].length);
    const APELLIDO = "((?: (?:de|del|la|las|los|y))*) (MAYUS[\\p{L}\\p{M}'’-]+)";
    const buscar = (patron: string) => detras.match(new RegExp(patron, 'u'))?.[0] ?? '';
    const conMayuscula = buscar(`^(?:${APELLIDO.replace('MAYUS', '\\p{Lu}')}){1,3}`);
    const hastaElTelefono = buscar(
      `^(?:${APELLIDO.replace('MAYUS', '\\p{L}')}){1,3}(?=[,.:]? *\\+?\\d{3})`,
    );
    const sigue = conMayuscula || hastaElTelefono;
    const palabras = sigue.trim().split(' ').filter(Boolean);
    const particula = /^(?:de|del|la|las|los|y)$/i;
    const otraCosa = new Set(['tel', 'tlf', 'telf', 'telefono', 'movil', 'es', 'numero', 'el']);
    const hasta = palabras.findIndex((una) => {
      const simple = palabrasDe(una).join('');
      return !particula.test(una) && (NO_ES_NOMBRE.has(simple) || otraCosa.has(simple));
    });
    const suyos = hasta < 0 ? palabras : palabras.slice(0, hasta);
    while (particula.test(suyos.at(-1) ?? '')) suyos.pop();
    const conMayusculas = (una: string) => (particula.test(una) ? una : mayuscula(una));
    return [nombre, ...suyos.map(conMayusculas)].join(' ').slice(0, 80);
  }

  /** En una segunda cita no hace falta repetir quién es: saldrá en el resumen y puede cambiarlo. */
  function datosDeAntes(hecha: Sesion['hecha']): Partial<Borrador> {
    return hecha ? { nombre: hecha.cita.nombre, telefono: hecha.cita.telefono } : {};
  }

  /** Los textos de la ficha que responden a lo que pregunta. */
  function informar(datos: {
    claves: Set<string>;
    texto: string;
    leido: Lectura;
    pregunta: boolean;
    quiere: boolean;
    cita: Borrador;
    cambios: string[];
  }): string[] {
    const { claves, texto, leido, pregunta, quiere, cita, cambios } = datos;
    const temas = crearTemas(ficha, new Date(ahora()));
    // «Al jueves, ¿cuánto es?»: aunque el modelo solo vea la cita, el precio se contesta.
    const precio = /\b(?:cuanto(?! antes)|cuesta|precio|tarda|dura|incluye|cobr\p{L}+)\b/u;
    const preguntaPrecio = pregunta && precio.test(texto);
    const deOtro = [...claves].some((clave) => clave.startsWith('servicio'));
    const elegidos = temas.filter((tema) => {
      if (quiere && preguntaPrecio && !deOtro && tema.clave === `servicio_${cita.servicio}`) {
        return true;
      }
      if (!claves.has(tema.clave)) return false;
      if (!quiere) return true;
      // Pidiendo cita, el modelo marca además el servicio o el horario aunque no los pregunte.
      if (tema.clave.startsWith('servicio')) {
        if (tema.clave === 'servicios' && !cita.servicio) return false;
        const otro = tema.clave !== `servicio_${cita.servicio}`;
        return preguntaPrecio || (pregunta && (otro || !claves.has('reservar')));
      }
      if (tema.clave === 'horario') {
        return pregunta && /\b(?:abr\p{L}+|cierr\p{L}+|cerr\p{L}+|horarios?)\b/u.test(texto);
      }
      if (tema.clave === 'sin_dato') return pregunta || !cambios.length;
      return true;
    });
    const utiles = elegidos.filter((tema) => !tema.soloSiNoHayOtro);
    let finales = utiles;
    const soloAcciones = !elegidos.length && ACCIONES.some(({ clave }) => claves.has(clave));
    if (!utiles.length && !quiere && !soloAcciones) {
      const [primero] = elegidos;
      const sinDato = temas.find((tema) => tema.clave === 'sin_dato');
      finales = [primero ?? sinDato].filter((tema) => tema !== undefined);
    }
    const textos = finales.map((tema) => tema.texto);
    if (finales.some((tema) => tema.clave === 'horario')) {
      textos.unshift(...leido.fechas.map((fecha) => textoAbre(ficha, fecha, hoy())));
    }
    if (finales.some((tema) => tema.clave === 'sin_dato')) return textos;
    // Pidiendo cita, el resumen va debajo y la nota lo alejaría.
    const conNota = finales.filter((tema) => !quiere || !tema.clave.startsWith('servicio'));
    const notas = conNota.flatMap((tema) => tema.nota ?? []);
    return [...textos, ...new Set(notas)];
  }

  /** Mira qué falta y lo pide. Todas las horas que nombra salen de la agenda. */
  function pasoSiguiente(sesion: Sesion, cita: Borrador, listar = false): string {
    const servicio = servicioDe(cita.servicio);
    const avisos: string[] = [];
    let desde = hoy();

    if (cita.fecha) {
      // Sin servicio aún se puede saber si el día está cerrado: da igual con cuál se pregunte.
      const id = servicio?.id ?? ficha.servicios[0]?.id ?? '';
      const { horas, motivo, mensaje } = agenda.horasLibres(id, cita.fecha);
      if (!horas.length && (servicio || motivo !== 'sin_huecos')) {
        avisos.push(`Para el ${dia(cita.fecha)} no puede ser. ${mensaje}`);
        if (cita.fecha > desde && motivo !== 'demasiado_lejos') desde = cita.fecha;
        cita.fecha = undefined;
        // La hora que quería sigue valiendo para buscar otro día.
        if (cita.hora) cita.horas = [cita.hora];
        cita.hora = undefined;
      }
    }

    if (!servicio) {
      const repetida = sesion.espera === 'servicio' && !listar;
      sesion.espera = 'servicio';
      const sabido = [
        cita.fecha && `el ${dia(cita.fecha)}`,
        cita.nombre && `el nombre (${cita.nombre})`,
        cita.telefono && `el teléfono (${cita.telefono})`,
      ].filter((dato) => typeof dato === 'string');
      if (sabido.length) avisos.push(`Apunto ${lista.format(sabido)}.`);
      return [...avisos, preguntarServicio(repetida)].join('\n\n');
    }

    if (!cita.fecha && cita.cualquierDia) {
      cita.fecha =
        cita.ofrecidas?.find((una) => vale(cita, una)) ??
        diasConSitio(servicio, cita, desde).dias?.[0]?.fecha;
      cita.elige = 'primera';
    }
    cita.cualquierDia = undefined;
    if (!cita.fecha) {
      sesion.espera = 'dia';
      return [...avisos, proponerDias(servicio, cita, desde)].join('\n\n');
    }

    const pendiente = elegirHora(servicio, cita, cita.fecha);
    if (pendiente) {
      sesion.espera = 'hora';
      return [...avisos, pendiente].join('\n\n');
    }

    const cual = `${servicio.nombre}, el ${dia(cita.fecha)} a las ${cita.hora}`;
    if (!cita.nombre || !cita.telefono) {
      sesion.espera = 'datos';
      let falta = `¿A qué nombre la pongo y qué teléfono ${segun('me dejas', 'me deja')}?`;
      if (cita.nombre) falta = `¿Qué teléfono ${segun('me dejas', 'me deja')}, ${cita.nombre}?`;
      else if (cita.telefono) falta = '¿A qué nombre la pongo?';
      return [...avisos, `${cual}: esa hora está libre. ${falta}`].join('\n\n');
    }

    sesion.espera = 'si';
    return [
      ...avisos,
      `Esta es la cita:\n${lineas({ servicio, fecha: cita.fecha, hora: cita.hora ?? '', nombre: cita.nombre, telefono: cita.telefono })}`,
      `¿La reservo? ${segun('Contesta', 'Conteste')} «sí», o ${segun('dime', 'dígame')} qué cambio.`,
    ].join('\n\n');
  }

  function lineas(cita: {
    servicio: Ficha['servicios'][number];
    fecha: string;
    hora: string;
    nombre: string;
    telefono: string;
  }): string {
    const { nombre, precio } = cita.servicio;
    return [
      `- Servicio: ${nombre} (solo para ${ficha.soloPara}), ${formatoPrecio(ficha, precio)}`,
      `- Día: ${dia(cita.fecha)}`,
      `- Hora: ${cita.hora}`,
      `- Nombre: ${cita.nombre}`,
      `- Teléfono: ${cita.telefono}`,
    ].join('\n');
  }

  const dentro = (hora: string, rango: Rango | undefined) =>
    !rango ||
    (hora >= rango.desde &&
      hora < rango.hasta &&
      !(rango.salvo && hora >= rango.salvo.desde && hora < rango.salvo.hasta));

  /** Deja una hora elegida en la cita, o devuelve lo que hay que preguntar. */
  function elegirHora(
    servicio: Ficha['servicios'][number],
    cita: Borrador,
    fecha: string,
  ): string | undefined {
    const { horas: todas } = agenda.horasLibres(servicio.id, fecha);
    const lePueden = todas.filter((una) => !cita.noPuede.horas.includes(una));
    const libres = lePueden.length ? lePueden : todas;
    const pedidas = cita.horas.length ? cita.horas : cita.hora ? [cita.hora] : [];
    const cuales = `¿A qué hora ${segun('te', 'le')} viene bien?`;

    if (pedidas.length) {
      const buenas = pedidas.filter((hora) => libres.includes(hora));
      cita.horas = [];
      cita.hora = undefined;
      if (buenas.length === 1) {
        cita.hora = buenas[0];
        return undefined;
      }
      if (buenas.length) {
        cita.horas = buenas;
        return `El ${dia(fecha)} tengo libre a las ${lista.format(buenas)}. ¿Cuál ${segun('prefieres', 'prefiere')}?`;
      }
      // De «a las 5», la que cae más cerca de alguna libre es la que quería decir.
      const lejos = (hora: string) =>
        Math.min(...libres.map((libre) => Math.abs(aMinutos(libre) - aMinutos(hora))));
      const [hora = ''] = [...pedidas].sort((a, b) => lejos(a) - lejos(b));
      const pega = agenda.pega(servicio.id, { fecha, hora });
      const cercanas = [...libres]
        .sort(
          (a, b) => Math.abs(aMinutos(a) - aMinutos(hora)) - Math.abs(aMinutos(b) - aMinutos(hora)),
        )
        .slice(0, 4)
        .sort();
      return `El ${dia(fecha)} a las ${hora} no puede ser. ${pega?.message ?? ''}\n\nLo más cercano que queda libre: ${lista.format(cercanas)}. ${cuales}`;
    }

    const enRango = libres.filter((hora) => dentro(hora, cita.rango));
    if (cita.elige && enRango.length) {
      cita.hora = cita.elige === 'primera' ? enRango[0] : enRango.at(-1);
      cita.elige = undefined;
      return undefined;
    }
    const aviso = enRango.length ? '' : 'A esas horas no queda nada libre ese día.\n\n';
    const ofrecidas = enRango.length ? enRango : libres;
    const vistas = repartidas(ofrecidas, HORAS_A_LA_VISTA);
    const hayMas =
      vistas.length < ofrecidas.length
        ? ` Si ${segun('prefieres', 'prefiere')} otra, ${segun('pregúntame', 'pregúnteme')} por ella.`
        : '';
    return `${aviso}${servicio.nombre}, el ${dia(fecha)}. Tengo libre a las ${lista.format(vistas)}.${hayMas} ${cuales}`;
  }

  /** Unas cuantas horas separadas entre sí, para no soltar una lista de treinta. */
  function repartidas(horas: string[], maximo: number): string[] {
    if (horas.length <= maximo) return horas;
    const separadas: string[] = [];
    for (const hora of horas) {
      const ultima = separadas.at(-1);
      if (!ultima || aMinutos(hora) - aMinutos(ultima) >= 60) separadas.push(hora);
    }
    if (separadas.length <= maximo) return separadas;
    const salto = separadas.length / maximo;
    return Array.from({ length: maximo }, (_, i) => separadas[Math.floor(i * salto)] ?? '');
  }

  /** Los primeros días con sitio que encajan con lo que ha dicho hasta ahora. */
  function diasConSitio(servicio: Ficha['servicios'][number], cita: Borrador, desde: string) {
    const buscar = (periodo: Periodo, conHora: boolean, entreDias = false) => {
      const dias: { fecha: string; horas: string[] }[] = [];
      const sirve = (fecha: string) =>
        vale(cita, fecha) && (!entreDias || !cita.dias || cita.dias.includes(fecha));
      for (
        let fecha = periodo.desde;
        fecha <= periodo.hasta && dias.length < DIAS_PROPUESTOS;
        fecha = sumarDias(fecha, 1)
      ) {
        if (!sirve(fecha)) continue;
        const horas = agenda
          .horasLibres(servicio.id, fecha)
          .horas.filter(
            (hora) =>
              !cita.noPuede.horas.includes(hora) &&
              (!conHora ||
                (dentro(hora, cita.rango) && (!cita.horas.length || cita.horas.includes(hora)))),
          );
        if (horas.length) dias.push({ fecha, horas });
      }
      return dias;
    };
    const proximos = { desde, hasta: sumarDias(desde, BUSCAR_DIAS) };
    const dudas = cita.dias?.toSorted();
    const deLosDias = dudas && { desde: dudas[0] ?? desde, hasta: dudas.at(-1) ?? desde };
    const nombrado = deLosDias ?? cita.periodo;
    const pedido = nombrado && nombrado.hasta >= desde ? nombrado : undefined;
    const intentos = [
      ...(pedido ? [buscar(pedido, true, true)] : []),
      buscar(
        pedido ? { desde: pedido.desde, hasta: sumarDias(pedido.desde, BUSCAR_DIAS) } : proximos,
        true,
      ),
      buscar(proximos, false),
    ];
    return {
      dias: intentos.find((intento) => intento.length),
      sinSitioEntonces: Boolean(pedido) && !intentos[0]?.length,
    };
  }

  function proponerDias(
    servicio: Ficha['servicios'][number],
    cita: Borrador,
    desde: string,
  ): string {
    const { dias, sinSitioEntonces } = diasConSitio(servicio, cita, desde);
    cita.ofrecidas = dias?.map(({ fecha }) => fecha);
    if (!dias) {
      return `No encuentro ningún hueco para ${servicio.nombre} en los próximos ${BUSCAR_DIAS} días. ${mayuscula(llama)}, o ${segun('dime', 'dígame')} otra fecha.`;
    }
    const aviso = sinSitioEntonces ? 'En esas fechas no me queda nada libre. ' : '';
    const { fechas, dias: deLaSemana } = cita.noPuede;
    const quitados = fechas.length || deLaSemana.length;
    const cuales = quitados
      ? `Sin contar los que no ${segun('te', 'le')} vienen bien, estos son los próximos días con sitio`
      : 'Estos son los próximos días con sitio';
    const texto = dias
      .map(
        ({ fecha, horas }) =>
          `- ${mayuscula(dia(fecha))}: ${lista.format(repartidas(horas, HORAS_POR_DIA_PROPUESTO))}`,
      )
      .join('\n');
    return `${servicio.nombre}. ${aviso}${cuales}, y algunas de sus horas libres:\n${texto}\n\n¿Qué día y a qué hora ${segun('te', 'le')} viene bien? También ${segun('puedes', 'puede')} pedirme otra fecha.`;
  }

  /** Único sitio del que sale un «reservada», y siempre con lo que devuelve la agenda. */
  function reservar(sesion: Sesion, borrador: Borrador): string {
    const { servicio = '', fecha = '', hora = '', nombre = '', telefono = '' } = borrador;
    const anterior = sesion.hecha;
    try {
      sesion.hecha = agenda.reservar({ servicio, fecha, hora, nombre, telefono });
      if (anterior) sesion.anteriores.push(anterior);
      sesion.noPuede = borrador.noPuede;
    } catch (error) {
      if (!(error instanceof Rechazo)) throw error;
      // Entre el resumen y el «sí» alguien se quedó la hora, o ya ha pasado.
      return `No he podido reservarla, así que no hay ninguna cita apuntada.\n\n${pasoSiguiente(sesion, borrador)}`;
    }
    sesion.borrador = undefined;
    sesion.espera = undefined;
    sesion.servicioHablado = undefined;
    sesion.pidioOtraCita = false;
    return `Cita reservada.\n\n${datosDe(sesion.hecha)}\n\n${segun('Guarda', 'Guarde')} el código: identifica ${segun('tu', 'su')} cita y no se puede recuperar. Para moverla o cancelarla, ${llama}.${loQueFalta(sesion)}`;
  }

  /** Recuerda lo que pidió junto a la cita que se acaba de hacer. */
  function loQueFalta({ porReservar }: Sesion): string {
    if (!porReservar.length) return '';
    return `\n\nQueda por reservar: ${nombres(porReservar)}. ${segun('Dime', 'Dígame')} a qué hora, y qué día si es otro.`;
  }

  function datosDe({ codigo, cita }: { codigo: string; cita: Cita }): string {
    return [
      `- Código: ${codigo}`,
      `- Servicio: ${cita.servicio.nombre}`,
      `- Día: ${dia(cita.fecha)}`,
      `- Hora: ${cita.hora}, hasta las ${cita.termina}`,
      `- Nombre: ${cita.nombre}`,
      `- Teléfono: ${cita.telefono}`,
    ].join('\n');
  }

  /** Las que ha hecho en esta conversación, con sus códigos. */
  const lasSuyas = ({ anteriores }: Sesion, hecha: Hecha) =>
    [...anteriores, hecha].map(datosDe).join('\n\n');
  const yaReservada = (sesion: Sesion, hecha: Hecha) =>
    sesion.anteriores.length
      ? `${segun('Tus', 'Sus')} citas ya están reservadas:\n\n${lasSuyas(sesion, hecha)}`
      : `${segun('Tu', 'Su')} cita ya está reservada:\n\n${datosDe(hecha)}`;
  const noSePuedeCambiar = (sesion: Sesion, hecha: Hecha) => {
    const siguen = sesion.anteriores.length
      ? `${segun('Tus', 'Sus')} citas siguen reservadas`
      : `${segun('Tu', 'Su')} cita sigue reservada`;
    return `Por este chat todavía no puedo mover ni cancelar citas, así que no he cambiado nada. ${siguen}:\n\n${lasSuyas(sesion, hecha)}\n\nPara cambiar o cancelar una cita, ${llama}.`;
  };

  function dejar(sesion: Sesion): string {
    sesion.borrador = undefined;
    sesion.espera = undefined;
    sesion.servicioHablado = undefined;
    sesion.porReservar = [];
    const otra = sesion.hecha
      ? `La que ya ${segun('tenías', 'tenía')} sigue en pie: ${minuscula(sesion.hecha.cita.servicio.nombre)}, el ${dia(sesion.hecha.cita.fecha)} a las ${sesion.hecha.cita.hora}.`
      : `Tampoco he tocado ninguna otra cita: si ya ${segun('tenías', 'tenía')} una, ${llama}.`;
    return `De acuerdo, lo dejo aquí y no reservo nada. ${otra}`;
  }

  const sinCodigo = () =>
    `En esta conversación no se ha reservado ninguna cita, y el código de una anterior no lo puedo recuperar. Si ${segun('tienes', 'tiene')} una, ${llama}.`;
  const nadaTocado = () =>
    'Por este chat todavía no puedo consultar, mover ni cancelar citas ya hechas: no he cambiado ni cancelado nada.';
  const sobreCitaExistente = () => `${nadaTocado()} Para eso, ${llama}.`;
  const soloLaDeAqui = () =>
    'Solo puedo enseñar la que se ha hecho en esta conversación, no las de otras personas.';
  const oferta = () =>
    `Si ${segun('quieres', 'quiere')} cita, ${segun('dime', 'dígame')} qué día ${segun('te', 'le')} viene bien.`;
  const sinCita = (hecha: Sesion['hecha']) =>
    hecha
      ? `${segun('Tu', 'Su')} cita sigue siendo el ${dia(hecha.cita.fecha)} a las ${hecha.cita.hora}.`
      : `No he reservado ninguna cita. Si ${segun('quieres', 'quiere')} una, ${segun('dime', 'dígame')} para qué servicio y qué día.`;

  return { contexto, turno };
}

/** Claves entre las que elige el modelo, con cuándo toca cada una. */
export function clavesDelModelo(ficha: Ficha): { clave: string; cuando: string }[] {
  return [...ACCIONES, ...crearTemas(ficha)].map(({ clave, cuando }) => ({ clave, cuando }));
}
