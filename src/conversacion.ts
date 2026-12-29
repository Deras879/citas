import { z } from 'zod';
import type { Agenda, Cita } from './agenda.ts';
import { esParaOtraCosa, loDesconocido, PREGUNTA, quedaUnaDuda } from './dudas.ts';
import { elegirEntre, type Mencion } from './elegir.ts';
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
import { hablaDeOtros, leerNombre, marcarNombres, type Nombrado, sinNombres } from './nombres.ts';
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
  /** Lo que vale si lo que pidió no puede ser: «y si no, el jueves». */
  siNo: string[];
  /** Se le acaba de preguntar «¿las 08:00 o las 20:00?». */
  dudaHora?: boolean;
  /** Las últimas horas enseñadas: «la segunda» es de esa lista. */
  horasVistas?: string[];
  /** La última hora que pidió y no pudo ser: «más tarde» es más tarde que esa. */
  hablada?: string;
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
  /** Otras citas que pidió con esta a medias: se siguen al terminarla. */
  enEspera: { mensaje: string; entendido: Entendido }[];
  /** Pidió algo sobre una cita anterior: hay que dejar claro que no se ha tocado. */
  pidioOtraCita: boolean;
};

/** Pide cita con todas las letras, por si el modelo no lo ve. */
const RESERVA =
  /(?<!\b(?:mi|la|una|tu|su|esa|esta|no) )\breserv(?:a|ar|ame|arme|amela|amelo|arla|arlo|emos|o)\b|\b(?:apunta|agenda)(?:me|r|rme|mela|melo)\b|\bponme\b/;
const QUIERE_HUECO =
  /\b(?:quiero|quisiera|querria|queria|necesito|dame|pedir|coger|hazme|tienes|teneis|tienen|hay|habria)\b.{0,25}(?<!\b(?:que|mi|la) )\b(?:cita|hora|hueco|turno)\b/;
/** «Quiero una puesta a punto» pide cita aunque no diga «cita». «Quería saber cuánto…», no. */
const PIDE_SERVICIO =
  /\b(?:quiero|quisiera|querria|queria|queremos|queriamos|necesito|necesitamos|necesitaria|me gustaria|me hace falta|vengo a|hazme|ponme|dame|me hace(?:is|n)|me pone(?:is|n)|a ver si me)\b/;
const SOLO_INFORMARSE =
  /\b(?:saber|preguntar|pregunta|consultar|consulta|informacion|informarme|precios?|presupuesto|cuanto|no (?:quiero|necesito|quisiera))\b/;
const OTRA_MAS = /\b(?:otr[oa](?! (?:vez|cosa|pregunta|duda)\b)|nueva|tambien|ademas|segunda)\b/;
/**
 * «Y otra más para el sábado», «quiero otro el lunes»: una cita aparte, y no un cambio de la que se
 * está pidiendo. «Otra hora» y «otro día» sí la cambian.
 */
const OTRA_APARTE = new RegExp(
  [
    // «Y otra para mi hijo», «añade otra el sábado».
    String.raw`(?:^|[,.;¿]\s*|\s)(?:(?:y|también|además|quiero|necesito|quería|querría|pon|ponme|añade|añádeme|apunta|apúntame|resérvame|dame|hazme|pedir|reservar)\s+)+(?:también\s+)?(?:para\s+)?otr[oa](?:\s+(?:más(?!\s+(?:tarde|temprano|pronto))|cita|reserva|para|igual|a la vez|el|la|a las?|mañana|hoy|\p{L}{5,})(?!\p{L}))`,
    // «Sí, y otra».
    String.raw`(?:^|[,.;]\s*|\s)(?:y|también)\s+otr[oa](?=\s*[.!?]*$)`,
    // «Otra más», sin nada delante.
    String.raw`^¿?otr[oa]\s+(?:más(?!\s+(?:tarde|temprano|pronto))|cita|igual|para)(?!\p{L})`,
  ].join('|'),
  'iu',
);
const OTRO_DATO =
  /\botr[oa]s? (?:horas?|dias?|fechas?|servicios?|nombres?|telefonos?|numeros?|persona|cosas?|preguntas?|dudas?|semanas?|mes|momentos?|ratos?|tardes?|mananas?|opcion(?:es)?|posibilidad(?:es)?|vez)\b/;
/** Tocar una cita que ya existe. */
const TOCA_CITA =
  /\b(?:cancel|anul|muev|pospon|posponer|aplaz|modific|retras)\p{L}*|\bmover(?:la|lo|me)?\b|\badelantar(?:la|lo|me)?\b|\bcambi\p{L}*\b.{0,15}\b(?:cita|reserva)\b/u;
const LO_DEJA =
  /\b(?:dejalo|dejemoslo|dejarlo|olvidalo|olvidate|cancela(?:lo|la|r)?|anula(?:lo|la|r)?|me lo pienso|lo pensare|no reserv\p{L}+|ya no (?:la |lo )?quiero|no quiero (?:la |ninguna |una )?(?:cita|reserv\p{L}+|nada))\b/u;
/** Más suave: solo cuenta si no trae ningún dato. «Al final no, el jueves» es un cambio. */
const MEJOR_NO =
  /\b(?:paso(?=$|[,.!]| gracias| de (?:esto|todo|la cita|ello))|(?:l[oa] (?:dejo|dejamos))(?! (?:en|a|para|el|por)\b)|no me hace falta|no me interesa|no l[oa] quiero|al final no|(?:mejor )?no,? gracias|nada,? gracias|ya (?:os |te |le |les )?(?:llamo|llamare|aviso|avisare|escribo|escribire)|(?:me )?l[oa] (?:tengo|tendria) que (?:pensar|mirar|consultar)|me l[oa] (?:pensare|voy a pensar)|otro dia (?:os |te )?(?:llamo|llamare|escribo))\b|^(?:pues |bueno |uf |mira )*mejor no[.!]*$/u;
/** Con la cita ya hecha, algo no le cuadra: hay que decirle que aquí no se cambia. */
const NO_LE_VALE =
  /\b(?:cambi|modific|corrig|equivoc)\p{L}*|\b(?:esta|puse|puesto|apuntado) mal\b|\bno (?:puedo|podre|podemos|voy a poder|vamos a poder)(?=$|[.,!]| (?:ir|venir|asistir|acudir|llegar|pasar\p{L}*|ese|esa|el|la)\b)|\bno (?:ire|iremos|voy|vamos)(?=$|[.,!]| a (?:ir|venir)| al final)|\ba nombre de\b|\bya no (?:la |me )?(?:quiero|interesa|viene|hace)|\bno quiero la cita\b/u;
