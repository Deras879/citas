import { z } from 'zod';
import type { Agenda, Cita, HorasLibres } from './agenda.ts';
import {
  crearAvisos,
  cuentaAlgo,
  type EstadoAviso,
  nombraAlEquipo,
  pideAviso,
  seQueja,
  sinAvisos,
  type TurnoAviso,
} from './avisos.ts';
import {
  CAMBIA_CUANDO,
  COMO_ESTABA,
  cuentaUnaAveria,
  enRelativo,
  esSiA,
  HABLA_DE_CANCELAR,
  LA_RETRASA,
  NO_TIENE_CITA,
  NO_TIENE_CODIGO,
  niegaLaAccion,
  OTRA_HORA,
  OTRO_DATO_DE_LA_CITA,
  PIDE_HORAS,
  PREGUNTA_NORMAS,
  PREGUNTA_SI_YA,
  type Que,
  queHacer,
  RECUPERA,
  separarOrigen,
  TODAS,
} from './cambiar.ts';
import { type CodigosLeidos, leerCodigos } from './codigos.ts';
import { DIA, elegirEntre, type Mencion } from './elegir.ts';
import type { Ficha } from './ficha.ts';
import { aMinutos, crearReloj, type Momento } from './horas.ts';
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
import { separarLlamada } from './llamada.ts';
import {
  esDeOtro,
  hablaDeOtros,
  leerNombre,
  marcarNombres,
  type Nombrado,
  sinNombres,
} from './nombres.ts';
import { entenderBoton, esDeLaBienvenida } from './opciones.ts';
import { Rechazo } from './rechazo.ts';
import { MES } from './reescribir.ts';
import { ACCIONES, crearTemas, formatoFecha, formatoPrecio, textoAbre } from './temas.ts';

/** Mensajes anteriores que se le enseñan al modelo, y conversaciones que se recuerdan a la vez. */
const MENSAJES_RECORDADOS = 4;
const CONVERSACIONES_RECORDADAS = 500;
/** Respuestas que se guardan de cada conversación, por si el mensaje se reintenta. */
const RESPUESTAS_RECORDADAS = 20;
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
  /** El mismo en cada reintento de un mensaje: así no se atiende dos veces. */
  id: z.string().min(1).max(100).optional(),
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
  /** La cita que se está moviendo, si no es una nueva. */
  moviendo?: Hecha;
};

/** Una cita de la agenda y el código que la abre. */
type Hecha = { codigo: string; cita: Cita };

/** Lo que se está haciendo con una cita que ya existe. Nada cambia hasta el «sí». */
type Gestion = {
  /** Sin él, no se sabe todavía si quiere moverla o cancelarla. */
  que?: Que;
  /** Lo que ha dicho mientras no se sabía qué cita era: «al viernes a las 12». */
  dichos: string[];
  /** Se le han enseñado varias suyas y tiene que decir cuál. */
  cual?: boolean;
  suya?: Hecha;
  /** Adónde va, si la mueve. */
  destino?: Borrador;
  /** Cuándo era la cita al preguntarle si la mueve o la cancela. */
  vista?: string;
  /** Ante el resumen dijo algo que no lo cambia ni lo confirma: ya no basta con un «vale». */
  enDuda?: boolean;
  espera?: Espera;
};

/** Fechas, horas y días de la semana (0 es lunes) rechazados. */
type NoPuede = { fechas: string[]; horas: string[]; dias: number[] };

type Sesion = {
  /** El aviso al dueño y lo último que se ha hablado. */
  aviso: EstadoAviso;
  /** Con la que se la conoce. La agenda cuenta por ella los códigos equivocados. */
  clave: string;
  vez: number;
  historial: { mensaje: string; entendido: Entendido }[];
  borrador?: Borrador;
  /** Lo último que se le preguntó. Con `si`, lo que tiene delante es el resumen de la cita. */
  espera?: Espera;
  /** La última cita que ha reservado aquí o que ha abierto con su código. */
  hecha?: Hecha;
  /** Las que reservó o abrió antes de esa en la misma conversación. */
  anteriores: Hecha[];
  /** Consultar, mover o cancelar una que ya existe. Una cita nueva a medias espera mientras tanto. */
  gestion?: Gestion;
  /** La última que ha cancelado aquí. */
  cancelada?: Cita;
  /** El turno en que contó que la cita de la que habla es de otra persona. */
  citaAjena?: number;
  /** Lo que rechazó al pedir la anterior vale también para la siguiente. */
  noPuede?: NoPuede;
  /** Último servicio por el que preguntó, para el «vale, resérvamelo». */
  servicioHablado?: string;
  /** Otros servicios que pidió a la vez: cada cita es para uno, y van detrás de esta. */
  porReservar: string[];
  /** Otras citas que pidió con esta a medias: se siguen al terminarla. */
  enEspera: { mensaje: string; entendido: Entendido }[];
  /** Lo que se contestó a cada mensaje, por su `id`. */
  contestados: Map<string, string>;
  /** La última respuesta entera: sus botones son los que tiene delante. */
  dicho: string;
  /** Mensajes por los que ya se ha dicho que no hubo respuesta: si llegan tarde, no se atienden. */
  abandonados: Set<string>;
};

/** Pide cita con todas las letras, por si el modelo no lo ve. */
const RESERVA =
  /(?<!\b(?:mi|la|una|tu|su|esa|esta|no) )\breserv(?:a|ar|ame|arme|amela|amelo|arla|arlo|emos|o)\b|\b(?:apunta|agenda)(?:me|r|rme|mela|melo)\b|\bponme\b/;
const QUIERE_HUECO =
  /\b(?:quiero|quisiera|querria|queria|necesito|dame|me das|me dais|dadme|me dan|(?:puedes|podeis|pueden) dar(?:me)?|pedir|coger|hazme|tienes|teneis|tienen|hay|habria)\b.{0,25}(?<!\b(?:que|mi|la) )\b(?:cita|hora|hueco|turno)\b/;
/** «Cita para un pinchazo», sin ningún verbo. */
const CITA_PARA =
  /^(?:(?:hola|buenas|vale|pues|y|mejor)[ ,.]+)*(?:una )?cita (?:nueva )?(?:para|el)\b/;
/** «Quería saber cuánto cuesta un pinchazo» no lo pide. */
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
/** «Vale, quiero una yo», cuando se viene hablando de citas. */
const QUIERE_UNA =
  /^(?:(?:vale|ok|pues|si|no|y|entonces|bueno|perfecto|genial|venga|hola|yo|ah|oye|mejor|al final|en realidad|lo que)[ ,.!]+)*(?:yo )?(?:quiero|quisiera|querria|queria|necesito|dame|me das|me dais|ponme|cogeme|apuntame|me pones|me cogeis)(?: (?:pedir|coger|reservar))? una(?:,? (?:yo|tambien|pues|entonces|ya|para mi|porfa|por favor|a mi nombre|cuanto antes))*[.!?]*$/;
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
  /\b(?:puede ser|podria ser|podemos|cambi\p{L}*|mejor|hay|teneis|tienes|tienen|queda|hueco|sitio|cita|me va|(?:puedo|podria|podriamos|podemos) (?:ir|venir|pasar(?:me|nos)?|acercarme)|pas\p{L}*(?:la|lo)|mov\p{L}*|pon\p{L}*)\b|^[¿ ]*(?:y |o |pero )?(?:\p{L}+ ){0,3}\p{L}+ ?\?*$/u;
/** Y las que hablan de otra cosa: «¿puedo dejarla el día antes?», «¿aviso una hora antes?». */
const DE_OTRO_ASUNTO =
  /\b(?:dej|tra(?:er|ig)|llev|recog|recoj|entreg|avis|cancel|anul|llam|pag|lleg|esper)\p{L}*\b/u;
/** «Cambia la hora», «el día está mal»: nombra un dato sin dar el nuevo. */
const CAMBIA =
  /\b(?:cambi\p{L}*|otr[oa]s?(?! vez)|mal|corrig\p{L}*|equivoc\p{L}*|no es|modific\p{L}*)\b/u;
const PREGUNTA =
  /[?¿]|^(?:(?:y|pero|si|vale|ok|perfecto|genial|bueno|oye|hola|de acuerdo|una cosa)[,.! ]+)*(?:cuanto(?! antes)|cuanta|cuantos|que|cual|donde|como|cuando|a que hora|teneis|haceis|aceptais|admitis|puedo|se puede|hay que|tengo que|dime|cuentame|explicame|quiero saber|queria saber|me dices|me decis)\b/;
/** Lo que se pregunta sobre la reserva que hay delante: lo contesta el propio resumen. */
const DE_LA_RESERVA =
  /^(?:(?:si|vale|y|pero|entonces|ya|ahora) )*(?:|seguro|es correcto|esta(?: (?:todo|bien|listo|reservada|hecha|apuntada))?|(?:me |te |la |lo |se |has |ha )*(?:reserv|apunt|confirm|repit)\p{L}*(?: (?:ya|todo|la cita|los datos))?|a nombre de quien(?: esta)?|que nombre has puesto|que (?:hago|falta|tengo que hacer))$/u;
/** «¿Quedo a las 6 entonces?»: pregunta por la que tiene, no pide otra. */
const SE_ASEGURA =
  /\b(?:entonces|quedo|quedamos|queda|quedado|o sea|era|verdad|seguro)\b(?!.*\b(?:mejor|puede ser|podria|cambi\p{L}*)\b)|,? (?:no|verdad|cierto) ?\?+$/u;
/** Una pregunta que sí pide cambiar de servicio: «¿puede ser una puesta a punto?». */
const PIDE_CAMBIARLO =
  /\b(?:mejor|(?:puede|podria|pueden) ser|cambi\p{L}*|en vez|quiero|pon\p{L}*)\b/u;
/** «Otra hora», «mejor otro día»: ni esa ni ninguna en concreto, pero sigue queriéndola. */
const OTRO_MOMENTO =
  /^(?:(?:no|mejor|prefiero|quiero|dame|dime|pues|a|en|y|que horas hay)[ ,.]+)*(?:otr[oa]s? (hora|dia)s?|cambia(?:r|me)? (?:la (hora)|el (dia)))[ .!]*$/;
/** «Cambia la hora», y no «solo quería mirar la hora». */
const CAMBIA_LA_HORA =
  /\b(?:de|otra) hora\b|\b(?:cambi|modific|corrig|equivoc|mov|muev)\p{L}*\b.{0,15}\bhora\b/u;
/** «¿Y si es un pinchazo?» propone cambiarlo. */
const PROPONE_OTRO =
  /\b(?:y|pero|o) si (?:es|fuera|fuese|resulta ser|solo es|al final es|hago|hacemos|pido|cojo|lo cambio|la cambio|ponemos|quiero)\b/;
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
  [
    'servicios',
    /\b(?:que|cuales son|dime|lista de|vuestros|sus|los) (?:son )?(?:los |las |vuestros |sus )?(?:servicios|precios|tarifas)\b/,
  ],
];
const PRECIO =
  /\b(?:cuanto(?! antes)|(?:a )?que hora (?:termina|acaba)|cuesta|precio|tarda|dura|incluye|cobr\p{L}+)\b/u;
