import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { z } from 'zod';
import type { Agenda } from './agenda.ts';
import { type Conversaciones, esquemaTurno } from './conversacion.ts';
import { ErrorHttp, escuchar, leerJson, responderJson, type Servidor } from './http.ts';
import { type Motivo, Rechazo } from './rechazo.ts';

/** Una para el flujo y otra para las páginas del dueño, que ven los datos de todos. */
export type Claves = { flujo: string; dueno: string };

/** Los demás rechazos son un 409: la petición está bien, pero la agenda no lo permite. */
const ESTADOS: Partial<Record<Motivo, number>> = {
  servicio_desconocido: 400,
  codigo_incorrecto: 404,
  demasiados_intentos: 429,
};

const VACIO = 'no puede estar vacío';
/** Quita espacios de más, saltos de línea y caracteres invisibles. */
const enUnaLinea = (valor: string) => valor.replace(/[\s\p{C}]+/gu, ' ').trim();
const textoCorto = (maximo: number) =>
  z.string().transform(enUnaLinea).pipe(z.string().min(1, VACIO).max(maximo));

const nombre = textoCorto(80).pipe(z.string().regex(/\p{L}/u, 'debe tener alguna letra'));
const telefono = z
  .string()
  .transform((valor) => valor.replace(/[\s().-]/g, '').replace(/^00/, '+'))
  .pipe(z.string().regex(/^\+?\d{9,15}$/, 'debe ser un teléfono de 9 a 15 cifras'));
const fecha = z.iso.date('debe ser una fecha real como "2027-01-07"');
const momento = {
  fecha,
  hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'debe ser una hora como "09:30"'),
};
const llave = {
  codigo: z.string().min(1, VACIO).max(100),
  conversacion: z.string().min(1, VACIO).max(100),
};

const esquemaHoras = z.object({ servicio: z.string(), fecha });
const esquemaReserva = z.object({ servicio: z.string(), ...momento, nombre, telefono });
const esquemaLlave = z.object(llave);
const esquemaMover = z.object({ ...llave, ...momento });
const esquemaAviso = z.object({
  nombre: nombre.optional(),
  contacto: textoCorto(200),
  motivo: z.string().trim().min(1, VACIO).max(2000),
  frases: z
    .array(z.object({ quien: z.enum(['cliente', 'bot']), texto: z.string().max(2000) }))
    .max(20)
    .optional(),
  conversacion: llave.conversacion.optional(),
});
const esquemaHistorial = z.object({
  cita: z
    .string()
    .regex(/^\d{1,15}$/, 'debe ser el número de una cita')
    .transform(Number)
    .optional(),
});

type Ruta = {
  /** Las del flujo las puede usar también el dueño; al revés no. */
  quien: keyof Claves;
  estado?: number;
  /** `datos` es el cuerpo en JSON, o lo que va tras la interrogación si es GET. */
  hacer: (agenda: Agenda, datos: unknown, conversaciones: Conversaciones) => object;
};