/** Preguntas que sí quieren mover la cita: «¿y al día siguiente?», «¿puede ser más tarde?». */
const PIDE_MOVER =
  /\b(?:puede ser|podria ser|podemos|cambi\p{L}*|mejor|hay|teneis|tienes|tienen|queda|hueco|sitio|cita|me va|pas\p{L}*(?:la|lo)|mov\p{L}*|pon\p{L}*)\b|^[¿ ]*(?:y |o |pero )?(?:\p{L}+ ){0,3}\p{L}+ ?\?*$/u;
/** Y las que hablan de otra cosa: «¿puedo dejarla el día antes?», «¿aviso una hora antes?». */
const DE_OTRO_ASUNTO =
  /\b(?:dej|tra(?:er|ig)|llev|recog|recoj|entreg|avis|cancel|anul|llam|pag|lleg|esper)\p{L}*\b/u;
/** Ni sí ni no: «ya si eso», «ya veremos». */
const DA_LARGAS = /\bsi eso\b|\bya (?:veremos|vere|te digo|os digo)\b|\bvenga ya\b/;
/** «Cambia la hora», «el día está mal»: nombra un dato sin dar el nuevo. */
const CAMBIA =
  /\b(?:cambi\p{L}*|otr[oa]s?(?! vez)|mal|corrig\p{L}*|equivoc\p{L}*|no es|modific\p{L}*)\b/u;
/** Lo que se contesta con la ficha aunque el modelo no lo marque. */
const DEL_TEXTO: [clave: string, patron: RegExp][] = [
  [
    'horario',
    /\b(?:abr(?:is|en|e|iis)|cerr(?:ais|ado|ados)|cierr(?:an|a)|horarios?|abiertos?|trabajais|trabajan|atendeis|atienden)\b(?! con\b)/,
  ],
  [
    'direccion',
    /\bdonde (?:estais|esta|estan|queda|quedais|es)\b|\bdireccion\b|\bcomo (?:llego|se llega)\b/,
  ],
  [
    'quienes_somos',
    /\bcon quien hablo\b|\bquien(?:es)? (?:eres|sois)\b|\beres (?:una? )?(?:robot|bot|persona|maquina|human[oa]|real)\b/,
  ],
  [
    'contacto',
    /\b(?:telefono|movil|numero|correo|email|contacto) (?:del? |de la )(?:duen[oa]|jef[ea]|encargad[oa]|responsable|taller|negocio|local|tienda|equipo)\b|\bhablar con (?:el |la |un |una |al)?(?:duen[oa]|jef[ea]|encargad[oa]|responsable|persona|humano|alguien)\b|\b(?:vuestro|su) (?:telefono|correo|email)\b|\b(?:telefono|correo) (?:teneis|tienen)\b/,
  ],
];
const PRECIO =
  /\b(?:cuanto(?! antes)|(?:a )?que hora (?:termina|acaba)|cuesta|precio|tarda|dura|incluye|cobr\p{L}+)\b/u;
/** Comienzos que comparten muchos servicios: nombrarlos no es nombrar uno. */
const GENERICAS = new Set(['arreg', 'cambi', 'servi', 'repar', 'compl']);
/** Palabras corrientes que se parecen a un servicio: «he puesto mal el día», «un punto: …». */
const COTIDIANAS =
  /\bpuest[oa]s?\b(?! (?:\p{L}+ )?a punto)(?<!\b(?:una|la|otra|de|mejor|quiero|y|o|por) puesta)|(?<!\b(?:puest[oa]|pon\p{L}*|pong\p{L}*)(?: (?:la|mi) \p{L}+)? a )\bpuntos?\b|\b(?:en|por lo) general\b|\bvoy al? \p{L}+|\bcort\p{L}+ (?:el |la |mi )?(?:mensaje|rollo|llamada|conexion|linea|luz|internet|wifi)\b|\b(?:se|me) (?:ha|corto) (?:cortado)?(?=$|[,.])/gu;
/** Delante de un servicio, dice que se pide: «un pinchazo», «mejor pinchazo». */
const LO_PIDE =
  /(?:^|[,.:;!] ?|\b(?:un|una|unos|unas|el|la|los|las|del?|por|a|y|o|ni|no|quiero|mejor|ponme|sino|decir|ahora|es|era|otr[oa]|solo|tambien|ademas|hazme|para|pinchazo) )$/;

/** Pide que se le repita lo que hay apuntado. */
const PIDE_REPETIR =
  /\b(?:repit|recuerd|recorda|ensen|dime otra vez|que tengo|resum)\p{L}*\b.{0,20}\b(?:cita|reserva|datos|hora|dia|codigo|todo|apuntado)\b/u;
/** Pregunta por la cita que ha hecho aquí. El código postal es otra cosa. */
const PIDE_SU_CITA =
  /\bcodigos?\b(?! postal)|\blocalizador\b|\bmis? (?:citas?|reservas?)\b|\b(?:que hora|que dia|cuando) (?:era|tengo|me toca|habia|tenia|tengo que ir)\b/;