const DIA_Y_NUMERO = `\\b${DIA},? (?:dia )?\\d{1,2}(?: de ${MES})?`;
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
      clave,
      aviso: sinAvisos(),
      vez: 0,
      historial: [],
      porReservar: [],
      enEspera: [],
      anteriores: [],
      contestados: new Map(),
      dicho: '',
      abandonados: new Set(),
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

  const esperaCodigo = ({ gestion }: Sesion) => Boolean(gestion && !gestion.suya && !gestion.cual);

  /** Lo que el modelo necesita para entender el mensaje siguiente. */
  function contexto(clave: string, mensaje = '') {
    const sesion = sesionDe(clave);
    const { vez, historial, borrador, espera, hecha, porReservar, servicioHablado, gestion } =
      sesion;
    // El código abre la cita: al modelo no le hace falta y no sale de aquí.
    const paraElModelo = leerCodigos(mensaje, esperaCodigo(sesion)).limpio;
    const preguntas: Record<Espera, string> = {
      servicio: 'qué servicio quiere',
      dia: 'qué día quiere venir',
      hora: 'a qué hora quiere venir',
      datos: 'su nombre y su teléfono',
      si: 'si confirma los datos de la cita',
      cambio: 'qué quiere cambiar de la cita',
    };
    if (sesion.aviso.curso?.pedido) {
      const pregunta = sesion.aviso.curso.espera === 'motivo' ? 'qué necesita y ' : '';
      const situacion = `Va a dejarle un aviso al dueño. Se le acaba de preguntar ${pregunta}en qué teléfono o correo contestarle.`;
      return { vez, situacion, historial, paraElModelo };
    }
    if (gestion) {
      const que = { ver: 'consultarla', mover: 'moverla', cancelar: 'cancelarla' };
      let situacion = `Ya tiene una cita y quiere ${gestion.que ? que[gestion.que] : 'moverla o cancelarla'}.`;
      if (gestion.suya)
        situacion += ` Se le acaba de preguntar ${preguntas[gestion.espera ?? 'si']}.`;
      else situacion += ' Se le acaba de pedir el código de su cita.';
      return { vez, situacion, historial, paraElModelo };
    }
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
    return { vez, situacion, historial, paraElModelo };
  }

  /** Lo que ya se contestó a ese mensaje, si se atendió. */
  const contestado = (clave: string, id: string) => sesiones.get(clave)?.contestados.get(id);
  /** Si queda algo de esa conversación, que se olvida al reiniciar. */
  const recuerda = (clave: string) => (sesiones.get(clave)?.vez ?? 0) > 0;
  /**
   * Se le va a decir al cliente que no ha habido respuesta. Desde aquí, un «sí» que siga en camino
   * ya no reserva a sus espaldas, salvo que lo reintente.
   */
  function abandonar(clave: string, id: string): void {
    sesiones.get(clave)?.abandonados.add(id);
  }
  function retomarMensaje(clave: string, id: string): void {
    sesiones.get(clave)?.abandonados.delete(id);
  }

  /** Atiende un mensaje una sola vez: si vuelve a llegar, se repite la misma respuesta. */
  function turno(datos: z.infer<typeof esquemaTurno>): string {
    const { sesion: clave, id } = datos;
    if (!id) return atenderTurno(datos);
    const ya = contestado(clave, id);
    if (ya !== undefined) return ya;
    const { contestados, abandonados } = sesionDe(clave);
    if (abandonados.has(id)) {
      throw new Rechazo('mensaje_abandonado', 'Ese mensaje ya se dio por perdido.');
    }
    const respuesta = atenderTurno(datos);
    contestados.set(id, respuesta);
    for (const viejo of [...contestados.keys()].slice(0, -RESPUESTAS_RECORDADAS)) {
      contestados.delete(viejo);
    }
    return respuesta;
  }

  /** Un botón de la bienvenida empieza otra cosa: no es el motivo de un aviso ni la cita a mover. */
  function cambiarDeTema(sesion: Sesion, mensaje: string): void {
    const { curso } = sesion.aviso;
    if (curso && !pideAviso(mensaje)) curso.pedido = false;
    if (/una cita/.test(mensaje)) sesion.gestion = undefined;
  }

  /** De qué se está hablando: la cita que se pide, y lo que se quiere hacer con una que ya existe. */
  const temaDe = ({ borrador, gestion }: Sesion) => ({
    borrador,
    hay: Boolean(gestion),
    que: gestion?.que,
  });
  /**
   * Lo que no se supo contestar de un tema es el motivo de un aviso mientras se habla de él. Al
   * reservar, al empezar una cita o al pasar de mover a cancelar, ya se ha dejado atrás.
   */
  function olvidarLoDeAntes(sesion: Sesion, antes: ReturnType<typeof temaDe>): void {
    const { aviso, vez } = sesion;
    if (!aviso.curso || aviso.curso.pedido || aviso.curso.vez === vez) return;
    const ahora = temaDe(sesion);
    const cambiaDeAccion = antes.que && ahora.que && antes.que !== ahora.que;
    if (antes.borrador !== ahora.borrador || antes.hay !== ahora.hay || cambiaDeAccion) {
      aviso.curso = undefined;
    }
  }

  function atenderTurno({
    sesion: clave,
    mensaje,
    vez,
    ...dado
  }: z.infer<typeof esquemaTurno>): string {
    const sesion = sesionDe(clave);
    const tema = temaDe(sesion);
    const boton = entenderBoton(mensaje, sesion.dicho, ficha);
    let entendido = boton ?? corregirAveria(sesion, mensaje, dado.entendido);
    if (esDeLaBienvenida(mensaje)) cambiarDeTema(sesion, mensaje);
    const leidos = leerCodigos(mensaje, esperaCodigo(sesion));
    const loEscrito = leidos.limpio;
    const aMedias = Boolean(sesion.aviso.curso?.pedido);
    const alDia = vez === sesion.vez && !aMedias;
    // Reservar pide además que lo último que se le ha enseñado sea ese resumen, y no el de mover o
    // cancelar otra ni la pregunta de un aviso. El de la gestión se olvida solo si no se repite.
    const enPantalla = sesion.espera !== 'si' || /¿La reservo\?/.test(sesion.aviso.ultima ?? '');
    ponerAlDia(sesion);
    const pendiente = loPendiente(sesion.gestion);
    if (esDeOtro(leidos.limpio, { propias, suyos: nombresSuyos(sesion) })) {
      sesion.citaAjena = sesion.vez;
    }
    const { aviso } = sesion;
    avisos.guardarFrase(aviso, 'cliente', loEscrito);
    const paraLaCita = boton ? undefined : apartarLlamada(sesion, loEscrito, entendido);
    if (paraLaCita) {
      leidos.limpio = paraLaCita.mensaje;
      entendido = paraLaCita.entendido;
    }
    const paraElAviso = {
      ...turnoDelAviso(sesion, mensaje, leidos, entendido, vez === sesion.vez),
      boton: Boolean(boton),
      llamada: paraLaCita?.pide ? loEscrito : undefined,
    };
    const contestacion =
      (paraLaCita ? undefined : avisos.atender(paraElAviso)) ??
      gestionar(sesion, leidos, entendido, alDia) ??
      contestar(sesion, leidos.limpio, entendido, alDia && enPantalla);
    olvidarLoDeAntes(sesion, tema);
    const respuesta = avisos.ofrecer(paraElAviso, contestacion, aMedias);
    avisos.guardarFrase(aviso, 'bot', respuesta);
    sesion.dicho = respuesta;
    const { gestion } = sesion;
    if (gestion?.espera === 'si') {
      // Un «sí» contesta a lo que se tiene delante. Si esta respuesta no lo ha repetido, ya no hay
      // nada que confirmar; y si es lo mismo de antes, hace falta un «sí» claro y no un «vale».
      if (!/¿La (?:muevo|cancelo)\?/.test(respuesta)) gestion.espera = undefined;
      gestion.enDuda = loPendiente(gestion) === pendiente;
    }
    sesion.vez++;
    sesion.historial = [...sesion.historial, { mensaje: loEscrito, entendido }].slice(
      -MENSAJES_RECORDADOS,
    );
    return respuesta;
  }

  /** Las citas que esta conversación puede tocar: las que reservó aquí o abrió con su código. */
  const conocidas = ({ anteriores, hecha }: Sesion) => [...anteriores, ...(hecha ? [hecha] : [])];
  function conocer(sesion: Sesion, todas: Hecha[]): void {
    sesion.anteriores = todas.slice(0, -1);
    sesion.hecha = todas.at(-1);
  }
  const llaveDe = (sesion: Sesion, { codigo }: Hecha) => ({
    codigo,
    conversacion: sesion.clave,
    abierta: true,
  });
  const cuandoEs = ({ fecha, hora }: Momento) => `el ${dia(fecha)} a las ${hora}`;
  const enUnaFrase = (cita: Cita) => `${minuscula(cita.servicio.nombre)}, ${cuandoEs(cita)}`;
  const yaPaso = (cita: Momento) => {
    const { fecha, hora } = enNegocio(ahora());
    return `${cita.fecha} ${cita.hora}` <= `${fecha} ${hora}`;
  };

  /**
   * Los datos para la cita que trae un mensaje: días, horas, teléfono y nombre. Es la única lectura:
   * quien decide si un mensaje va para la cita o para un aviso mira lo mismo que quien los apunta.
   */
  function leerMensaje(sesion: Sesion, mensaje: string, entendido: Entendido) {
    const { borrador, hecha } = sesion;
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
    const actual = borrador ? borrador.nombre : hecha?.cita.nombre;
    const nombre = leerNombre(mensaje, {
      propias,
      loEspera,
      propuesto: entendido.nombre,
      actual,
      pregunta: PREGUNTA.test(texto),
      cambia: CAMBIA.test(texto),
      telefono: Boolean(leido.telefono),
      conServicio: Boolean(borrador?.servicio),
      aMedias: Boolean(borrador),
      resto: leido.resto,
    });
    const { rechaza, rechazaDias, descarta, elige, cualquierDia, fechaRara } = leido;
    const { telefono, telefonoDudoso, telefonoMal, telefonoNo } = leido;
    return {
      leido,
      nombre,
      actual,
      trasOferta,
      loEspera,
      /** Dice algo de cuándo, además de los días y las horas: «ninguno», «a primera hora». */
      hablaDeCuando: Boolean(
        rechaza.length ||
          rechazaDias.length ||
          descarta.length ||
          elige ||
          cualquierDia ||
          fechaRara ||
          (borrador && /\bningun[oa]\b|\bes(?:e|os) dias?\b|\besas? horas?\b/.test(texto)),
      ),
      diceQuienEs: Boolean(
        telefono || telefonoDudoso || telefonoMal || telefonoNo || nombre.nombre || nombre.posible,
      ),
    };
  }

  /**
   * «Sara Mora, llamadme al 600 000 041», con una cita entre manos: los datos son para la cita y no
   * se guarda ningún aviso. Que le llamen se le ofrece aparte. Nada, si no trae nada de la cita o si
   * pide hablar con alguien: eso sí es para el aviso.
   */
  function apartarLlamada(sesion: Sesion, mensaje: string, entendido: Entendido) {
    const { borrador, gestion, aviso, espera, vez } = sesion;
    if (aviso.curso?.pedido || gestion || seQueja(normalizar(mensaje))) return undefined;
    const conHora = Boolean(borrador) && (espera === 'datos' || espera === 'si');
    const { mensaje: resto, pide } = separarLlamada(mensaje, conHora);
    const texto = normalizar(resto);
    const datos = leerMensaje(sesion, resto, entendido);
    const { leido, nombre, trasOferta } = datos;
    if (pideAviso(resto) || (pide && nombraAlEquipo(mensaje))) {
      // Se le deja el aviso, y lo que ha dicho para la cita no se le vuelve a preguntar.
      if (borrador && espera === 'datos') {
        borrador.nombre ??= nombre.nombre;
        borrador.telefono ??= leido.telefono;
      }
      return undefined;
    }
    if (!texto || texto === normalizar(mensaje)) return undefined;
    const pideCita = [RESERVA, QUIERE_HUECO, QUIERE_UNA].some((patron) => patron.test(texto));
    // Si se le acaba de ofrecer un aviso, el teléfono puede ser para eso.
    const ofrecido = aviso.curso && vez - aviso.curso.vez === 1;
    if (!borrador && !pideCita && !(trasOferta && !ofrecido)) return undefined;
    const { fechas, horas, periodo, rango } = leido;
    const deLaCita =
      pideCita ||
      datos.diceQuienEs ||
      datos.hablaDeCuando ||
      Boolean(fechas.length || horas.length || periodo || rango || nombrados(texto).length);
    if (pide && !deLaCita) return undefined;
    // El modelo ha oído la llamada, que ya está apartada.
    const peticiones = entendido.peticiones.filter(
      ({ clave }) => !/^(?:persona|contacto|queja|dejarlo|sin_dato|cita_existente)$/.test(clave),
    );
    return { mensaje: resto, pide, entendido: { ...entendido, peticiones } };
  }

  /** Si el mensaje contesta a lo que se le preguntaba de la cita, crea el modelo lo que crea. */
  function daDatosDeLaCita(sesion: Sesion, mensaje: string, entendido: Entendido): boolean {
    const { borrador, gestion, aviso, vez } = sesion;
    const datos = leerMensaje(sesion, mensaje, entendido);
    const { nombre, trasOferta, loEspera } = datos;
    // Si además se le acaba de ofrecer un aviso, un teléfono puede ser para eso.
    const ofrecido = aviso.curso && vez - aviso.curso.vez === 1;
    if (!borrador && !gestion?.suya && !(trasOferta && !ofrecido)) return false;
    if (seQueja(normalizar(mensaje))) return false;
    if (datos.hablaDeCuando) return true;
    if (!datos.diceQuienEs) return false;
    if (nombraAlEquipo(mensaje)) return false;
    // «pau font 600000012», antes de que se le pida: con tan pocas palabras no cuenta otra cosa.
    const palabras = palabrasDe(mensaje).filter((una) => !/\d/.test(una));
    return loEspera || palabras.length <= 4 || !cuentaAlgo(mensaje, nombre.nombre);
  }

  /** Lo que el aviso al dueño necesita saber de este mensaje y de lo que hay a medias. */
  function turnoDelAviso(
    sesion: Sesion,
    mensaje: string,
    { codigos, mal, limpio }: CodigosLeidos,
    entendido: Entendido,
    alDia: boolean,
  ): Omit<TurnoAviso, 'boton' | 'llamada'> {
    const { borrador, gestion, hecha } = sesion;
    const texto = normalizar(limpio);
    const traeCodigo = codigos.length > 0 || mal;
    const { fechas, horas, periodo, rango } = leer(limpio, { hoy: hoy() });
    const deLaFicha =
      PREGUNTA.test(texto) &&
      (PRECIO.test(texto) || DEL_TEXTO.some(([, patron]) => patron.test(texto))) &&
      !pideAviso(limpio);
    const pideOtraCosa =
      traeCodigo ||
      deLaFicha ||
      (Boolean(borrador ?? gestion) && OTRO_MOMENTO.test(texto)) ||
      (queHacer(texto) !== undefined && !cuentaUnaAveria(texto)) ||
      [RESERVA, QUIERE_HUECO, QUIERE_UNA, CITA_PARA].some((patron) => patron.test(texto));
    // «No, déjalo» habla de la cita: ni se queja ni pide que le atienda nadie, aunque el modelo lo
    // crea.
    const loDeja = Boolean(borrador ?? gestion) && (LO_DEJA.test(texto) || COMO_ESTABA.test(texto));
    // Solo si se presenta: «me atendió Miguel» no es quien escribe.
    const sePresenta =
      /\b(?:soy|me llamo|nombre)\b/.test(texto) || sesion.aviso.curso?.espera === 'contacto';
    const nombre = sePresenta
      ? leerNombre(limpio, {
          propias,
          loEspera: false,
          propuesto: entendido.nombre,
          actual: undefined,
          pregunta: PREGUNTA.test(texto),
          cambia: false,
          telefono: true,
          conServicio: true,
          aMedias: false,
          resto: '',
        }).nombre
      : undefined;
    return {
      conversacion: sesion.clave,
      estado: sesion.aviso,
      vez: sesion.vez,
      alDia,
      mensaje,
      limpio,
      claves: new Set(
        entendido.peticiones
          .map((una) => una.clave)
          .filter((clave) => !loDeja || (clave !== 'persona' && clave !== 'queja')),
      ),
      nombre,
      pideOtraCosa,
      traeCodigo,
      traeDatos: Boolean(
        traeCodigo ||
          fechas.length ||
          horas.length ||
          periodo ||
          rango ||
          nombrados(texto).length ||
          daDatosDeLaCita(sesion, limpio, entendido),
      ),
      libre: !borrador && (!gestion || esperaCodigo(sesion)),
      conocido: {
        telefono: hecha?.cita.telefono ?? borrador?.telefono,
        nombre: hecha?.cita.nombre ?? borrador?.nombre,
      },
      dichos: esperaCodigo(sesion) ? (gestion?.dichos.slice(-2) ?? []) : [],
      retomar: () => retomar(sesion),
    };
  }

  /** Lo que había a medias cuando se habló del aviso. Sin su código, de la cita ya no hay nada. */
  function retomar(sesion: Sesion): string {
    const { gestion } = sesion;
    if (gestion?.suya && gestion.que) return `\n\n${repasar(gestion, gestion.suya)}`;
    if (gestion?.suya) return '';
    return terminar(sesion, '');
  }

  const nombresSuyos = (sesion: Sesion) => conocidas(sesion).map((una) => una.cita.nombre);
  /** «Mi marido tiene una cita el viernes» y, en el mensaje siguiente, «cancélala». */
  const sigueSiendoDeOtro = (sesion: Sesion, texto: string) =>
    sesion.citaAjena === sesion.vez - 1 && !/\b(?:la mia|mi (?:cita|reserva))\b/.test(texto);

  /** Lo que se dice de una cita sale de la agenda: otra conversación con su código pudo cambiarla. */
  function ponerAlDia(sesion: Sesion): void {
    const siguen = conocidas(sesion).filter((una) => {
      try {
        una.cita = agenda.ver(llaveDe(sesion, una));
      } catch (error) {
        if (error instanceof Rechazo) return false;
        throw error;
      }
      if (una.cita.estado === 'cancelada') sesion.cancelada = una.cita;
      return una.cita.estado === 'activa';
    });
    conocer(sesion, siguen);
  }

  /**
   * Lo que se dice sobre una cita que ya existe, mientras se está con ella. Devuelve nada si el
   * mensaje va de otra cosa.
   */
  function gestionar(
    sesion: Sesion,
    { codigos, mal, limpio }: CodigosLeidos,
    entendido: Entendido,
    alDia: boolean,
  ): string | undefined {
    const { gestion } = sesion;
    // Lo único que mueve o cancela: un «sí» sin más, en respuesta a lo que se le ha repetido.
    if (gestion?.suya && gestion.espera === 'si' && alDia && !codigos.length && !mal) {
      const { que, suya } = gestion;
      if ((que === 'mover' || que === 'cancelar') && esSiA(que, limpio, gestion.enDuda)) {
        return que === 'mover' ? mover(sesion, gestion, suya) : cancelar(sesion, gestion, suya);
      }
    }

    const texto = normalizar(limpio);
    const [codigo, ...mas] = codigos;
    if (codigo && codigo !== gestion?.suya?.codigo) {
      const pide = queHacer(texto.replaceAll('(codigo)', ' '), true);
      const previa = gestion ? sinSuCita(gestion) : sinServicioTodavia(sesion);
      const nueva: Gestion = {
        // «Mi código es …», tras pedir que se mueva, no es pedir que se enseñe.
        que: pide === 'duda' ? undefined : pide === 'ver' ? (previa?.que ?? 'ver') : pide,
        dichos: [...(previa?.dichos ?? []), limpio],
      };
      if (!pide) nueva.que = previa?.que;
      sesion.gestion = nueva;
      const aviso = mas.length
        ? `Vamos de una en una: al terminar con esta, ${segun('dime', 'dígame')} otra vez el código de la siguiente.\n\n`
        : '';
      // «Código …, ¿abrís los sábados?»: la duda que viene con el código también se contesta.
      const informado = PREGUNTA.test(texto) ? dudas(texto, entendido) : [];
      const sinSaber = entendido.peticiones.some((una) => una.clave === 'sin_dato');
      const respuesta = abrir(sesion, nueva, codigo);
      if (/[?¿]/.test(texto) && !pide && sinSaber && !informado.length && !nueva.que) {
        informado.push(algoMas());
      }
      return aviso + [...informado, respuesta].join('\n\n');
    }
    if (mal) {
      // Da otro código: la que tenía delante no era la suya, y un «vale» no puede ser para ella.
      const previa = gestion && sinSuCita(gestion);
      sesion.gestion = { que: previa?.que ?? 'ver', dichos: [...(previa?.dichos ?? []), limpio] };
      return codigoMalEscrito();
    }
    if (!gestion) return undefined;

    if (gestion.suya) return seguirConLaSuya(sesion, gestion, gestion.suya, limpio, entendido);
    return seguirSinSaberCual(sesion, gestion, limpio, entendido);
  }

  /** Lo que quería hacer y adónde, sin la cita con la que se estaba: ha dado otro código. */
  const sinSuCita = ({ que, dichos }: Gestion): Gestion => ({ que, dichos });

  /**
   * Una reserva que aún no sabe ni el servicio, y llega un código: lo que quería era tocar la que
   * ya tiene. Se deja la reserva y se conserva lo que dijo.
   */
  function sinServicioTodavia(sesion: Sesion): Gestion | undefined {
    if (!sesion.borrador || sesion.borrador.servicio) return undefined;
    sesion.borrador = undefined;
    sesion.espera = undefined;
    const dichos = sesion.historial.slice(-2).map((uno) => uno.mensaje);
    const pide = dichos.map((dicho) => queHacer(normalizar(dicho), true));
    const que = pide.findLast((una) => una === 'mover' || una === 'cancelar');
    return { que: que === 'mover' || que === 'cancelar' ? que : undefined, dichos };
  }

  /** La única puerta a una cita que no se ha reservado aquí: su código. */
  function abrir(sesion: Sesion, gestion: Gestion, codigo: string): string {
    let cita: Cita;
    try {
      cita = agenda.ver({ codigo, conversacion: sesion.clave });
    } catch (error) {
      if (!(error instanceof Rechazo)) throw error;
      const mientras = `No he cambiado ni cancelado nada. Si no ${segun('das', 'da')} con él, ${llama}.`;
      return error.motivo === 'demasiados_intentos'
        ? `${error.message} ${mientras}`
        : `${error.message} ${segun('Míralo bien y escríbemelo', 'Mírelo bien y escríbamelo')} otra vez: son diez letras y números. ${mientras}`;
    }
    if (cita.estado === 'cancelada') {
      return terminar(
        sesion,
        `Esa cita está cancelada, así que no hay nada que mover ni cancelar:\n\n${datosSinCodigo(cita)}`,
      );
    }
    const suya = { codigo, cita };
    conocer(sesion, [...conocidas(sesion).filter((una) => una.codigo !== codigo), suya]);
    return empezarCon(sesion, gestion, suya);
  }

  /** Pide algo sobre una cita que ya existe, sin haber dado ningún código en este mensaje. */
  function empezarGestion(sesion: Sesion, que: Que | 'duda' | undefined, mensaje: string): string {
    const gestion: Gestion = { que: que === 'duda' ? undefined : que, dichos: [mensaje] };
    sesion.gestion = gestion;
    if (conocidas(sesion).length) return escoger(sesion, gestion, mensaje);
    const { cancelada } = sesion;
    const aviso = cancelada
      ? `La que se ha cancelado en esta conversación, ${enUnaFrase(cancelada)}, sigue cancelada. Si es otra:\n\n`
      : '';
    return aviso + pedirCodigo(gestion.que);
  }

  /** Con una sola no hay duda. Con varias, la que encaje con lo que dice. */
  function escoger(sesion: Sesion, gestion: Gestion, mensaje: string): string {
    const todas = conocidas(sesion);
    const texto = normalizar(mensaje);
    const { origen } = separarOrigen(texto);
    const donde = origen || (gestion.que === 'mover' && !gestion.cual ? '' : texto);
    const { fechas, horas } = leer(donde, { hoy: hoy() });
    // «No puedo ir el jueves, cancélala»: el día al que no puede ir es el de la cita.
    const noVa = /\b(?:no|tampoco)\b(?: \p{L}+){0,3} (?:ir|venir|asistir|acudir|llegar|voy|ire)\b/u;
    if (!fechas.length && (gestion.que !== 'mover' || noVa.test(texto))) {
      const { rechaza } = leer(texto, { hoy: hoy() });
      fechas.push(...rechaza.filter((una) => una.includes('-')));
    }
    const mismoDia = (una: Hecha) =>
      fechas.some(
        (fecha) =>
          fecha === una.cita.fecha ||
          (!/\d/.test((donde || texto).replace(/a las? .*/, '')) &&
            diaDeLaSemana(fecha) === diaDeLaSemana(una.cita.fecha)),
      );
    const [sola, ...otras] = todas;
    if (sola && !otras.length) {
      const deOtroServicio = nombrados(
        texto.match(
          /(?<!\b(?:una|otra) )\b(?:la|cita|reserva) (?:de|para)(?: \p{L}+){1,5}/u,
        )?.[0] ?? '',
      );
      const esOtra = deOtroServicio.length > 0 && !deOtroServicio.includes(sola.cita.servicio.id);
      if (esOtra || (origen && fechas.length && !mismoDia(sola))) {
        const cual = `La que tengo abierta en esta conversación es otra: ${enUnaFrase(sola.cita)}.`;
        gestion.suya = undefined;
        return `${cual}\n\n${pedirCodigo(gestion.que)}`;
      }
      return empezarCon(sesion, gestion, sola);
    }
    const servicios = nombrados(texto);
    const puesto = ['primera', 'segunda', 'tercera', 'cuarta', 'quinta'].findIndex((una) =>
      new RegExp(`\\b${una}\\b(?! hora)`).test(texto),
    );
    const ultima = /\bultima\b(?! hora)|\b(?:he hecho|acabo de)\b/.test(texto);
    const pistas = [
      servicios.length ? (una: Hecha) => servicios.includes(una.cita.servicio.id) : undefined,
      fechas.length ? mismoDia : undefined,
      horas.length ? (una: Hecha) => horas.includes(una.cita.hora) : undefined,
      puesto >= 0 ? (una: Hecha) => una === todas[puesto] : undefined,
      ultima ? (una: Hecha) => una === todas.at(-1) : undefined,
    ].filter((pista) => pista !== undefined);
    const encajan = pistas.length ? todas.filter((una) => pistas.every((pista) => pista(una))) : [];
    const [una, ...mas] = encajan;
    if (una && !mas.length) return empezarCon(sesion, gestion, una);
    if (gestion.que === 'ver') {
      return terminar(sesion, yaReservada(sesion, sesion.hecha ?? (todas.at(-1) as Hecha)));
    }
    gestion.cual = true;
    const cuales = (encajan.length ? encajan : todas).map(
      ({ cita }) => `- ${mayuscula(enUnaFrase(cita))}`,
    );
    const verbo = gestion.que ? `${gestion.que}` : 'mover o cancelar';
    const deUnaEnUna = TODAS.test(texto) ? 'Vamos de una en una. ' : '';
    return `${deUnaEnUna}¿Cuál ${segun('quieres', 'quiere')} ${verbo}? Todavía no he cambiado nada.\n${cuales.join('\n')}`;
  }

  /** Ya se sabe qué cita es: se enseña, o se repite qué va a pasar con ella. */
  function empezarCon(sesion: Sesion, gestion: Gestion, suya: Hecha): string {
    const { dichos } = gestion;
    if (dichos.some((dicho) => diceAdonde(gestion.que, suya, dicho))) gestion.que = 'mover';
    const { que } = gestion;
    gestion.suya = suya;
    gestion.cual = false;
    if (yaPaso(suya.cita)) {
      const aviso =
        que === 'ver' || !que
          ? 'Esa cita ya ha pasado'
          : 'Esa cita ya ha pasado y no se puede cambiar';
      return terminar(sesion, `${aviso}:\n\n${datosDe(suya)}`);
    }
    if (!que || que === 'ver') {
      const laTuya = `Esta es ${segun('tu', 'su')} cita:\n\n${datosDe(suya)}`;
      if (sesion.borrador) return terminar(sesion, laTuya);
      gestion.que = undefined;
      gestion.espera = undefined;
      return `${laTuya}\n\n${segun('¿Quieres', '¿Quiere')} moverla o cancelarla?`;
    }
    // «Cancélala y dame otra para los frenos» no es moverla: la nueva es para otra cosa.
    const nuevaDeOtro = dichos.some(
      (dicho) =>
        HABLA_DE_CANCELAR.test(normalizar(dicho)) &&
        nombrados(normalizar(dicho)).some((id) => id !== suya.cita.servicio.id),
    );
    if (que === 'mover' && nuevaDeOtro) {
      gestion.que = 'cancelar';
      return `Primero cancelamos esta y después ${segun('me pides', 'me pide')} la nueva.\n\n${repasar(gestion, suya)}`;
    }
    if (que === 'cancelar') return repasar(gestion, suya);
    if (!servicioDe(suya.cita.servicio.id)) {
      return terminar(
        sesion,
        `Ese servicio ya no está en la lista y desde aquí no puedo buscarle otra hora, así que no he cambiado nada. ${mayuscula(llama)}.`,
      );
    }
    gestion.destino = destinoVacio(suya);
    const cambios = dichos.flatMap((dicho) => apuntarDestino(gestion, suya, dicho, ''));
    const paso = repasar(gestion, suya);
    const inicio =
      gestion.espera === 'si'
        ? []
        : [`Vamos a mover ${segun('tu', 'su')} cita: ${enUnaFrase(suya.cita)}.`];
    return [...inicio, ...cambios.filter(Boolean), paso].join('\n\n');
  }

  /**
   * «No puedo ir el jueves, ¿puede ser el viernes a las 12?»: no dice «mover», pero dice adónde. Si
   * solo quería verla hace falta además que lo pida: «¿a qué hora es, el jueves?» no la mueve.
   */
  function diceAdonde(que: Que | undefined, suya: Hecha, dicho: string): boolean {
    if (que === 'mover' || que === 'cancelar') return false;
    const texto = normalizar(dicho);
    const LO_PIDE_AHI =
      /\b(?:(?:quiero|quisiera|querria|queria|puedo|podria|prefiero) (?:ir|venir|pasar(?:me)?|llevar\p{L}*|que sea|tenerla)|pon(?:me|la|edme|edla|erla|ganme)|mejor|prefiero|(?:puede|podria|pueden) ser|(?:hay|teneis|tienes|tienen) (?:hueco|sitio|hora|algo)|podemos|dejar\p{L}*|(?:iria|vendria|viene|va) (?:bien|mejor))\b/u;
    if (que === 'ver' && !LO_PIDE_AHI.test(texto)) return false;
    const destino = destinoVacio(suya);
    apuntarDestino({ dichos: [], destino }, suya, dicho, '');
    const { fecha, dias, periodo, hora, horas, rango, elige } = destino;
    const otroDia = Boolean(dias || periodo || (fecha && fecha !== suya.cita.fecha));
    return otroDia || Boolean(hora || horas.length || rango || elige);
  }

  const destinoVacio = (suya: Hecha): Borrador => ({
    servicio: suya.cita.servicio.id,
    horas: [],
    siNo: [],
    noPuede: nada(),
    moviendo: suya,
  });

  /** Repite qué cita es y qué va a pasar, o pide lo que falta para saberlo. */
  function repasar(gestion: Gestion, suya: Hecha): string {
    gestion.vista = cuandoEs(suya.cita);
    if (gestion.que === 'mover' && gestion.destino) return pasoSiguiente(gestion, gestion.destino);
    gestion.espera = 'si';
    return `Esta es la cita que voy a cancelar:\n${datosSinCodigo(suya.cita)}\n\nTodavía no la he cancelado. Después no se puede recuperar.\n\n¿La cancelo? ${segun('Contesta', 'Conteste')} «sí», o «no» para dejarla como está.`;
  }

  /** Pasa al destino el día y la hora de un mensaje. Una entrada por cambio, como `apuntar`. */
  function apuntarDestino(
    gestion: Gestion,
    { cita: actual }: Hecha,
    mensaje: string,
    nombre: string,
  ): string[] {
    const { destino } = gestion;
    if (!destino) return [];
    const marcado = marcarNombres(mensaje, nombre, { propias, loEspera: false });
    const { origen, destino: adonde } = separarOrigen(normalizar(marcado));
    const texto = horaSuelta(enRelativo(adonde));
    const leido = leer(texto, {
      hoy: hoy(),
      espera: gestion.espera === 'si' ? 'si' : gestion.espera,
      periodo: destino.periodo,
      ofrecidas: destino.fecha ? [] : destino.ofrecidas,
      elegidas: [destino.fecha ?? actual.fecha, destino.hora ?? actual.hora],
      horasVistas: destino.horasVistas,
      hablada: destino.hablada,
    });
    // «A las 10», la que ya tiene, junto a otra hora es la de antes.
    if (!destino.fecha && leido.horas.length > 1 && leido.fechas.join() !== actual.fecha) {
      const otras = leido.horas.filter(
        (hora) => hora !== actual.hora && !lasDoce(hora, actual.hora),
      );
      if (otras.length) leido.horas = otras;
    }
    // «La cita del jueves a las 12», y es a las 10: la hora no es la que tiene, es la que quiere.
    if (origen && !leido.fechas.length && !leido.horas.length && !leido.rango) {
      const { horas } = leer(origen, { hoy: hoy() });
      if (horas.length && !horas.includes(actual.hora)) leido.horas = horas;
    }
    if (/\bmisma hora\b/.test(texto) && !leido.horas.length) leido.horas = [actual.hora];
    if (/\b(?:mismo|ese) dia\b/.test(texto) && !leido.fechas.length && !destino.fecha) {
      leido.fechas = [actual.fecha];
    }

    // «No llego, ¿podemos retrasarla media hora?» lo pide, aunque sea preguntando.
    const pregunta = PREGUNTA.test(texto) && queHacer(normalizar(mensaje)) !== 'mover';
    const cambios = apuntarCuando({
      espera: gestion.espera,
      cita: destino,
      texto,
      leido,
      // De quién es la cita ya se sabe: que el modelo la crea de otro no quita el día que dice.
      claves: new Set(),
      pregunta,
    });
    const daHora = Boolean(leido.horas.length || leido.rango || leido.elige);
    // «Otra hora», ante «¿La muevo?»: se vuelve a preguntar ese dato sin perder el otro.
    const [, ...cualPide] = OTRO_MOMENTO.exec(normalizar(mensaje)) ?? [];
    if (gestion.espera === 'si' && cualPide.includes('hora')) {
      quitarHora(destino);
      return [''];
    }
    if (gestion.espera === 'si' && cualPide.includes('dia')) {
      gestion.destino = destinoVacio({ codigo: destino.moviendo?.codigo ?? '', cita: actual });
      return [''];
    }
    // «A las 12», sin más, es el mismo día; «el viernes», sin más, a la misma hora.
    if (leido.relativa && daHora && !leido.fechas.length && !destino.fecha) {
      // «Una hora más tarde», aunque se le acaben de proponer otros días, es desde la que tiene.
      destino.fecha = actual.fecha;
      destino.periodo = undefined;
      destino.dias = undefined;
    }
    const soloLaHora = gestion.que === 'mover' && /^(?:solo )?(?:la )?hora[.!]*$/.test(texto);
    const cambiaLaHora = soloLaHora || CAMBIA_LA_HORA.test(texto);
    const sinDia = !destino.fecha && !destino.periodo && !destino.dias && !destino.ofrecidas;
    if (sinDia && !leido.fechaRara && (daHora || cambiaLaHora)) {
      destino.fecha = actual.fecha;
      cambios.push('');
    }
    const tieneHora =
      daHora || destino.hora || destino.horas.length || destino.rango || destino.elige;
    // «A las 25:00»: si dice una hora y no se entiende, no se le pone otra sin avisar.
    const horaRara =
      !daHora &&
      /\ba las? (?!mism|vez|tarde|semana|cita|manana|hora)\S|\b\d{1,2}(?:[:.h]\d*)?(?![\d/])|\b(?:tardecit\p{L}*|tarde|tempran\p{L}*|(?<!hasta )pront(?:o|it\p{L}*)|ultim[oa])\b(?! posible)/u.test(
        leido.resto.replace(/\(codigo\)/g, ''),
      );
    if (horaRara) {
      quitarHora(destino);
      cambios.push(`No he entendido a qué hora ${segun('quieres', 'quiere')} venir.`);
    } else if (
      destino.fecha &&
      destino.fecha !== actual.fecha &&
      !tieneHora &&
      !PIDE_HORAS.test(texto)
    ) {
      const libres = mirarHoras(destino, actual.servicio.id, destino.fecha).horas;
      if (libres.includes(actual.hora)) destino.horas = [actual.hora];
    }
    if (LA_RETRASA.test(texto) && !cambios.length) {
      destino.periodo = { desde: actual.fecha, hasta: sumarDias(actual.fecha, BUSCAR_DIAS) };
    }
    // Pide justo la que tiene.
    const queda = destino.horas.length ? destino.horas : destino.hora ? [destino.hora] : [];
    const esLaSuya =
      queda.includes(actual.hora) &&
      queda.every((hora) => hora === actual.hora || lasDoce(hora, actual.hora));
    if (destino.fecha === actual.fecha && esLaSuya) {
      quitarHora(destino);
      cambios.push(`${segun('Tu', 'Su')} cita ya es ${cuandoEs(actual)}.`);
    }
    return cambios;
  }
  /** «Jueves 4 11»: detrás del día y su número, el otro número es la hora. */
  const horaSuelta = (texto: string) =>
    texto.replace(
      new RegExp(`(${DIA_Y_NUMERO}),? (\\d{1,2})(?::(\\d{2}))?(?=$|[ ,;!?]*$|\\.$)`, 'u'),
      (todo, cual: string, ...grupos) => {
        const [h = '', minutos = '00'] = grupos.slice(-4, -2);
        return Number(h) < 24 ? `${cual} a las ${h}:${minutos}` : todo;
      },
    );
  /** 08:00 y 20:00: la misma hora dicha sin aclarar si es de la mañana o de la tarde. */
  const lasDoce = (a: string, b: string) => Math.abs(aMinutos(a) - aMinutos(b)) === 720;

  /** Los datos del negocio que pregunta con una cita suya entre manos. */
  function dudas(texto: string, entendido: Entendido, hablado?: string): string[] {
    const delServicio = PRECIO.test(texto) || nombrados(texto).length > 0;
    const claves = new Set(
      entendido.peticiones
        .map((una) => una.clave)
        .filter((clave) => clave.startsWith('servicio') && delServicio),
    );
    return informar({
      claves,
      texto,
      leido: leer(texto, { hoy: hoy() }),
      pregunta: PREGUNTA.test(texto),
      quiere: true,
      cita: { servicio: hablado, horas: [], siNo: [], noPuede: nada() },
      hablado,
    });
  }

  /** Pide una cita nueva, y no algo sobre la que ya tiene. */
  function pideOtraNueva(texto: string, entendido: Entendido, eligiendo = false): boolean {
    const pide = queHacer(texto);
    if (pide === 'mover' || pide === 'cancelar') return false;
    if (OTRA_HORA.test(texto) && !nombrados(texto).length) return false;
    if (QUIERE_HUECO.test(texto) || QUIERE_UNA.test(texto)) return true;
    // «La de los frenos», al preguntarle cuál, es la que ya tiene.
    const reserva = !eligiendo && entendido.peticiones.some((una) => una.clave === 'reservar');
    return (RESERVA.test(texto) || (reserva && !pide)) && nombrados(texto).length > 0;
  }

  /**
   * Mientras se espera el código: «ponme otra el viernes», «resérvame el 17». Al mover una, «ponme el
   * viernes» es adónde va, así que hace falta que diga «otra».
   */
  function pideOtraSinNombrarla(texto: string, mensaje: string, { que, cual }: Gestion): boolean {
    if (/mover|cancelar/.test(queHacer(texto) ?? '') || OTRO_DATO.test(texto)) return false;
    if (/\b(?:en vez|en lugar|mejor)\b/.test(texto)) return false;
    if (/\b(?:quiero|necesito|dame|ponme|hazme) otra[.!]*$/.test(texto)) return true;
    const otra = OTRA_MAS.test(texto);
    if (OTRA_APARTE.test(mensaje) || (RESERVA.test(texto) && otra)) return true;
    const { fechas, horas, periodo } = leer(texto, { hoy: hoy() });
    const cuando = fechas.length || horas.length || periodo;
    return !cual && que !== 'mover' && RESERVA.test(texto) && Boolean(cuando);
  }
  const pidiendoCita = (entendido: Entendido): Entendido => ({
    ...entendido,
    peticiones: [{ pide: '', clave: 'reservar' }],
  });

  const codigoNombrado = (texto: string) => /\bcodigos?\b/.test(texto);

  /** Falta saber qué cita es: se espera su código o que diga cuál de las suyas. */
  function seguirSinSaberCual(
    sesion: Sesion,
    gestion: Gestion,
    mensaje: string,
    entendido: Entendido,
  ): string | undefined {
    const texto = normalizar(mensaje);
    const claves = new Set(entendido.peticiones.map((una) => una.clave));
    const pregunta = PREGUNTA.test(texto);
    const pide = queHacer(texto);
    const accion = pide === 'mover' || pide === 'cancelar';
    if (pregunta && accion && PREGUNTA_NORMAS.test(texto))
      return `${sinDato}\n\n${sigueElCodigo()}`;
    if (pideOtraNueva(texto, entendido, gestion.cual)) {
      sesion.gestion = undefined;
      return undefined;
    }
    // «Apúntame otra igual para el 17», sin decir «cita» ni para qué: reservar no pide ningún código.
    if (pideOtraSinNombrarla(texto, mensaje, gestion)) {
      sesion.gestion = undefined;
      return contestar(sesion, mensaje, pidiendoCita(entendido), false);
    }
    if (!accion && !codigoNombrado(texto) && NO_TIENE_CITA.test(texto)) {
      sesion.gestion = undefined;
      return contestar(sesion, mensaje, pidiendoCita(entendido), false);
    }
    const deOtro = accion && sigueSiendoDeOtro(sesion, texto);
    if (deOtro || hablaDeOtros(mensaje, { propias, suyos: nombresSuyos(sesion), toca: accion })) {
      gestion.cual = false;
      return deOtros();
    }
    const loDeja = LO_DEJA.test(texto) || MEJOR_NO.test(texto) || COMO_ESTABA.test(texto);
    const seDespide = claves.has('despedida') && !pregunta;
    if (
      !accion &&
      !NO_TIENE_CODIGO.test(texto) &&
      (loDeja || seDespide || /^no[.!]*$/.test(texto))
    ) {
      return terminar(sesion, 'De acuerdo. No he cambiado ni cancelado ninguna cita.');
    }
    if (accion) {
      // «Quiero mover mi cita» ya no es lo que quiere quien ahora la cancela.
      if (gestion.que && gestion.que !== pide)
        gestion.dichos = pide === 'cancelar' ? [mensaje] : [];
      gestion.que = pide;
    }
    const informado = dudas(texto, entendido, sesion.servicioHablado);
    if (informado.length) return [...informado, sigueElCodigo()].join('\n\n');
    if (gestion.que === 'mover' && !gestion.cual)
      gestion.dichos = [...gestion.dichos, mensaje].slice(-4);
    const deAqui = /\b(?:la mia|la de aqui|la que (?:he|acabo|hice|tienes)|la nueva|esa)\b/.test(
      texto,
    );
    if (gestion.cual || (deAqui && conocidas(sesion).length)) {
      return escoger(sesion, gestion, mensaje);
    }
    // «¿Tenéis parking?», que no va de la cita.
    const soloDuda = [...claves].every((clave) => clave === 'sin_dato' || clave === 'ajeno');
    if (pregunta && soloDuda && !pide && !NO_TIENE_CODIGO.test(texto)) {
      return `${sinDato}\n\n${sigueElCodigo()}`;
    }
    if (NO_TIENE_CODIGO.test(texto) || !accion) return sinElCodigo();
    return pedirCodigo(gestion.que);
  }

  /** Se sabe qué cita es: se elige adónde va, se confirma o se deja como estaba. */
  function seguirConLaSuya(
    sesion: Sesion,
    gestion: Gestion,
    suya: Hecha,
    mensaje: string,
    entendido: Entendido,
  ): string | undefined {
    if (!conocidas(sesion).includes(suya)) {
      return terminar(sesion, `Esa cita se ha cancelado mientras tanto: ${enUnaFrase(suya.cita)}.`);
    }
    const texto = normalizar(mensaje);
    const claves = new Set(entendido.peticiones.map((una) => una.clave));
    const pregunta = PREGUNTA.test(texto);
    const { que } = gestion;
    const pide = queHacer(texto, true);
    const accion = pide === 'mover' || pide === 'cancelar' ? pide : undefined;
    const suyos = nombresSuyos(sesion);
    const deOtro = accion && sigueSiendoDeOtro(sesion, texto);
    const sigue = `${segun('Tu', 'Su')} cita sigue como estaba: ${enUnaFrase(suya.cita)}.`;
    const nadaHecho = `Todavía no ${que === 'cancelar' ? 'la he cancelado' : 'he cambiado nada'}.`;

    if (deOtro || hablaDeOtros(mensaje, { propias, suyos, toca: Boolean(queHacer(texto)) })) {
      if (!que) return deOtros();
      // «Cancela la de Leo», con la propia delante: no es la propia la que quiere cancelar.
      if (queHacer(texto)) return terminar(sesion, `${deOtros()}\n\n${sigue}`);
      return `${deOtros()}\n\n${repasar(gestion, suya)}`;
    }
    if (quiereOtroServicio(texto, suya)) {
      return que ? `${soloDiaYHora()}\n\n${repasar(gestion, suya)}` : soloDiaYHora();
    }
    if (pideOtraNueva(texto, entendido) && (OTRA_MAS.test(texto) || !que)) {
      sesion.gestion = undefined;
      return que ? `${sigue}\n\n${contestar(sesion, mensaje, entendido, false)}` : undefined;
    }
    // «¿Me cobráis algo?», al cancelar, no pregunta lo que vale el servicio.
    const deNormas = accion || que === 'cancelar' || /\b(?:cobr|penaliz|recarg)/.test(texto);
    if (pregunta && deNormas && PREGUNTA_NORMAS.test(texto) && !nombrados(texto).length) {
      return que ? `${sinDato}\n\n${repasar(gestion, suya)}` : sinDato;
    }
    if (pregunta && PREGUNTA_SI_YA.test(texto)) {
      const paso = que ? repasar(gestion, suya) : sigue;
      return !que || paso.includes('Todavía no') ? paso : `${nadaHecho}\n\n${paso}`;
    }

    // Con varias, habla de otra: «no, la del viernes», «cancela las dos».
    if (
      (que || accion) &&
      conocidas(sesion).length > 1 &&
      (TODAS.test(texto) || senalaOtra(sesion, suya, texto))
    ) {
      const otra: Gestion = { que: accion ?? que, dichos: [mensaje] };
      sesion.gestion = otra;
      return escoger(sesion, otra, mensaje);
    }
    if (que && pide === 'ver' && !apuntaAlgo(gestion, suya, mensaje)) {
      return `${sigue}\n\n${repasar(gestion, suya)}`;
    }

    // Se arrepiente, o dice que no a lo que se le ha repetido.
    const niega = /^(?:(?:pues|ah|uy|ay|bueno|perdon|espera|mira)[ ,.]+)*no\b/.test(texto);
    // «Me lo he pensado mejor» lleva un «mejor», pero no pide moverla.
    const dicha = queHacer(texto);
    const claramente =
      dicha === 'mover' || dicha === 'cancelar' ? dicha : pide === 'cancelar' ? pide : undefined;
    const cambiaDeAccion = claramente && claramente !== que;
    const momento = apuntaAlgo(gestion, suya, mensaje);
    const loDeja =
      COMO_ESTABA.test(texto) ||
      /\bmejor no[.!]*$/.test(texto) ||
      (niegaLaAccion(texto) && !claramente) ||
      (!claramente && (LO_DEJA.test(texto) || MEJOR_NO.test(texto)));
    if (loDeja && !cambiaDeAccion && !momento) return terminar(sesion, `De acuerdo. ${sigue}`);
    if (que === 'cancelar' && niega && !accion && !momento) {
      return terminar(sesion, `De acuerdo, no la cancelo. ${sigue}`);
    }

    const { telefono } = leer(texto, { hoy: hoy() });
    const otroTelefono = telefono && telefono !== suya.cita.telefono;
    if ((OTRO_DATO_DE_LA_CITA.test(texto) || otroTelefono) && !momento) {
      const aviso = soloDiaYHora();
      return que ? `${aviso}\n\n${repasar(gestion, suya)}` : aviso;
    }

    // «Mejor muévela al viernes», a «¿La cancelo?».
    const pideHueco = PIDE_MOVER.test(texto) && !DEL_TEXTO[0]?.[1].test(texto);
    const preguntaHoras = !que && PIDE_HORAS.test(texto) && pideHueco;
    const seMueve = preguntaHoras || (momento && (!pregunta || pideHueco));
    const nuevo = accion ?? (seMueve ? 'mover' : undefined);
    if (nuevo && nuevo !== que) {
      gestion.que = nuevo;
      gestion.dichos = [mensaje];
      gestion.espera = undefined;
      // «Cancela la de los frenos», con la del pinchazo delante, es otra.
      if (!que) return escoger(sesion, gestion, mensaje);
      return empezarCon(sesion, gestion, suya);
    }
    if (!que) {
      // «La segunda», a «¿Quieres moverla o cancelarla?».
      const puesto =
        /^(?:(?:pues|mejor|quiero) )*(?:la|lo|el) (primer|segund|ultim|1|2)[oa]?(?: (?:opcion|cosa))?[.!]*$/.exec(
          texto,
        )?.[1];
      if (puesto) {
        gestion.que = /^(?:primer|1)/.test(puesto) ? 'mover' : 'cancelar';
        gestion.dichos = [];
        return empezarCon(sesion, gestion, suya);
      }
      const noSabe = /\bno (?:lo )?(?:se|tengo claro)\b/.test(texto);
      if ((niega && !noSabe) || claves.has('despedida')) {
        return terminar(sesion, `De acuerdo. ${sigue}`);
      }
      // Lo que no dice nada nuevo recibe la misma pregunta, y no una reserva desde cero.
      const nadaNuevo = [...claves].every((clave) =>
        /^(?:reservar|confirmar|cita_existente|dejarlo|saludo|sin_dato)$/.test(clave),
      );
      if (esSi(mensaje) || pide === 'duda' || (nadaNuevo && !pregunta && pide !== 'ver')) {
        return `¿Qué ${segun('prefieres', 'prefiere')}: moverla a otro día u otra hora, o cancelarla?`;
      }
      if (pide === 'ver') return empezarCon(sesion, gestion, suya);
      sesion.gestion = undefined;
      return undefined;
    }

    const informado = dudas(texto, entendido, suya.cita.servicio.id);
    const cambios = que === 'mover' ? apuntarDestino(gestion, suya, mensaje, entendido.nombre) : [];
    if (que === 'mover' && !cambios.length && !informado.length && !pregunta) {
      if (gestion.espera === 'si' && niega) {
        gestion.destino = destinoVacio(suya);
        gestion.espera = 'cambio';
        return `De acuerdo, no la muevo ahí. ${sigue} Si ${segun('quieres', 'quiere')} otro día u otra hora, ${segun('dímelo', 'dígamelo')}.`;
      }
      if (gestion.espera !== 'si' && (niega || esSi(mensaje) || claves.has('despedida'))) {
        return terminar(sesion, `De acuerdo, no la muevo. ${sigue}`);
      }
    }
    const esperabaSi = gestion.espera === 'si';
    const paso = repasar(gestion, suya);
    const partes = [...informado];
    if (!cambios.length && !informado.length) {
      if (esperabaSi && !/[?¿]/.test(texto)) {
        partes.push(
          `No sé si ${segun('quieres', 'quiere')} seguir. Para confirmarlo, ${segun('contesta', 'conteste')} solo «sí». Para dejarla como está, «no».`,
        );
      } else if (pregunta) partes.push(sinDato);
      else if (!paso.includes('Todavía no')) partes.push(nadaHecho);
    } else if (pregunta && claves.has('sin_dato') && !informado.length) partes.push(algoMas());
    return [...partes, ...cambios.filter(Boolean), paso].join('\n\n');
  }

  /** «Mejor una puesta a punto», «frenos en vez del pinchazo», sobre una cita que ya existe. */
  const quiereOtroServicio = (texto: string, { cita }: Hecha) =>
    /\b(?:en vez|en lugar|mejor|sino)\b/.test(texto) &&
    !PREGUNTA.test(texto) &&
    !OTRA_MAS.test(texto) &&
    serviciosQueridos(texto).quiere.some((id) => id !== cita.servicio.id);

  /** «La del viernes», cuando se está con la del jueves y también tiene una el viernes. */
  function senalaOtra(sesion: Sesion, suya: Hecha, texto: string): boolean {
    const { origen } = separarOrigen(texto);
    if (!origen) return false;
    const { fechas } = leer(origen, { hoy: hoy() });
    const esDeEse = ({ cita }: Hecha) => fechas.includes(cita.fecha);
    return !esDeEse(suya) && conocidas(sesion).some(esDeEse);
  }

  /** Si el mensaje dice un día o una hora adonde llevarla. No apunta nada. */
  function apuntaAlgo(gestion: Gestion, suya: Hecha, mensaje: string): boolean {
    const destino = structuredClone(gestion.destino) ?? destinoVacio(suya);
    const prueba: Gestion = { ...gestion, destino };
    return apuntarDestino(prueba, suya, mensaje, '').length > 0;
  }

  /** Único sitio del que sale un «movida», y siempre con lo que devuelve la agenda. */
  function mover(sesion: Sesion, gestion: Gestion, suya: Hecha): string {
    const { fecha = '', hora = '' } = gestion.destino ?? {};
    const otraCosa = haCambiado(sesion, gestion, suya);
    if (otraCosa) return otraCosa;
    try {
      const cita = agenda.mover(llaveDe(sesion, suya), { fecha, hora });
      if (cita.fecha !== fecha || cita.hora !== hora || cita.estado !== 'activa') {
        throw new Error('La agenda no ha dejado la cita donde se le pidió.');
      }
      suya.cita = cita;
    } catch (error) {
      if (!(error instanceof Rechazo)) throw error;
      const aviso = `No he podido moverla, así que sigue como estaba: ${enUnaFrase(suya.cita)}.`;
      if (error.motivo === 'cita_pasada' || error.motivo === 'cita_cancelada') {
        return terminar(sesion, `${aviso} ${error.message}`);
      }
      return `${aviso}\n\n${repasar(gestion, suya)}`;
    }
    conocer(sesion, [...conocidas(sesion).filter((una) => una !== suya), suya]);
    return terminar(
      sesion,
      `Cita movida.\n\n${datosDe(suya)}\n\nLa hora de antes ya no es ${segun('tuya', 'suya')}. El código sigue siendo el mismo.`,
    );
  }

  /** Único sitio del que sale un «cancelada», y siempre con lo que devuelve la agenda. */
  function cancelar(sesion: Sesion, gestion: Gestion, suya: Hecha): string {
    const otraCosa = haCambiado(sesion, gestion, suya);
    if (otraCosa) return otraCosa;
    let cita: Cita;
    try {
      cita = agenda.cancelar(llaveDe(sesion, suya));
      if (cita.estado !== 'cancelada') throw new Error('La agenda no ha cancelado la cita.');
    } catch (error) {
      if (!(error instanceof Rechazo)) throw error;
      return terminar(sesion, `No he podido cancelarla. ${error.message}`);
    }
    conocer(
      sesion,
      conocidas(sesion).filter((una) => una !== suya),
    );
    sesion.cancelada = cita;
    return terminar(
      sesion,
      `Cita cancelada.\n\n${datosSinCodigo(cita)}\n\nEsa hora vuelve a quedar libre y el código ya no sirve.${sesion.borrador ? '' : ` Si ${segun('quieres', 'quiere')} otra cita, ${segun('dímelo', 'dígamelo')}.`}`,
    );
  }

  /** Otra conversación la ha tocado entre el resumen y el «sí»: ese «sí» era a otra cosa. */
  function haCambiado(sesion: Sesion, gestion: Gestion, suya: Hecha): string | undefined {
    if (!conocidas(sesion).includes(suya)) {
      return terminar(sesion, `Esa cita ya estaba cancelada: ${enUnaFrase(suya.cita)}.`);
    }
    if (gestion.vista === cuandoEs(suya.cita)) return undefined;
    return `Esa cita ha cambiado mientras hablábamos, así que no he hecho nada.\n\n${repasar(gestion, suya)}`;
  }

  /** Se acaba con la que ya existía. Si había una nueva a medias, se retoma. */
  function terminar(sesion: Sesion, texto: string): string {
    sesion.gestion = undefined;
    if (!sesion.borrador) return texto;
    return `${texto}\n\nSeguimos con la cita que ${segun('estabas', 'estaba')} pidiendo.\n\n${pasoSiguiente(sesion, sesion.borrador)}`;
  }

  /** «Recupérala»: no se puede, pero se puede volver a pedir igual. */
  function pedirlaOtraVez(sesion: Sesion, { servicio, ...cita }: Cita): string {
    const borrador: Borrador = {
      servicio: servicioDe(servicio.id)?.id,
      fecha: cita.fecha,
      horas: [cita.hora],
      siNo: [],
      noPuede: nada(),
      nombre: cita.nombre,
      telefono: cita.telefono,
    };
    sesion.borrador = borrador;
    return `Una cita cancelada no se puede recuperar, pero puedo reservarla de nuevo, con otro código.\n\n${pasoSiguiente(sesion, borrador)}`;
  }

  const pedirCodigo = (que: Que | undefined) => {
    const para = {
      ver: segun('enseñarte tu cita', 'enseñarle su cita'),
      mover: segun('mover tu cita', 'mover su cita'),
      cancelar: segun('cancelar tu cita', 'cancelar su cita'),
    };
    const quiero = que ? para[que] : segun('mover o cancelar tu cita', 'mover o cancelar su cita');
    return `Para ${quiero} necesito su código, las diez letras y números que ${segun('te', 'le')} di al reservarla. ¿Cuál es?\n\nDe momento no he cambiado ni cancelado nada. Si no lo ${segun('tienes', 'tiene')}, ${llama}.`;
  };
  const sigueElCodigo = () =>
    `Para seguir con ${segun('tu', 'su')} cita, ${segun('dime', 'dígame')} su código. No he cambiado ni cancelado nada.`;
  const sinElCodigo = () =>
    `Sin el código no puedo enseñar, mover ni cancelar ninguna cita, y desde aquí no se puede recuperar. Con un nombre o un teléfono no basta, porque los puede saber otra persona. No he cambiado ni cancelado nada.\n\nSi lo ${segun('encuentras, escríbemelo', 'encuentra, escríbamelo')}. Si no, ${llama}.`;
  const codigoMalEscrito = () =>
    `Ese código no está bien escrito: son diez letras y números, en dos grupos de cinco, y nunca lleva la O, la I, la L, la U, la V, el 0 ni el 1. ${segun('Míralo', 'Mírelo')} otra vez. No he cambiado ni cancelado nada.`;
  const soloDiaYHora = () =>
    `Desde aquí solo puedo cambiar el día y la hora, así que no he cambiado nada. Para el nombre o el teléfono, ${llama}. Si ${segun('quieres', 'quiere')} otro servicio, ${segun('pídeme', 'pídame')} una cita nueva y después ${segun('cancela', 'cancele')} esta.`;

  /** El modelo oye «movido» y cree que habla de una cita: es el cambio lo que se ha movido. */
  function corregirAveria(sesion: Sesion, mensaje: string, entendido: Entendido): Entendido {
    const { borrador, hecha, gestion } = sesion;
    if (borrador || hecha || gestion || !cuentaUnaAveria(normalizar(mensaje))) return entendido;
    const peticiones = entendido.peticiones.map((una) =>
      una.clave === 'cita_existente' ? { ...una, clave: 'reservar' } : una,
    );
    return { ...entendido, peticiones };
  }

  /** Lo que se confirmaría con un «sí», o nada si no se está esperando ninguno. */
  function loPendiente(gestion: Gestion | undefined): string | undefined {
    if (gestion?.espera !== 'si') return undefined;
    const { que, suya, destino, vista } = gestion;
    return [que, suya?.codigo, vista, destino?.fecha, destino?.hora].join(' ');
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
    // «Cancela mi cita y ponme otra el viernes» va de la que ya tiene.
    const deLaSuya = !borrador && /mover|cancelar/.test(queHacer(normalizar(mensaje)) ?? '');
    const aparte = deLaSuya ? undefined : separarOtra(mensaje, entendido, Boolean(borrador));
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
    const datos = leerMensaje(sesion, mensaje, entendido);
    const { leido, nombre, actual, trasOferta } = datos;
    const claves = new Set(entendido.peticiones.map((una) => una.clave));
    const pregunta = PREGUNTA.test(texto);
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
    const pideCita = reservaClara || QUIERE_HUECO.test(texto) || QUIERE_UNA.test(texto);
    // «Quiero cambiar la hora», sin nada a medias, es la de una cita que ya tiene.
    const quePide =
      queHacer(texto) !== 'cancelar' &&
      !borrador &&
      (CAMBIA_CUANDO.test(texto) ||
        // «Otra hora para un pinchazo» es una cita nueva; «otra hora para mi cita», no.
        (OTRA_HORA.test(texto) &&
          (!nombrados(sinSuNombre).length || /\bmi (?:cita|reserva)\b/.test(texto))))
        ? 'mover'
        : queHacer(texto);
    const tocaCita = quePide === 'mover' || quePide === 'cancelar';

    // Lo de los demás ni se cuenta ni cambia la cita propia, lo entienda el modelo como lo entienda.
    const suyos = [borrador?.nombre ?? '', ...nombresSuyos(sesion)];
    const deOtro = tocaCita && !borrador && sigueSiendoDeOtro(sesion, texto);
    if (deOtro || hablaDeOtros(mensaje, { propias, suyos, toca: tocaCita || quePide === 'ver' })) {
      if (borrador) return `${deOtros()}\n\n${pasoSiguiente(sesion, borrador)}`;
      if (hecha && !tocaCita) return `${yaReservada(sesion, hecha)}\n\n${soloLaDeAqui()}`;
      sesion.gestion = { que: tocaCita ? quePide : 'ver', dichos: [mensaje] };
      return deOtros();
    }
    if (tocaCita && pregunta && PREGUNTA_NORMAS.test(texto)) {
      return borrador ? `${sinDato}\n\n${pasoSiguiente(sesion, borrador)}` : sinDato;
    }
    if (!borrador && !hecha && sesion.cancelada) {
      const { cancelada } = sesion;
      if (RECUPERA.test(texto) && !pideCita) return pedirlaOtraVez(sesion, cancelada);
      if (pregunta && (PREGUNTA_SI_YA.test(texto) || /\bseguro\b|\bya esta\b/.test(texto)))
        return `Sí, esa cita está cancelada: ${enUnaFrase(cancelada)}.`;
    }
    // Con una nueva a medias, «cancela la que ya tenía» habla de la otra.
    if (borrador && tocaCita && hablaDeLaAnterior(texto, borrador, claves)) {
      return empezarGestion(sesion, quePide, mensaje);
    }

    // «El jueves» o «Ana Ruiz, 600 000 001», sin nada más, son datos y no otra cosa, aunque el
    // modelo los marque como una duda o algo privado.
    const soloDatos =
      (Boolean(borrador) || trasOferta) &&
      !pregunta &&
      !tocaCita &&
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
    const traeOtraCosa =
      daDatos ||
      datos.hablaDeCuando ||
      datos.diceQuienEs ||
      cambiaAlgo ||
      pideCita ||
      pregunta ||
      OTRO_MOMENTO.test(texto);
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
      if (!borrador) {
        sesion.gestion = { que: 'ver', dichos: [mensaje] };
        return sinCodigo();
      }
      for (const clave of ['sin_dato', 'privado', 'cita_existente']) claves.delete(clave);
      partes.push(sinCodigo());
    }
    if (!hecha && !borrador && PIDE_REPETIR.test(texto)) {
      if (!/\bcodigos?\b/.test(texto)) return empezarGestion(sesion, 'ver', mensaje);
      sesion.gestion = { que: 'ver', dichos: [mensaje] };
      return sinCodigo();
    }
    // «Anula lo del jueves» no nombra la cita, pero no hay otra cosa que anular.
    const sobreOtra =
      claves.has('cita_existente') || tocaCita || (quePide === 'ver' && !claves.has('privado'));
    // «No voy a poder ir»: quien avisa tiene cita, y hay que decirle cómo moverla o cancelarla.
    // «No puedo mañana», y nada más, tampoco es de quien pide una nueva.
    const soloAvisa =
      /^(?:hola[ ,.]+)?(?:al final )?no (?:voy a )?pod(?:er|re) .*$|^(?:hola[ ,.]+)?(?:al final )?no puedo (?:hoy|manana|ese dia|el \p{L}+)[ .!]*$/u.test(
        texto,
      );
    const noVa =
      (quePide === 'duda' || soloAvisa) &&
      !pideCita &&
      !trasOferta &&
      !nombrados(sinSuNombre).length &&
      !(pregunta && DEL_TEXTO.some(([, patron]) => patron.test(texto)));
    if (!borrador && !hecha && noVa) return empezarGestion(sesion, quePide, mensaje);
    if (
      !borrador &&
      !hecha &&
      sobreOtra &&
      (tocaCita || (!pideCita && !(claves.has('reservar') && quePide !== 'ver')))
    ) {
      return empezarGestion(sesion, quePide, mensaje);
    }

    const pideServicio =
      // También contar la avería: «se me ha roto la cadena y tengo un pinchazo».
      serviciosQueridos(sinSuNombre).quiere.length > 0 &&
      !pregunta &&
      !tocaCita &&
      !claves.has('despedida') &&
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
          (pideCita && (daDatos || Boolean(entendido.servicio))) ||
          // Insiste después de que se le explicara cómo pedir otra, o la que tenía ya ha pasado.
          (pideCita &&
            !pideLaSuya &&
            (sesion.dicho.includes(ofrecerOtra()) || yaPaso(hecha.cita))));
      const noLeVale = NO_LE_VALE.test(texto) && !servicioPreguntado && !nombraOtro;
      if (!sesion.porReservar.length && quiereOtroServicio(sinSuNombre, hecha))
        return soloDiaYHora();
      // También «600 000 002», a secas, si no es el que hay apuntado.
      const otroTelefono = Boolean(
        leido.telefono && leido.telefono !== hecha.cita.telefono && !sesion.porReservar.length,
      );
      const otroNombre = /\bme llamo\b/.test(texto) && nombre.nombre !== hecha.cita.nombre;
      const corrigeDato =
        (OTRO_DATO_DE_LA_CITA.test(texto) || otroTelefono || otroNombre) &&
        !servicioPreguntado &&
        !(pregunta && !CAMBIA.test(texto)) &&
        !apuntaAlgo({ dichos: [] }, hecha, mensaje);
      if (!quiereOtra && corrigeDato) return soloDiaYHora();
      if (!quiereOtra && !tocaCita && !(claves.has('despedida') && !pregunta)) {
        const eslaMisma = nombraLaSuya(hecha, leido);
        if (eslaMisma) return `Sí, ${segun('tu', 'su')} cita es ${cuandoEs(hecha.cita)}.`;
        // «¿Quedo a las 5 entonces?», y es a las 6: se le saca del error, no se le mueve.
        if (eslaMisma === false && pregunta && SE_ASEGURA.test(texto)) {
          return `No, ${segun('tu', 'su')} cita es ${cuandoEs(hecha.cita)}. Si ${segun('quieres', 'quiere')} otro día u otra hora, ${segun('dímelo', 'dígamelo')}.`;
        }
      }
      if (quiereOtra) siguiente = empezarOtra(sesion, hecha, sinSuNombre, leido);
      else if (noLeVale) return cambiarLaHecha(sesion, mensaje);
      // «¿Y puede ser una hora más tarde?» se cuenta desde la que tiene.
      else if (
        !pideLaSuya &&
        !servicioPreguntado &&
        !nombraOtro &&
        !claves.has('despedida') &&
        (!pregunta || (PIDE_MOVER.test(texto) && !PRECIO.test(texto))) &&
        apuntaAlgo({ dichos: [] }, hecha, mensaje)
      )
        return cambiarLaHecha(sesion, mensaje);
      else {
        const suya = pideLaSuya || sobreOtra || tocaCita || pideCita || claves.has('reservar');
        const seDespide = claves.has('despedida') && !tocaCita && !daDatos;
        if ((suya || claves.has('confirmar') || esSi(mensaje)) && !seDespide) {
          if (tocaCita && pregunta && PREGUNTA_SI_YA.test(texto)) return yaReservada(sesion, hecha);
          if (tocaCita || (daDatos && !pideLaSuya)) return cambiarLaHecha(sesion, mensaje);
          const porLaSuya = pideLaSuya || /\b(?:mis?|me|tengo|ya esta)\b/.test(texto);
          return sobreOtra && !porLaSuya && /cita|reserva|hora|quien/.test(texto)
            ? `${yaReservada(sesion, hecha)}\n\n${soloLaDeAqui()}`
            : `${yaReservada(sesion, hecha)}${loQueFalta(sesion) || `\n\n${ofrecerOtra()}`}`;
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
        (daDatos && !DEL_TEXTO[0]?.[1].test(texto) && !PRECIO.test(texto)));
    const sigueOferta = !borrador && Boolean(sesion.servicioHablado) && !pregunta;
    const quiere =
      Boolean(borrador ?? siguiente ?? pidePeroNo) ||
      claves.has('reservar') ||
      pideServicio ||
      contestaALaOferta ||
      (pideCita && !claves.has('privado')) ||
      // «¿Cuánto es la puesta a punto el jueves?»: el modelo a veces solo ve la pregunta.
      (cuando &&
        (Boolean(servicioPreguntado) ||
          ((nombrado || serviciosQueridos(sinSuNombre).quiere.length > 1) &&
            !DEL_TEXTO[0]?.[1].test(texto)))) ||
      (sigueOferta && (esSi(mensaje) || (cuando && !claves.has('sin_dato'))));

    if (
      borrador &&
      claves.has('cita_existente') &&
      !pideCita &&
      (!daDatos || (pregunta && !claves.has('reservar')))
    ) {
      partes.push(
        `Para ver, mover o cancelar una cita que ya ${segun('tengas', 'tenga')}, ${segun('dime', 'dígame')} su código. No he cambiado ni cancelado nada.`,
      );
    }

    if (servicioPreguntado) sesion.servicioHablado = servicioPreguntado.id;
    const cita = borrador ??
      siguiente ?? {
        horas: [],
        siNo: [],
        noPuede: nada(),
        // «Otra igual», tras cancelar la que tenía.
        servicio:
          pidePeroNo ??
          (/\botra (?:igual|mas|como)\b|\bla misma\b/.test(texto)
            ? servicioDe(sesion.cancelada?.servicio.id)?.id
            : undefined),
        ...datosDeAntes(hecha?.cita ?? sesion.cancelada),
      };
    const tenia = { nombre: borrador?.nombre, telefono: borrador?.telefono };
    const vistos = borrador?.ofrecidas?.join();
    const cambios = quiere
      ? apuntar({ sesion, cita, texto, sinSuNombre, nombre, leido, entendido })
      : [];
    const hablado = sesion.servicioHablado;
    partes.push(...informar({ claves, texto, leido, pregunta, quiere, cita, hablado }));

    if (!quiere) {
      if (!partes.length || (cuando && !claves.has('horario'))) partes.push(sinCita(hecha));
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
    const listar = claves.has('servicios');
    // Lo que da antes de que se le pida se le reconoce: si no, parece que no ha llegado.
    const nuevos = [
      cita.nombre && cita.nombre !== tenia.nombre && `el nombre (${cita.nombre})`,
      cita.telefono && cita.telefono !== tenia.telefono && `el teléfono (${cita.telefono})`,
    ].filter((dato) => typeof dato === 'string');
    const nadaDelDia = !daDatos || (Boolean(leido.telefono) && !cuando && !rechaza && !leido.rango);
    const yaPropuestos = Boolean(vistos) && nadaDelDia && nuevos.length > 0;
    const paso = pasoSiguiente(sesion, cita, listar, yaPropuestos);
    const faltaCuando = sesion.espera === 'dia' || sesion.espera === 'hora';
    if (borrador && nuevos.length && faltaCuando) cambios.push(`Apunto ${lista.format(nuevos)}.`);
    const soloRepite = PIDE_REPETIR.test(texto);
    if (pregunta || claves.has('sin_dato')) {
      const yaDicho =
        ['privado', 'ajeno', 'cita_existente'].some((clave) => claves.has(clave)) ||
        // «¿No hay nada más?» ya queda contestado con los días que siguen.
        Boolean(
          vistos &&
            (leido.periodo || leido.cualquierDia || leido.rechaza.length) &&
            !leido.fechas.length,
        ) ||
        partes.some((parte) => parte.includes('no tengo ese dato'));
      const algoHay = partes.length > 0 || cambios.length > 0;
      // No se intenta adivinar si lo contestado basta. Si ha servido de algo, se dice qué hacer con
      // el resto, y el resumen ya lo lleva siempre; si no, que no se sabe.
      if (!yaDicho && algoHay && (partes.length || sesion.espera !== 'si')) partes.push(algoMas());
      if (!yaDicho && !algoHay && !pideCita && !soloRepite && !DE_LA_RESERVA.test(sinSignos(texto)))
        partes.push(sinDato);
    }
    // «rosa pi», en minúsculas y sin que el modelo lo vea: se pregunta, y se dice cómo confirmarlo.
    if (nombre.posible && !cita.nombre) {
      partes.push(
        `No sé si «${nombre.posible}» es el nombre para la cita. Si lo es, ${segun('contesta', 'conteste')} «a nombre de ${nombre.posible}».`,
      );
    }
    const atascado = borrador && !cambios.length && !partes.length && !listar && !soloRepite;
    if (atascado) {
      partes.push(
        sesion.espera === 'si'
          ? `La cita aún no está reservada. Si está todo bien, ${segun('contesta', 'conteste')} solo «sí».`
          : 'La cita aún no está reservada: me falta un dato.',
      );
    }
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
  }): string[] {
    const { sesion, cita, texto, sinSuNombre, leido, entendido } = datos;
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
    const proponeOtro = PROPONE_OTRO.test(texto) && !PRECIO.test(texto);
    const soloPregunta =
      pregunta &&
      !proponeOtro &&
      ((!claves.has('reservar') && [...claves].some((c) => c.startsWith('servicio'))) ||
        // «¿Tiene garantía la puesta a punto?» no la pide.
        (Boolean(cita.servicio) && (PRECIO.test(texto) || !PIDE_CAMBIARLO.test(texto))));
    const deAntes = cita.servicio;
    const { quiere, quita } = serviciosQueridos(sinSuNombre, deAntes, entendido.servicio);
    // «Una pinchada y otra sin frenos, ¿puedo ir el 22?» pide las dos cosas, y no solo pregunta.
    const pideHueco =
      !deAntes &&
      !PRECIO.test(texto) &&
      Boolean(leido.fechas.length || leido.horas.length || leido.periodo || leido.rango);
    const juntos =
      soloPregunta && !pideHueco ? [] : serviciosJuntos(sinSuNombre, deAntes, entendido.servicio);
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
    } else if (entendido.servicio === 'otro' && !cita.servicio) {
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

    cambios.push(...apuntarCuando({ espera: sesion.espera, cita, texto, leido, claves, pregunta }));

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

  /** El día y la hora que dice el mensaje. Vale para una cita nueva y para la que se mueve. */
  function apuntarCuando(datos: {
    espera: Espera | undefined;
    cita: Borrador;
    texto: string;
    leido: Lectura;
    claves: Set<string>;
    pregunta: boolean;
  }): string[] {
    const { espera, cita, texto, leido, claves, pregunta } = datos;
    // «Ninguna», «a esa hora no puedo», «ese día no»: hablan de lo que se le acaba de ofrecer.
    const ninguna = /\bningun[oa]?\b(?! dia)/.test(texto);
    const rechaza = (una: string | undefined) => {
      if (!una) return;
      leido.rechaza.push(una);
      leido.descarta.push(una);
    };
    if (ninguna && espera === 'dia') cita.ofrecidas?.forEach(rechaza);
    if (ninguna && espera === 'hora') {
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
    if (preguntaHorario || pidePrivado || hablaDeOtraCosa) return [];
    return nadaMasAlla(cita, leido) ?? apuntarMomento(cita, leido);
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
    const libres = mirarHoras(cita, cita.servicio, cita.fecha).horas.filter(
      (una) => !cita.noPuede.horas.includes(una) && dentro(una, rango),
    );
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
      // Si era para dentro de semanas, se busca desde ahí y no desde hoy.
      if (cita.fecha > sumarDias(hoy(), 6)) {
        cita.periodo = { desde: cita.fecha, hasta: sumarDias(cita.fecha, BUSCAR_DIAS) };
      }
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
      ...datosDeAntes(hecha.cita),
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
  function datosDeAntes(cita: Cita | undefined): Partial<Borrador> {
    return cita ? { nombre: cita.nombre, telefono: cita.telefono } : {};
  }

  /** Los textos de la ficha que responden a lo que pregunta. */
  function informar(datos: {
    claves: Set<string>;
    texto: string;
    leido: Lectura;
    pregunta: boolean;
    quiere: boolean;
    cita: Borrador;
    /** El último servicio del que se ha hablado: «¿y cuánto tarda?». */
    hablado: string | undefined;
  }): string[] {
    const { claves, texto, leido, pregunta, quiere, cita, hablado } = datos;
    const temas = crearTemas(ficha, new Date(ahora()));
    // «Al jueves, ¿cuánto es?»: aunque el modelo solo vea la cita, el precio se contesta.
    const preguntaPrecio = pregunta && PRECIO.test(texto);
    const loPregunta = (clave: string) =>
      (pregunta ||
        (clave === 'contacto' && /\b(?:dame|pasame|quiero|necesito|puedo)\b/.test(texto))) &&
      DEL_TEXTO.some(([suya, patron]) => suya === clave && patron.test(texto));
    const deLaFicha = ['horario', 'servicios'].some(loPregunta);
    const deOtro = [...claves].some((clave) => clave.startsWith('servicio'));
    const elegidos = temas.filter((tema) => {
      const preguntado = nombradoEn(texto) ?? cita.servicio ?? hablado;
      if (tema.clave === 'sin_dato' && preguntaPrecio && preguntado) return false;
      if (preguntaPrecio && !deOtro && tema.clave === `servicio_${preguntado}`) {
        return true;
      }
      if (quiere && loPregunta(tema.clave)) return true;
      if (tema.clave === 'privado' && loPregunta('contacto')) return false;
      // «¿Qué precios tenéis?» está en la ficha aunque el modelo diga que no lo sabe.
      const noLoSabe = claves.has('sin_dato') && claves.size === 1;
      if (noLoSabe && /^(?:horario|servicios)$/.test(tema.clave) && loPregunta(tema.clave))
        return true;
      if (!claves.has(tema.clave)) return false;
      if (!quiere) return !(tema.clave === 'sin_dato' && noLoSabe && deLaFicha);
      // Pidiendo cita, el modelo marca además el servicio o el horario aunque no los pregunte.
      if (tema.clave.startsWith('servicio')) {
        if (tema.clave === 'servicios' && !cita.servicio) return false;
        const otro = tema.clave !== `servicio_${cita.servicio}`;
        return preguntaPrecio || (pregunta && (otro || !claves.has('reservar')));
      }
      if (tema.clave === 'horario') {
        return false;
      }
      // Lo que no se sabe lo dice `contestar`, cuando ya se ve si algo lo ha contestado.
      if (tema.clave === 'sin_dato') return false;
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
      textos.unshift(
        ...(leido.fechaRara ? [leido.fechaRara] : []),
        ...leido.fechas.map((fecha) => textoAbre(ficha, fecha, hoy())),
      );
    }
    if (finales.some((tema) => tema.clave === 'sin_dato')) return textos;
    // Pidiendo cita, el resumen va debajo y la nota lo alejaría.
    const conNota = finales.filter((tema) => !quiere || !tema.clave.startsWith('servicio'));
    const notas = conNota.flatMap((tema) => tema.nota ?? []);
    return [...textos, ...new Set(notas)];
  }

  const sinDato = crearTemas(ficha).find((tema) => tema.clave === 'sin_dato')?.texto ?? '';
  const algoMas = () =>
    `Si ${segun('pedías o preguntabas', 'pedía o preguntaba')} algo más, no tengo ese dato: para eso, ${llama}.`;
  const sinSignos = (texto: string) => texto.replace(/[^\p{L} ]/gu, '').trim();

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

  /** Las horas libres. Al mover una cita, su hueco cuenta como libre menos para dejarla igual. */
  function mirarHoras(
    { moviendo }: Borrador,
    servicio: string,
    fecha: string,
  ): Pick<HorasLibres, 'horas' | 'motivo' | 'mensaje'> {
    const { horas, motivo, mensaje } = agenda.horasLibres(servicio, fecha, moviendo?.codigo);
    const suya = moviendo?.cita;
    const otras = horas.filter((hora) => fecha !== suya?.fecha || hora !== suya.hora);
    if (otras.length || !horas.length) return { horas: otras, motivo, mensaje };
    return { horas: [], motivo: 'sin_huecos', mensaje: 'Ese día no queda ninguna otra hora.' };
  }

  /** Mira qué falta y lo pide. Todas las horas que nombra salen de la agenda. */
  function pasoSiguiente(
    sesion: { espera?: Espera },
    cita: Borrador,
    listar = false,
    /** Los días ya se le han enseñado y no ha dicho nada de ellos: basta con nombrarlos. */
    yaPropuestos = false,
  ): string {
    const servicio = servicioDe(cita.servicio);
    const avisos: string[] = [];
    let desde = hoy();

    if (cita.fecha) {
      // Sin servicio aún se puede saber si el día está cerrado: da igual con cuál se pregunte.
      const id = servicio?.id ?? ficha.servicios[0]?.id ?? '';
      const { horas, motivo, mensaje } = mirarHoras(cita, id, cita.fecha);
      if (!horas.length && (servicio || motivo !== 'sin_huecos')) {
        avisos.push(`Para el ${dia(cita.fecha)} no puede ser. ${mensaje}`);
        if (cita.fecha > desde && motivo !== 'demasiado_lejos') desde = cita.fecha;
        // «El sábado, y si no el lunes».
        cita.fecha = cita.siNo.find(
          (una) => una.includes('-') && mirarHoras(cita, id, una).horas.length,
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
      return [...avisos, proponerDias(servicio, cita, desde, yaPropuestos)].join('\n\n');
    }

    // Ese día no queda nada en el rato que quiere: se buscan otros, no las horas que ha rechazado.
    const { horas: todas } = mirarHoras(cita, servicio.id, cita.fecha);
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

    const { moviendo } = cita;
    if (moviendo) {
      sesion.espera = 'si';
      const { cita: actual } = moviendo;
      return [
        ...avisos,
        `Esta es la cita que voy a mover:\n- Servicio: ${actual.servicio.nombre}\n- Nombre: ${actual.nombre}\n- Ahora: ${cuandoEs(actual)}\n- Pasa a: ${cuandoEs({ fecha: cita.fecha, hora: cita.hora ?? '' })}`,
        `Todavía no he cambiado nada. ¿La muevo? ${segun('Contesta', 'Conteste')} «sí», o ${segun('dime', 'dígame')} otro día u otra hora.`,
      ].join('\n\n');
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
      `Solo queda apuntado lo de esta lista. Si ${segun('has pedido o preguntado', 'ha pedido o preguntado')} algo más, no tengo ese dato: ${llama}.`,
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
    const libres = mirarHoras(cita, servicio.id, fecha).horas.filter(
      (una) => !cita.noPuede.horas.includes(una),
    );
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
          const motivo = agenda.pega(servicio.id, { fecha, hora }, cita.moviendo?.codigo)?.motivo;
          return motivo === 'hora_ocupada' || motivo === 'no_cabe';
        });
        if (cogida)
          avisos.push(
            `A las ${cogida} no queda sitio: ${segun('te', 'le')} propongo las ${buenas[0]}.`,
          );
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
      const pega = agenda.pega(servicio.id, { fecha, hora }, cita.moviendo?.codigo);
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
        const horas = mirarHoras(cita, servicio.id, fecha).horas.filter(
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
    yaPropuestos = false,
  ): string {
    const { dias, sinSitioEntonces, aOtrasHoras } = diasConSitio(servicio, cita, desde);
    cita.ofrecidas = dias?.map(({ fecha }) => fecha);
    if (!dias) {
      return `No encuentro ningún hueco para ${servicio.nombre} en los próximos ${BUSCAR_DIAS} días. ${mayuscula(llama)}, o ${segun('dime', 'dígame')} otra fecha.`;
    }
    if (yaPropuestos) {
      const cuales = listaO.format(dias.map(({ fecha }) => `el ${dia(fecha)}`));
      return `Me falta saber cuándo: ¿${cuales}, y a qué hora? También ${segun('puedes', 'puede')} pedirme otra fecha.`;
    }
    let aviso = sinSitioEntonces ? 'En esas fechas no me queda nada libre. ' : '';
    if (aOtrasHoras) aviso = `A esas horas no me queda nada en ${BUSCAR_DIAS} días. A otras, sí. `;
    const { fechas, dias: deLaSemana } = cita.noPuede;
    const quitados = fechas.length || deLaSemana.length;
    const cuales = quitados
      ? `Sin contar los que no ${segun('te', 'le')} vienen bien, estos son los próximos días con sitio`
      : 'Estos son los próximos días con sitio';
    // «A primera hora», sin haber elegido día: la primera de cada uno.
    const extremo = cita.elige && !aOtrasHoras ? cita.elige : undefined;
    const suyas = (horas: string[]) =>
      extremo
        ? [horas.at(extremo === 'primera' ? 0 : -1) ?? '']
        : repartidas(horas, HORAS_POR_DIA_PROPUESTO);
    const texto = dias
      .map(({ fecha, horas }) => `- ${mayuscula(dia(fecha))}: ${lista.format(suyas(horas))}`)
      .join('\n');
    if (extremo) {
      const cual = extremo === 'primera' ? 'la primera' : 'la última';
      return `${servicio.nombre}. ${aviso}${cuales}, con ${cual} hora libre de cada uno:\n${texto}\n\n¿Qué día ${segun('te', 'le')} viene bien? También ${segun('puedes', 'puede')} pedirme otra fecha.`;
    }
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
    const [otra, ...mas] = sesion.enEspera;
    let sigue = loQueFalta(sesion);
    if (otra) {
      sesion.enEspera = mas;
      sigue = `\n\nSeguimos con la otra cita.\n\n${contestar(sesion, otra.mensaje, otra.entendido, false)}`;
    }
    return `Cita reservada.\n\n${datosDe(hecha)}\n\n${segun('Guarda', 'Guarde')} el código: identifica ${segun('tu', 'su')} cita y no se puede recuperar. Con él ${segun('puedes', 'puede')} verla, moverla o cancelarla en este chat.${sigue}`;
  }

  /** Recuerda lo que pidió junto a la cita que se acaba de hacer. */
  function loQueFalta({ porReservar }: Sesion): string {
    if (!porReservar.length) return '';
    return `\n\nQueda por reservar: ${nombres(porReservar)}. ${segun('Dime', 'Dígame')} a qué hora, y qué día si es otro.`;
  }

  const datosDe = ({ codigo, cita }: Hecha) => `- Código: ${codigo}\n${datosSinCodigo(cita)}`;
  function datosSinCodigo(cita: Cita): string {
    return [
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
  const ofrecerOtra = () =>
    `Si ${segun('quieres otra además, dime', 'quiere otra además, dígame')} «quiero otra cita».`;
  /** Si el día y la hora que dice son los de su cita. Nada, si no dice ninguno. */
  function nombraLaSuya({ cita }: Hecha, leido: Lectura): boolean | undefined {
    const { fechas, horas, rango, periodo, relativa, fechaRara } = leido;
    if (rango || periodo || relativa || fechaRara || !(fechas.length || horas.length)) {
      return undefined;
    }
    const suDia = !fechas.length || (fechas.length === 1 && fechas[0] === cita.fecha);
    return suDia && (!horas.length || horas.includes(cita.hora));
  }

  /** Pide un cambio sobre la que ha reservado o abierto en esta conversación. */
  function cambiarLaHecha(sesion: Sesion, mensaje: string): string {
    const texto = normalizar(mensaje);
    return empezarGestion(sesion, queHacer(texto, true) ?? 'mover', mensaje);
  }

  /** «Cancela la que ya tenía», con otra a medias: no es la que está pidiendo. */
  function hablaDeLaAnterior(texto: string, { fecha }: Borrador, claves: Set<string>): boolean {
    const { origen } = separarOrigen(texto);
    const fechas = origen ? leer(origen, { hoy: hoy() }).fechas : [];
    return (
      (claves.has('cita_existente') && /\bmi (?:cita|reserva)\b/.test(texto)) ||
      (fechas.length > 0 && !fechas.includes(fecha ?? '') && /\bcita|\breserva/.test(origen)) ||
      /\b(?:cita|reserva|la) (?:anterior|vieja|de antes|que (?:ya |he |hice|tengo|tenia|acabo|reserve|pedi))|\b(?:la|mi) (?:otra|primera|vieja)\b(?! (?:hora|semana))/.test(
        texto,
      )
    );
  }

  function dejar(sesion: Sesion): string {
    sesion.borrador = undefined;
    sesion.espera = undefined;
    sesion.servicioHablado = undefined;
    sesion.porReservar = [];
    sesion.enEspera = [];
    const otra = sesion.hecha
      ? `La que ya ${segun('tenías', 'tenía')} sigue en pie: ${minuscula(sesion.hecha.cita.servicio.nombre)}, el ${dia(sesion.hecha.cita.fecha)} a las ${sesion.hecha.cita.hora}.`
      : `Tampoco he tocado ninguna otra cita: si ya ${segun('tenías', 'tenía')} una, sigue igual.`;
    return `De acuerdo, lo dejo aquí y no reservo nada. ${otra}`;
  }

  const sinCodigo = () =>
    `En esta conversación no se ha reservado ninguna cita, y el código de una anterior no lo puedo recuperar. Si lo ${segun('tienes, escríbemelo y te', 'tiene, escríbamelo y le')} enseño la cita; si no, ${llama}.`;
  const deOtros = () =>
    `Por este chat no puedo consultar, mover ni cancelar citas de otras personas, ni dar sus datos: no he cambiado ni cancelado nada. Una cita solo se abre con el código que se dio al reservarla, la pida quien la pida. Si no lo ${segun('tienes', 'tiene')}, ${llama}.`;
  const soloLaDeAqui = () =>
    'Solo puedo enseñar la que se ha hecho en esta conversación, no las de otras personas.';
  const oferta = () =>
    `Si ${segun('quieres', 'quiere')} cita, ${segun('dime', 'dígame')} qué día ${segun('te', 'le')} viene bien.`;
  const sinCita = (hecha: Sesion['hecha']) =>
    hecha
      ? `${segun('Tu', 'Su')} cita sigue siendo el ${dia(hecha.cita.fecha)} a las ${hecha.cita.hora}.`
      : `No he reservado ninguna cita. Si ${segun('quieres', 'quiere')} una, ${segun('dime', 'dígame')} para qué servicio y qué día.`;

  const avisos = crearAvisos({
    ficha,
    agenda,
    hoy,
    noPuedo: [
      sinDato,
      algoMas(),
      sinElCodigo(),
      sinCodigo(),
      soloDiaYHora(),
      'Ese servicio no está entre los que ofrecemos.',
    ],
  });

  return { contexto, turno, contestado, recuerda, abandonar, retomarMensaje };
}

/** Claves entre las que elige el modelo, con cuándo toca cada una. */
export function clavesDelModelo(ficha: Ficha): { clave: string; cuando: string }[] {
  return [...ACCIONES, ...crearTemas(ficha)].map(({ clave, cuando }) => ({ clave, cuando }));
}