const RUTAS: Record<string, Ruta> = {
  'GET /horas': {
    quien: 'flujo',
    hacer: (agenda, datos) => {
      const pedido = validar(esquemaHoras, datos);
      return agenda.horasLibres(pedido.servicio, pedido.fecha);
    },
  },
  'POST /citas': {
    quien: 'flujo',
    estado: 201,
    hacer: (agenda, datos) => agenda.reservar(validar(esquemaReserva, datos)),
  },
  /** Un mensaje del chat, ya entendido por el modelo. Aquí se decide y se escribe la respuesta. */
  'POST /turnos': {
    quien: 'flujo',
    hacer: (_, datos, conversaciones) => ({
      respuesta: conversaciones.turno(validar(esquemaTurno, datos)),
    }),
  },
  // El código va en el cuerpo y no en la dirección, que acaba en registros e historiales.
  'POST /citas/ver': {
    quien: 'flujo',
    hacer: (agenda, datos) => ({ cita: agenda.ver(validar(esquemaLlave, datos)) }),
  },
  'POST /citas/mover': {
    quien: 'flujo',
    hacer: (agenda, datos) => {
      const pedido = validar(esquemaMover, datos);
      return { cita: agenda.mover(pedido, pedido) };
    },
  },
  'POST /citas/cancelar': {
    quien: 'flujo',
    hacer: (agenda, datos) => ({ cita: agenda.cancelar(validar(esquemaLlave, datos)) }),
  },
  'POST /avisos': {
    quien: 'flujo',
    estado: 201,
    hacer: (agenda, datos) => {
      agenda.dejarAviso(validar(esquemaAviso, datos));
      return { guardado: true };
    },
  },
  'GET /avisos': { quien: 'dueno', hacer: (agenda) => ({ avisos: agenda.avisos() }) },
  'GET /historial': {
    quien: 'dueno',
    hacer: (agenda, datos) => ({
      cambios: agenda.historial(validar(esquemaHistorial, datos).cita),
    }),
  },
};

function validar<T extends z.ZodType>(esquema: T, datos: unknown): z.infer<T> {
  const resultado = esquema.safeParse(datos);
  if (resultado.success) return resultado.data;
  const problemas = resultado.error.issues.map((uno) => {
    const falta = uno.code === 'invalid_type' && uno.message.endsWith('indefinido');
    return `${uno.path.join('.') || 'petición'}: ${falta ? 'falta este dato' : uno.message}`;
  });
  throw new ErrorHttp(400, problemas.join('; '));
}

export async function abrirApiAgenda(
  agenda: Agenda,
  claves: Claves,
  conversaciones: Conversaciones,
): Promise<Servidor> {
  // Se comparan las huellas, que miden siempre lo mismo.
  const huella = (clave: string) => createHash('sha256').update(clave).digest();
  const delFlujo = huella(claves.flujo);
  const delDueno = huella(claves.dueno);

  function quienEs(peticion: IncomingMessage): keyof Claves {
    const clave = peticion.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1] ?? '';
    const recibida = huella(clave);
    if (timingSafeEqual(recibida, delDueno)) return 'dueno';
    if (timingSafeEqual(recibida, delFlujo)) return 'flujo';
    throw new ErrorHttp(401, 'Hace falta la clave de la agenda.');
  }

  async function atender(peticion: IncomingMessage, respuesta: ServerResponse): Promise<void> {
    // Lo primero: sin clave no se sabe ni qué direcciones hay.
    const quien = quienEs(peticion);
    const [direccion = '/', consulta = ''] = (peticion.url ?? '/').split('?');
    const ruta = RUTAS[`${peticion.method} ${direccion}`];
    if (!ruta) throw new ErrorHttp(404, 'La agenda no tiene esa dirección.');
    if (ruta.quien === 'dueno' && quien !== 'dueno') {
      throw new ErrorHttp(403, 'Esto solo lo puede ver el dueño.');
    }
    const datos =
      peticion.method === 'GET'
        ? Object.fromEntries(new URLSearchParams(consulta))
        : await leerJson(peticion);
    responderJson(respuesta, ruta.estado ?? 200, ruta.hacer(agenda, datos, conversaciones));
  }

  const servidor = createServer((peticion, respuesta) => {
    atender(peticion, respuesta).catch((error: unknown) => {
      if (error instanceof Rechazo) {
        const { motivo, message, esperaSegundos } = error;
        if (esperaSegundos) respuesta.setHeader('retry-after', esperaSegundos);
        responderJson(respuesta, ESTADOS[motivo] ?? 409, { motivo, error: message });
      } else if (error instanceof ErrorHttp) {
        responderJson(respuesta, error.estado, {
          motivo: 'peticion_incorrecta',
          error: error.message,
        });
      } else {
        console.error(error);
        responderJson(respuesta, 500, { motivo: 'fallo', error: 'La agenda ha fallado.' });
      }
    });
  });
  return escuchar(servidor);
}