/** Lo que va entre dos servicios cuando se quieren los dos. */
const SUMA = /\b(?:y|e|mas|tambien|ademas|luego)\b|[,+&]/;
const VARIAS = /(?<!\b(?:las|los) )\b(?:dos|tres|cuatro|cinco|seis|[2-9]) (\p{L}{4,})/gu;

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
  /** Palabras del negocio que no son el nombre de nadie: «Corte», «Tinte». */
  const propias = new Set(
    [
      'taller',
      ...palabrasDe(ficha.nombre),
      ...ficha.servicios.flatMap((uno) => palabrasDe([uno.nombre, ...uno.tambien].join(' '))),
    ].filter((palabra) => palabra.length > 3),
  );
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
      enEspera: [],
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
    const { vez, historial, borrador, espera, hecha, porReservar, servicioHablado } =
      sesionDe(clave);
    const preguntas: Record<Espera, string> = {
      servicio: 'qué servicio quiere',
      dia: 'qué día quiere venir',
      hora: 'a qué hora quiere venir',
      datos: 'su nombre y su teléfono',
      si: 'si confirma los datos de la cita',
      cambio: 'qué quiere cambiar de la cita',
    };
    let situacion = 'No está pidiendo ninguna cita.';
    if (!borrador && !hecha && servicioHablado) {
      situacion = `Ha hablado de ${nombres([servicioHablado])} y se le acaba de ofrecer cita: si da un día, una hora, un nombre o un teléfono, es para reservarla.`;
    }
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

    const { borrador, hecha } = sesion;
    const aparte = separarOtra(mensaje, entendido, Boolean(borrador));
    if (aparte && (borrador || !hecha)) {
      sesion.enEspera.push(aparte.otra);
      const aviso =
        'Reservo las citas de una en una: primero esta y, al terminar, seguimos con la otra.';
      // «Sí, y otra para el sábado» trae algo más que un sí: se enseña la primera otra vez.
      const antes = aparte.antes;
      const respuesta =
        borrador &&
        /^(?:si|vale|ok|perfecto|bien|bueno|pues|genial|\W)*$/.test(normalizar(antes.mensaje))
          ? pasoSiguiente(sesion, borrador)
          : contestar(sesion, antes.mensaje, antes.entendido, false);
      return `${aviso}\n\n${respuesta}`;
    }

    const texto = normalizar(mensaje);
    const loEspera = Boolean(borrador) && sesion.espera === 'datos';
    /** Se le ha hablado de un servicio y ofrecido cita: lo que conteste es para pedirla. */
    const trasOferta = !borrador && !hecha && Boolean(sesion.servicioHablado);
    const unNumero = trasOferta && /^\D{0,12}\d{1,2}\W*$/.test(texto);
    const marcado = marcarNombres(mensaje, entendido.nombre, { propias, loEspera });
    const leido = leer(marcado, {
      hoy: hoy(),
      espera: borrador ? sesion.espera : unNumero ? 'dia' : undefined,
      periodo: borrador?.periodo,
      ofrecidas: borrador && !borrador.fecha ? borrador.ofrecidas : [],
      elegidas: [borrador?.fecha ?? '', borrador?.hora ?? ''],
      anterior: hecha?.cita.fecha,
      horasVistas: borrador?.horasVistas,
      hablada: borrador?.hablada,
      telefono: borrador?.telefono,
    });
    const claves = new Set(entendido.peticiones.map((una) => una.clave));
    const pregunta = PREGUNTA.test(texto);
    const actual = borrador ? borrador.nombre : hecha?.cita.nombre;
    const nombre = leerNombre(mensaje, {
      propias,
      loEspera,
      propuesto: entendido.nombre,
      actual,
      pregunta,
      cambia: CAMBIA.test(texto),
      telefono: Boolean(leido.telefono),
      conServicio: Boolean(borrador?.servicio),
      resto: leido.resto,
    });
    /** Donde se buscan los servicios: «Paz Cadena» no pide un cambio de cadena. */
    const sinSuNombre = normalizar(sinNombres(mensaje, [nombre.nombre, nombre.visto, actual]));
    const elModelo = entendido.servicio;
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

    // Lo de los demás ni se cuenta ni cambia la cita propia, lo entienda el modelo como lo entienda.
    const suyos = [
      borrador?.nombre ?? '',
      ...[...sesion.anteriores, ...(hecha ? [hecha] : [])].map((una) => una.cita.nombre),
    ];
    if (hablaDeOtros(mensaje, { propias, suyos, toca: tocaCita })) {
      if (borrador) return `${deOtros()}\n\n${pasoSiguiente(sesion, borrador)}`;
      if (hecha) return tocaCita ? deOtros() : `${yaReservada(sesion, hecha)}\n\n${soloLaDeAqui()}`;
      sesion.pidioOtraCita = true;
      sesion.espera = undefined;
      return deOtros();
    }

    // «El jueves» o «Ana Ruiz, 600 000 001», sin nada más, son datos y no otra cosa, aunque el
    // modelo los marque como una duda o algo privado.
    const sinNombre = sinNombres(mensaje, [nombre.nombre, nombre.visto, actual]);
    const desconocido = loDesconocido(sinNombre, loSabido()).length > 0;
    const soloDatos =
      (Boolean(borrador) || trasOferta) &&
      !pregunta &&
      !tocaCita &&
      !desconocido &&
      (daDatos || Boolean(nombre.nombre) || esSi(mensaje)) &&
      !/^(?:\p{L}+ )?(?:dame|ensename|pasame|mandame)\b/u.test(texto);
    if (soloDatos) {
      for (const clave of ['sin_dato', 'privado', 'ajeno', 'cita_existente']) claves.delete(clave);
    }

    // «Ya no quiero el lunes, mejor el martes» cambia la cita; no la deja.
    const nombrado = nombradoEn(sinSuNombre, borrador?.servicio, elModelo);
    const cambiaAlgo =
      (cuando && /\b(?:mejor|sino|cambi\p{L}*|pon\p{L}*)\b/u.test(texto)) ||
      Boolean(nombrado && nombrado !== borrador?.servicio) ||
      Boolean(servicioDe(entendido.servicio) && entendido.servicio !== borrador?.servicio);
    if (trasOferta && !tocaCita && !daDatos && (LO_DEJA.test(texto) || MEJOR_NO.test(texto)))
      return dejar(sesion);
    if (borrador && LO_DEJA.test(texto) && !cambiaAlgo) return dejar(sesion);
    if (borrador && MEJOR_NO.test(texto) && !cambiaAlgo && !daDatos) return dejar(sesion);
    // Un «no» al resumen puede ser solo que algo está mal: se pregunta antes de tirarlo todo.
    const soloNo = sesion.espera === 'si' && /^(?:pues )?no[.!]*$/.test(texto);
    // El modelo lo marca también en «no quiero X, quiero Y» y en alguna pregunta.
    const traeOtraCosa = daDatos || cambiaAlgo || pideCita || pregunta;
    if (borrador && claves.has('dejarlo') && !traeOtraCosa && !soloNo) return dejar(sesion);

    const partes: string[] = [];
    // Su código lo tiene que poder pedir siempre, lo entienda el modelo como lo entienda.
    const pideLaSuya =
      Boolean(hecha) && !tocaCita && (PIDE_SU_CITA.test(texto) || PIDE_REPETIR.test(texto));
    if (hecha && borrador && pideLaSuya && !daDatos) {
      for (const clave of ['sin_dato', 'privado', 'cita_existente']) claves.delete(clave);
      partes.push(yaReservada(sesion, hecha));
    }
    if (!hecha && pregunta && !tocaCita && /\b(?:codigos?(?! postal)|localizador)\b/.test(texto)) {
      if (!borrador) return sinCodigo();
      for (const clave of ['sin_dato', 'privado', 'cita_existente']) claves.delete(clave);
      partes.push(sinCodigo());
    }
    if (!hecha && !borrador && PIDE_REPETIR.test(texto)) return sinCodigo();
    // «Anula lo del jueves» no nombra la cita, pero no hay otra cosa que anular.
    const sobreOtra = claves.has('cita_existente') || tocaCita;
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

    const pideServicio =
      Boolean(nombrado) &&
      !pregunta &&
      PIDE_SERVICIO.test(texto) &&
      !SOLO_INFORMARSE.test(texto) &&
      !claves.has('privado') &&
      entendido.servicio !== 'otro';
    let siguiente: Borrador | undefined;
    if (!borrador && hecha) {
      // «Y ahora el pinchazo, a las 11:15»: nombra otro servicio o le quedaba uno por reservar.
      const nombraOtro = nombrados(sinSuNombre).some((id) => id !== hecha.cita.servicio.id);
      const pideOtro =
        !CAMBIA.test(texto) &&
        !/\bmejor\b/.test(texto) &&
        (claves.has('reservar') || pideServicio || (daDatos && !pregunta)) &&
        (nombraOtro || (daDatos && sesion.porReservar.length > 0));
      const quiereOtra =
        !tocaCita &&
        (pideOtro ||
          (OTRA_MAS.test(texto) && (claves.has('reservar') || pideCita)) ||
          (pideCita && (daDatos || Boolean(entendido.servicio))));
      const noLeVale = NO_LE_VALE.test(texto) && !servicioPreguntado && !nombraOtro;
      if (quiereOtra) siguiente = empezarOtra(sesion, hecha, sinSuNombre, leido);
      else if (noLeVale) return noSePuedeCambiar(sesion, hecha);
      else {
        const suya = pideLaSuya || sobreOtra || tocaCita || pideCita || claves.has('reservar');
        const seDespide = claves.has('despedida') && !tocaCita && !daDatos;
        if ((suya || claves.has('confirmar') || esSi(mensaje)) && !seDespide) {
          if (tocaCita || (daDatos && !pideLaSuya)) return noSePuedeCambiar(sesion, hecha);
          const porLaSuya = pideLaSuya || /\b(?:mis?|me|tengo|ya esta)\b/.test(texto);
          return sobreOtra && !porLaSuya
            ? `${yaReservada(sesion, hecha)}\n\n${soloLaDeAqui()}`
            : `${yaReservada(sesion, hecha)}${loQueFalta(sesion)}`;
        }
      }
    }

    // «Puesta a punto, esta semana no puedo»: pide cita aunque el modelo solo oiga el «no».
    const pidePeroNo =
      rechaza && !borrador && !hecha && !pregunta && !sobreOtra ? nombrado : undefined;
    // Preguntando también: «¿puede ser el jueves?», pero no «¿abrís el jueves?».
    const contestaALaOferta =
      trasOferta &&
      (soloDatos ||
        (rechaza && !pregunta) ||
        // «Mejor los frenos».
        (Boolean(nombrado) && !pregunta && !SOLO_INFORMARSE.test(texto)) ||
        (daDatos && !desconocido && !DEL_TEXTO[0]?.[1].test(texto) && !PRECIO.test(texto)));
    const sigueOferta = !borrador && Boolean(sesion.servicioHablado) && !pregunta;
    const quiere =
      Boolean(borrador ?? siguiente ?? pidePeroNo) ||
      claves.has('reservar') ||
      pideServicio ||
      contestaALaOferta ||
      (pideCita && !claves.has('privado')) ||
      // «¿Cuánto es la puesta a punto el jueves?»: el modelo a veces solo ve la pregunta.
      (cuando &&
        (Boolean(servicioPreguntado) || Boolean(nombrado && !DEL_TEXTO[0]?.[1].test(texto)))) ||
      (sigueOferta && (esSi(mensaje) || (cuando && !claves.has('sin_dato'))));

    if (
      borrador &&
      claves.has('cita_existente') &&
      !pideCita &&
      (!daDatos || (pregunta && !claves.has('reservar')))
    ) {
      partes.push(sobreCitaExistente());
    }

    if (servicioPreguntado) sesion.servicioHablado = servicioPreguntado.id;
    const cita = borrador ??
      siguiente ?? {
        horas: [],
        siNo: [],
        noPuede: nada(),
        servicio: pidePeroNo,
        ...datosDeAntes(hecha),
      };
    const duda = quiere ? quedaUnaDuda(sinNombre, loSabido()) : null;
    const cambios = quiere
      ? apuntar({ sesion, cita, texto, sinSuNombre, nombre, leido, entendido, duda })
      : [];
    // «¿Cuándo tenéis hueco?» o «mejor los frenos» no son nada que no se sepa.
    if (quiere && !desconocido && (pideCita || nombrado)) claves.delete('sin_dato');
    const hablado = sesion.servicioHablado;
    partes.push(
      ...informar({ claves, texto, leido, pregunta, quiere, cita, cambios, desconocido, hablado }),
    );
    // «¿Y más tarde?» ya se ha contestado al mirar las horas.
    const yaMirado = leido.relativa && cambios.length > 0;
    const yaDicho =
      yaMirado ||
      ['privado', 'ajeno', 'cita_existente'].some((clave) => claves.has(clave)) ||
      partes.some((parte) => parte === sinDato || /no tengo ese dato/.test(parte));
    if (duda && !yaDicho) partes.push(sinDato);
    // «Tengo una moto, quiero una puesta a punto»: hay que decirlo antes de dar la hora.
    if (quiere && !partes.includes(sinDato) && esParaOtraCosa(sinNombre, loSabido())) {
      partes.push(
        `Ten en cuenta que nuestros servicios son solo para ${ficha.soloPara}. Si es para otra cosa, ${llama}.`.replace(
          /^Ten/,
          segun('Ten', 'Tenga'),
        ),
      );
    }
    // Un encargo podría parecer aceptado al ver después el resumen de la cita.
    if (quiere && partes.includes(sinDato) && duda !== 'pregunta') {
      partes.push('En la cita no queda apuntado nada de eso.');
    }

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
    const soloRepite = PIDE_REPETIR.test(texto);
    const atascado = borrador && !cambios.length && !partes.length && !listar && !soloRepite;
    if (atascado && sesion.espera === 'si') {
      partes.push(
        claves.has('confirmar') || /^si\b/.test(texto) || DA_LARGAS.test(texto) || pregunta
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
    texto: string;
    /** El texto sin el nombre de nadie, para buscar servicios. */
    sinSuNombre: string;
    nombre: Nombrado;
    leido: Lectura;
    entendido: Entendido;
    duda: ReturnType<typeof quedaUnaDuda>;
  }): string[] {
    const { sesion, cita, texto, sinSuNombre, leido, entendido, duda } = datos;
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
    }
    const soloPregunta =
      pregunta &&
      ((!claves.has('reservar') && [...claves].some((c) => c.startsWith('servicio'))) ||
        // «¿Tiene garantía la puesta a punto?» no la pide.
        (Boolean(cita.servicio) && (PRECIO.test(texto) || duda === 'pregunta')));
    const deAntes = cita.servicio;
    const { quiere, quita } = serviciosQueridos(sinSuNombre, deAntes, entendido.servicio);
    const juntos = soloPregunta ? [] : serviciosJuntos(sinSuNombre, deAntes, entendido.servicio);
    // Lo que el cliente nombra manda: el modelo a veces repite el que ya había, o no ve ninguno.
    const delModelo =
      elegido &&
      elegido.id !== deAntes &&
      !quita.includes(elegido.id) &&
      nombra(sinSuNombre, elegido)
        ? elegido.id
        : undefined;
    const delTexto = quiere.length === 1 && entendido.servicio !== 'otro' ? quiere[0] : undefined;
    const siguiente = delModelo ?? delTexto ?? (deAntes ? undefined : elegido?.id);
    if (juntos.length) {
      const primero = deAntes && juntos.includes(deAntes) ? deAntes : juntos[0];
      cita.servicio = primero;
      const demas = juntos.filter((id) => id !== primero);
      sesion.porReservar = [...new Set([...sesion.porReservar, ...demas])];
      cambios.push(
        `Cada cita es para un solo servicio. Vamos con ${nombres([primero ?? ''])} y, al terminar, con ${nombres(demas)}.`,
      );
    } else if (siguiente && siguiente !== deAntes && !(soloPregunta && deAntes)) {
      cita.servicio = siguiente;
      cambios.push('');
    } else if (deAntes && quita.includes(deAntes) && !quiere.length) {
      cita.servicio = undefined;
      sesion.servicioHablado = undefined;
      cambios.push('');
    } else if (entendido.servicio === 'otro' && !cita.servicio && !claves.has('sin_dato')) {
      cambios.push('Ese servicio no está entre los que ofrecemos.');
    } else if (!cita.servicio && entendido.servicio !== 'otro' && sesion.servicioHablado) {
      cita.servicio = sesion.servicioHablado;
    }

    // «Primero la puesta a punto»: el que estaba pasa a la cola.
    const loCambia = deAntes && cita.servicio !== deAntes && sesion.porReservar.length;
    if (loCambia && /\b(?:primero|antes)\b/.test(texto)) sesion.porReservar.push(deAntes);
    if (/\b(?:solo|solamente)\b/.test(texto) && nombrados(sinSuNombre).length)
      sesion.porReservar = [];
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

    // Preguntar si abren un día, o por algo privado, no es pedir la cita para ese día.
    const preguntaHorario =
      pregunta &&
      DEL_TEXTO[0]?.[1].test(texto) &&
      !QUIERE_HUECO.test(texto) &&
      !RESERVA.test(texto);
    const pidePrivado =
      !claves.has('reservar') &&
      (claves.has('privado') || claves.has('cita_existente')) &&
      (pregunta || /^(?:\p{L}+ )?(?:dime|dame|ensename|pasame|quiero saber)\b/u.test(texto));
    // «¿Puedo dejarla el día antes?» no pide moverla.
    const hablaDeOtraCosa =
      pregunta && leido.relativa && (DE_OTRO_ASUNTO.test(texto) || !PIDE_MOVER.test(texto));
    if (!preguntaHorario && !pidePrivado && !hablaDeOtraCosa)
      cambios.push(...(nadaMasAlla(cita, leido) ?? apuntarMomento(cita, leido)));

    if (leido.telefono) {
      cita.telefono = leido.telefono;
      cambios.push('');
    } else if (leido.telefonoDudoso) {
      cita.telefono = undefined;
      cambios.push(`${segun('Me das', 'Me da')} más de un teléfono y no sé cuál apuntar.`);
    } else if (leido.telefonoNo) {
      if (leido.telefonoNo === cita.telefono) cita.telefono = undefined;
      cambios.push('');
    } else if (leido.telefonoMal) {
      cambios.push(
        'Ese teléfono no parece completo: necesito las nueve cifras, o el prefijo si es de fuera.',
      );
    }

    const { nombre, olvidar } = datos.nombre;
    if (olvidar) {
      cita.nombre = undefined;
      cambios.push('');
    } else if (nombre && nombre !== cita.nombre) {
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
      ? /\b(?:cambi|modific|corrig)|\botr[oa]s? (?:horas?|dias?|fecha|servicio|nombre|telefono)\b|\bque (?:mas )?(?:horas|dias)\b/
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

  function quitarHoraElegida(cita: Borrador): void {
    cita.hora = undefined;
    cita.horas = [];
    cita.elige = undefined;
  }

  function quitarHora(cita: Borrador): void {
    cita.hora = undefined;
    cita.horas = [];
    cita.rango = undefined;
    cita.elige = undefined;
  }

  /** «Más tarde», cuando la que hay es la última libre de ese día: se dice y se queda como estaba. */
  function nadaMasAlla(cita: Borrador, leido: Lectura): string[] | undefined {
    const { rango, relativa, fechas, horas, periodo } = leido;
    if (!rango || !relativa || fechas.length || horas.length || periodo) return undefined;
    if (!cita.hora || !cita.fecha || !cita.servicio) return undefined;
    const libres = agenda
      .horasLibres(cita.servicio, cita.fecha)
      .horas.filter((una) => !cita.noPuede.horas.includes(una) && dentro(una, rango));
    if (libres.length) return undefined;
    const cual = rango.desde > cita.hora ? 'más tarde' : 'antes';
    return [
      `El ${dia(cita.fecha)} no me queda nada libre ${cual} de las ${cita.hora}, así que dejo esa hora. Si ${segun('prefieres', 'prefiere')} otro día, ${segun('dime', 'dígame')} cuál.`,
    ];
  }

  function apuntarMomento(cita: Borrador, leido: Lectura): string[] {
    const cambios: string[] = [];
    if (leido.cualquierDia && !cita.fecha) cita.cualquierDia = true;
    if (apuntarRechazos(cita, leido)) cambios.push('');
    if (leido.fechas.length || leido.horas.length) cita.siNo = leido.siNo;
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
    // «8:00», tras preguntar «¿las 08:00 o las 20:00?», es la que está escrita así.
    const lasMismas = leido.horas.length > 1 && leido.horas.join() === cita.horas.join();
    if (cita.dudaHora && lasMismas && leido.conMinutos) leido.horas = leido.horas.slice(0, 1);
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
  function menciones(
    texto: string,
    actual?: string,
    delModelo?: string,
  ): { id: string; inicio: number; fin: number }[] {
    const suyas = ficha.servicios.map(({ id, nombre, tambien }) => ({
      id,
      palabras: palabrasDe([nombre, ...tambien].join(' ')),
      raices: raices([nombre, ...tambien].join(' ')),
    }));
    const vistas: { id: string; inicio: number; fin: number; clara: boolean }[] = [];
    // El nombre del servicio entero vale siempre, aunque sus palabras sueltas sean corrientes.
    let queda = texto;
    for (const { id, nombre, tambien } of ficha.servicios) {
      for (const entero of [nombre, ...tambien].map((uno) => palabrasDe(uno))) {
        if (entero.length < 2) continue;
        const m = queda.match(
          new RegExp(`(?<!\\p{L})${entero.join('[^\\p{L}\\p{N}]+')}(?:e?s)?(?!\\p{L})`, 'u'),
        );
        if (!m || vistas.some((una) => una.id === id)) continue;
        const inicio = m.index ?? 0;
        vistas.push({ id, inicio, fin: inicio + m[0].length, clara: true });
        queda =
          queda.slice(0, inicio) + ' '.repeat(m[0].length) + queda.slice(inicio + m[0].length);
      }
    }
    const limpio = sinCotidianas(queda);
    for (const m of limpio.matchAll(/[\p{L}\p{N}]{4,}/gu)) {
      const raiz = m[0].slice(0, 5);
      const [uno, ...mas] = suyas.filter((servicio) => servicio.raices.has(raiz));
      if (!uno || mas.length || GENERICAS.has(raiz)) continue;
      const fin = m.index + m[0].length;
      const tal = uno.palabras.some((una) => [una, `${una}s`, `${una}es`].includes(m[0]));
      const verbo = /(?:[aei]r(?:me|se|te|la|lo|nos)?)$/.test(m[0]);
      const clara = verbo || (tal && LO_PIDE.test(limpio.slice(0, m.index)));
      const ya = vistas.find(({ id }) => id === uno.id);
      if (!ya) vistas.push({ id: uno.id, inicio: m.index, fin, clara });
      else {
        // Con dos palabras de su nombre ya no hay duda.
        ya.clara = true;
        if (ya === vistas.at(-1)) ya.fin = Math.max(ya.fin, fin);
      }
    }
    // Para cambiar el que ya hay no basta un parecido: «se me ha cortado» no pide un corte.
    vistas.sort((a, b) => a.inicio - b.inicio);
    return vistas.filter(({ id, clara }) => !actual || id === actual || clara || id === delModelo);
  }
  const sinCotidianas = (texto: string) =>
    texto.replace(COTIDIANAS, (hueco) => ' '.repeat(hueco.length));
  const nombrados = (texto: string) => menciones(texto).map(({ id }) => id);

  /** De los servicios que nombra, los que quiere y los que no: «quita X y ponme Y». */
  function serviciosQueridos(texto: string, actual?: string, delModelo?: string) {
    const vistas: Mencion[] = menciones(texto, actual, delModelo).map(({ id, inicio, fin }) => {
      // «No quiero un cambio de pastillas»: el «cambio de» también es el servicio.
      const delante = texto.slice(0, inicio).match(/\p{L}{4,} de (?:las? |los )?$/u)?.[0] ?? '';
      const esSuyo = GENERICAS.has(delante.slice(0, 5));
      return { valor: [id], inicio: esSuyo ? inicio - delante.length : inicio, fin };
    });
    const { quedan } = elegirEntre(texto, vistas, {
      yaElegidas: actual ? [actual] : [],
      soloNo: true,
    });
    const todos = [...new Set(vistas.flatMap(({ valor }) => valor))];
    const quita = todos.filter((id) => !quedan.includes(id));
    // «No va la cadena» no la rechaza: es lo que hay que arreglar.
    const rechaza = /\b(?:quiero|quit\p{L}*|ya no|no es|cancel\p{L}*|vez|lugar|sin|nada)\b/u.test(
      texto,
    );
    if (!quedan.length && !rechaza) return { quiere: todos, quita: [] };
    return { quiere: quedan, quita };
  }

  /** Los servicios que pide a la vez, si son más de uno: «un pinchazo y una puesta a punto». */
  function serviciosJuntos(texto: string, actual?: string, delModelo?: string): string[] {
    const { quiere, quita } = serviciosQueridos(texto, actual, delModelo);
    const vistas = menciones(texto, actual, delModelo).filter(({ id }) => quiere.includes(id));
    const [primera] = vistas;
    if (!primera || /\b(?:solo|solamente)\b/.test(texto)) return [];
    if (vistas.length === 1) {
      const suma =
        actual && primera.id !== actual && !quita.length && /\b(?:tambien|ademas)\b/.test(texto);
      return suma ? [actual, primera.id] : [];
    }
    const sumados = vistas.every(({ inicio }, i) => {
      const anterior = vistas[i - 1];
      if (!anterior) return true;
      const entre = texto.slice(anterior.fin, inicio);
      return SUMA.test(entre) && !/\b[ou]\b/.test(entre);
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
      sesion.porReservar.length > 0 ||
      /\b(?:despues|luego|a continuacion|mismo dia|a la vez|misma hora)\b/.test(texto);
    // «Otra más para el sábado» es del mismo servicio.
    const repetida = /\botr[oa] (?:mas|para|igual|a|el|la|manana|hoy)\b/.test(texto);
    const otroDia = leido.fechas.length || leido.periodo || leido.fechaRara;
    return {
      horas: /\b(?:a la vez|misma hora)\b/.test(texto) ? [hecha.cita.hora] : [],
      siNo: [],
      noPuede: sesion.noPuede ?? nada(),
      ...datosDeAntes(hecha),
      servicio: enCola ?? sesion.porReservar[0] ?? (repetida ? hecha.cita.servicio.id : undefined),
      fecha: seguida && !otroDia ? hecha.cita.fecha : undefined,
    };
  }

  const nada = (): NoPuede => ({ fechas: [], horas: [], dias: [] });
  const nombres = (ids: string[]) =>
    lista.format(ids.map((id) => minuscula(servicioDe(id)?.nombre ?? '')));

  /** El único servicio con una palabra de su nombre en el mensaje, por si el modelo no lo vio. */
  function nombradoEn(texto: string, actual?: string, delModelo?: string): string | undefined {
    const [uno, ...mas] = serviciosQueridos(texto, actual, delModelo).quiere;
    return mas.length ? undefined : uno;
  }

  /** Si el mensaje comparte alguna palabra con el nombre o la descripción del servicio. */
  function nombra(texto: string, servicio: Ficha['servicios'][number]): boolean {
    const suyas = raices([servicio.nombre, servicio.descripcion, ...servicio.tambien].join(' '));
    return [...raices(sinCotidianas(texto))].some((raiz) => suyas.has(raiz));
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
    /** Queda algo en el mensaje que no es de la cita ni de la ficha. */
    desconocido: boolean;
    /** El último servicio del que se ha hablado: «¿y cuánto tarda?». */
    hablado: string | undefined;
  }): string[] {
    const { claves, texto, leido, pregunta, quiere, cita, cambios, desconocido, hablado } = datos;
    const temas = crearTemas(ficha, new Date(ahora()));
    // «Al jueves, ¿cuánto es?»: aunque el modelo solo vea la cita, el precio se contesta.
    const preguntaPrecio = pregunta && PRECIO.test(texto);
    const loPregunta = (clave: string) =>
      (pregunta ||
        (clave === 'contacto' && /\b(?:dame|pasame|quiero|necesito|puedo)\b/.test(texto))) &&
      DEL_TEXTO.some(([suya, patron]) => suya === clave && patron.test(texto));
    const deOtro = [...claves].some((clave) => clave.startsWith('servicio'));
    const elegidos = temas.filter((tema) => {
      const preguntado = nombradoEn(texto) ?? cita.servicio ?? hablado;
      if (tema.clave === 'sin_dato' && preguntaPrecio && preguntado && !desconocido) return false;
      if (preguntaPrecio && !deOtro && tema.clave === `servicio_${preguntado}`) {
        return true;
      }
      if (quiere && loPregunta(tema.clave)) return true;
      if (tema.clave === 'privado' && loPregunta('contacto')) return false;
      if (!claves.has(tema.clave)) return false;
      if (!quiere) return true;
      // Pidiendo cita, el modelo marca además el servicio o el horario aunque no los pregunte.
      if (tema.clave.startsWith('servicio')) {
        if (tema.clave === 'servicios' && !cita.servicio) return false;
        const otro = tema.clave !== `servicio_${cita.servicio}`;
        return preguntaPrecio || (pregunta && (otro || !claves.has('reservar')));
      }
      if (tema.clave === 'horario') {
        return false;
      }
      // «¿Puede ser el jueves?» ya queda contestado con las horas del jueves.
      if (tema.clave === 'sin_dato') return !cambios.length || desconocido;
      if (tema.clave === 'direccion' || tema.clave === 'contacto') return pregunta;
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

  const sinDato = crearTemas(ficha).find((tema) => tema.clave === 'sin_dato')?.texto ?? '';
  const loSabido = () => ({
    hoy: hoy(),
    sabidas: [...DEL_TEXTO.map(([, patron]) => patron), COTIDIANAS],
    precio: PRECIO,
    propias: {
      servicios: raices(ficha.servicios.flatMap((uno) => [uno.nombre, ...uno.tambien]).join(' ')),
      // Con cuatro letras, «bici» también es «bicicletas».
      soloPara: new Set(
        palabrasDe(ficha.soloPara).flatMap((una) => (una.length > 3 ? [una.slice(0, 4)] : [])),
      ),
    },
    descritas: raices(ficha.servicios.map((uno) => uno.descripcion).join(' ')),
  });

  /** Parte el mensaje si pide otra cita además de la que tiene entre manos. */
  function separarOtra(mensaje: string, entendido: Entendido, conBorrador: boolean) {
    const m = mensaje.match(OTRA_APARTE);
    if (!m) return undefined;
    const [antes, detras] = [mensaje.slice(0, m.index), mensaje.slice(m.index)];
    const texto = normalizar(detras);
    if (
      OTRO_DATO.test(texto.slice(0, 40)) ||
      /\b(?:mejor|en vez|en lugar|cambi\p{L}*)\b/u.test(texto)
    )
      return undefined;
    // «Otro pinchazo» es otra cita; «otra bici» o «otro problema», no.
    const pegado = texto.match(/\botr[oa] (\p{L}+)/u)?.[1] ?? '';
    const conocido =
      /^(?:mas|cita|reserva|para|igual|a|el|la|manana|hoy|)$/.test(pegado) ||
      nombrados(pegado).length;
    if (!conocido) return undefined;
    // Sin nada a medias hace falta que lo de delante pida ya una cita: «un pinchazo hoy y otro…».
    const delante = leer(antes, { hoy: hoy() });
    const pideAntes =
      delante.fechas.length || delante.horas.length || nombrados(normalizar(antes)).length;
    if (!conBorrador && !pideAntes) return undefined;
    const parte = (suya: string): { mensaje: string; entendido: Entendido } => ({
      mensaje: suya,
      entendido: {
        ...entendido,
        servicio: nombrados(normalizar(suya)).includes(entendido.servicio)
          ? entendido.servicio
          : '',
      },
    });
    const otra = parte(detras.replace(/^[,.;\s]+/, ''));
    otra.entendido.peticiones = [{ pide: '', clave: 'reservar' }];
    return { antes: parte(antes), otra };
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
        // «El sábado, y si no el lunes».
        cita.fecha = cita.siNo.find(
          (una) => una.includes('-') && agenda.horasLibres(id, una).horas.length,
        );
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

    // Ese día no queda nada en el rato que quiere: se buscan otros, no las horas que ha rechazado.
    const { horas: todas } = agenda.horasLibres(servicio.id, cita.fecha);
    const lePueden = todas.filter((una) => !cita.noPuede.horas.includes(una));
    const pide = cita.hora || cita.horas.length;
    if (!lePueden.length || (!pide && !lePueden.some((una) => dentro(una, cita.rango)))) {
      avisos.push(`El ${dia(cita.fecha)} a esas horas no me queda nada libre.`);
      const [desdeEse] = [cita.fecha];
      cita.fecha = undefined;
      quitarHoraElegida(cita);
      sesion.espera = 'dia';
      return [...avisos, proponerDias(servicio, cita, desdeEse)].join('\n\n');
    }

    const pendiente = elegirHora(servicio, cita, cita.fecha, avisos);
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
    avisos: string[],
  ): string | undefined {
    const libres = agenda
      .horasLibres(servicio.id, fecha)
      .horas.filter((una) => !cita.noPuede.horas.includes(una));
    const pedidas = cita.horas.length ? cita.horas : cita.hora ? [cita.hora] : [];
    const cuales = `¿A qué hora ${segun('te', 'le')} viene bien?`;

    if (pedidas.length) {
      const buenas = pedidas.filter((hora) => libres.includes(hora));
      cita.horas = [];
      cita.hora = undefined;
      cita.dudaHora = buenas.length > 1;
      cita.horasVistas = undefined;
      if (!buenas.length) {
        const otra = cita.siNo.find((una) => libres.includes(una));
        if (otra) {
          avisos.push(
            `El ${dia(fecha)} a las ${pedidas[0]} no puede ser, así que miro las ${otra}.`,
          );
          buenas.push(otra);
        }
      } else if (buenas.length === 1) {
        // «A las 8:30» eran las 08:30, que están cogidas, o las 20:30: hay que decir cuál queda.
        const cogida = pedidas.find((hora) => {
          const motivo = agenda.pega(servicio.id, { fecha, hora })?.motivo;
          return motivo === 'hora_ocupada' || motivo === 'no_cabe';
        });
        if (cogida) avisos.push(`A las ${cogida} no queda sitio: te digo las ${buenas[0]}.`);
      }
      if (buenas.length === 1) {
        cita.hora = buenas[0];
        cita.hablada = undefined;
        return undefined;
      }
      if (buenas.length) {
        cita.horas = buenas;
        cita.horasVistas = buenas;
        return `El ${dia(fecha)} tengo libre a las ${lista.format(buenas)}. ¿Cuál ${segun('prefieres', 'prefiere')}?`;
      }
      // De «a las 5», la que cae más cerca de alguna libre es la que quería decir.
      const lejos = (hora: string) =>
        Math.min(...libres.map((libre) => Math.abs(aMinutos(libre) - aMinutos(hora))));
      const [hora = ''] = [...pedidas].sort((a, b) => lejos(a) - lejos(b));
      cita.hablada = hora;
      const pega = agenda.pega(servicio.id, { fecha, hora });
      const cercanas = [...libres]
        .sort(
          (a, b) => Math.abs(aMinutos(a) - aMinutos(hora)) - Math.abs(aMinutos(b) - aMinutos(hora)),
        )
        .slice(0, 4)
        .sort();
      cita.horasVistas = cercanas;
      return `El ${dia(fecha)} a las ${hora} no puede ser. ${pega?.message ?? ''}\n\nLo más cercano que queda libre: ${lista.format(cercanas)}. ${cuales}`;
    }

    const enRango = libres.filter((hora) => dentro(hora, cita.rango));
    if (cita.elige && enRango.length) {
      cita.hora = cita.elige === 'primera' ? enRango[0] : enRango.at(-1);
      cita.elige = undefined;
      return undefined;
    }
    const vistas = repartidas(enRango, HORAS_A_LA_VISTA);
    cita.horasVistas = vistas;
    const hayMas =
      vistas.length < enRango.length
        ? ` Si ${segun('prefieres', 'prefiere')} otra, ${segun('pregúntame', 'pregúnteme')} por ella.`
        : '';
    return `${servicio.nombre}, el ${dia(fecha)}. Tengo libre a las ${lista.format(vistas)}.${hayMas} ${cuales}`;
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
    const dias = intentos.find((intento) => intento.length);
    // Solo quedan otras horas: insistir en las que quería llevaría siempre al mismo sitio.
    const aOtrasHoras = Boolean(
      dias && dias === intentos.at(-1) && (cita.rango || cita.horas.length),
    );
    if (aOtrasHoras) quitarHora(cita);
    return { dias, aOtrasHoras, sinSitioEntonces: Boolean(pedido) && !intentos[0]?.length };
  }

  function proponerDias(
    servicio: Ficha['servicios'][number],
    cita: Borrador,
    desde: string,
  ): string {
    const { dias, sinSitioEntonces, aOtrasHoras } = diasConSitio(servicio, cita, desde);
    cita.ofrecidas = dias?.map(({ fecha }) => fecha);
    if (!dias) {
      return `No encuentro ningún hueco para ${servicio.nombre} en los próximos ${BUSCAR_DIAS} días. ${mayuscula(llama)}, o ${segun('dime', 'dígame')} otra fecha.`;
    }
    let aviso = sinSitioEntonces ? 'En esas fechas no me queda nada libre. ' : '';
    if (aOtrasHoras) aviso = `A esas horas no me queda nada en ${BUSCAR_DIAS} días. A otras, sí. `;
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
    let hecha: Hecha;
    try {
      hecha = agenda.reservar({ servicio, fecha, hora, nombre, telefono });
      sesion.hecha = hecha;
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
    const [otra, ...mas] = sesion.enEspera;
    let sigue = loQueFalta(sesion);
    if (otra) {
      sesion.enEspera = mas;
      sigue = `\n\nSeguimos con la otra cita.\n\n${contestar(sesion, otra.mensaje, otra.entendido, false)}`;
    }
    return `Cita reservada.\n\n${datosDe(hecha)}\n\n${segun('Guarda', 'Guarde')} el código: identifica ${segun('tu', 'su')} cita y no se puede recuperar. Para moverla o cancelarla, ${llama}.${sigue}`;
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
    sesion.enEspera = [];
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
  const deOtros = () =>
    `Por este chat no puedo consultar, mover ni cancelar citas de otras personas, ni dar sus datos: no he cambiado ni cancelado nada. Para eso, ${llama}.`;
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
