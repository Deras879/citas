import { createHash } from 'node:crypto';
import { abrirBase, deUnaVez } from './base.ts';
import { crearCodigo, crearFreno, huellaDe } from './codigos.ts';
import type { Ficha } from './ficha.ts';
import { aHora, aMinutos, crearReloj, DIA_MS, type Momento, tramosDe } from './horas.ts';
import { type Motivo, Rechazo } from './rechazo.ts';

/** Las citas empiezan cada tantos minutos desde que se abre. */
const PASO_MINUTOS = 15;
/** Más allá no se dan citas: una fecha así suele ser un error, y la ficha no sabe qué se cerrará. */
const ANTELACION_DIAS = 365;
/** Lo que cabe en un aviso al que se le va añadiendo. */
const LARGO_DEL_MOTIVO = 4000;
/** Lo que se considera reciente en la página del dueño, y cuánto se enseña como mucho. */
const RECIENTE_DIAS = 7;
const MAXIMO_CAMBIOS = 40;
const MAXIMO_ATENDIDOS = 10;

export type Cita = Momento & {
  servicio: { id: string; nombre: string };
  /** Hora a la que acaba. */
  termina: string;
  nombre: string;
  telefono: string;
  estado: 'activa' | 'cancelada';
};

export type HorasLibres = {
  servicio: string;
  fecha: string;
  horas: string[];
  /** Por qué no hay ninguna. */
  motivo?: Motivo;
  mensaje?: string;
};

export type Cambio = {
  cita: { id: number; servicio: string; nombre: string; telefono: string };
  tipo: 'reservada' | 'movida' | 'cancelada';
  cuando: Momento;
  antes: Momento | null;
  despues: Momento | null;
};

export type Aviso = {
  id: number;
  cuando: Momento;
  nombre: string | null;
  contacto: string;
  /** Lo que necesita, con sus palabras. */
  motivo: string;
  /** Lo último que se habló, para no tener que volver a preguntar. */
  frases: Frase[];
};
export type AvisoDelPanel = Aviso & {
  /** Sube cada vez que el cliente añade algo o insiste. */
  version: number;
  /** Ya se atendió una vez y después el cliente añadió algo. */
  ampliado: boolean;
};
/** Todo lo que enseña la página del dueño. */
export type Panel = {
  ahora: Momento;
  /** Las activas, desde el lunes de esta semana. */
  citas: (Omit<Cita, 'servicio' | 'estado'> & { id: number; servicio: string })[];
  pendientes: AvisoDelPanel[];
  atendidos: AvisoDelPanel[];
  cambios: (Cambio & { id: number })[];
};
export type Frase = { quien: 'cliente' | 'bot'; texto: string };
type AvisoNuevo = {
  nombre?: string;
  contacto: string;
  motivo: string;
  frases?: Frase[];
  /** Cada conversación tiene un solo aviso: lo que se añada después se suma al que ya hay. */
  conversacion?: string;
};

/** Código con el que se maneja una cita y conversación desde la que se usa. */
export type Llave = {
  codigo: string;
  conversacion: string;
  /** Esa conversación ya abrió la cita con su código, así que no está probando suerte. */
  abierta?: boolean;
};

type FilaCita = {
  id: number;
  servicio_id: string;
  servicio: string;
  inicio: number;
  fin: number;
  estado: Cita['estado'];
  nombre: string;
  telefono: string;
};

export type Agenda = ReturnType<typeof abrirAgenda>;

type Opciones = {
  ficha: Ficha;
  /** Archivo de SQLite, o `:memory:` para que no quede nada al cerrar. */
  archivo: string;
  /** Las pruebas lo cambian para ponerse en otro día. */
  ahora?: () => number;
};

export function abrirAgenda({ ficha, archivo, ahora = Date.now }: Opciones) {
  const { enNegocio, instanteDe } = crearReloj(ficha.zonaHoraria);
  const base = abrirBase(archivo);
  const freno = crearFreno(ahora);
  const oyentes = new Set<() => void>();

  /** Todo lo que escribe pasa por aquí, para que la página del dueño se entere. */
  function escribir<T>(hacer: () => T): T {
    const resultado = deUnaVez(base, hacer);
    for (const oyente of oyentes) oyente();
    return resultado;
  }

  function servicioDe(id: string) {
    const servicio = ficha.servicios.find((uno) => uno.id === id);
    if (servicio) return servicio;
    const ids = ficha.servicios.map((uno) => uno.id).join(', ');
    throw new Rechazo('servicio_desconocido', `Ese servicio no existe. Los que hay son: ${ids}.`);
  }

  /** Por qué no puede haber citas en todo el día, si es que no puede. */
  function pegaDelDia(fecha: string): Rechazo | null {
    if (fecha < enNegocio(ahora()).fecha) {
      return new Rechazo('hora_pasada', 'Ese día ya ha pasado.');
    }
    const ultimo = enNegocio(ahora() + ANTELACION_DIAS * DIA_MS).fecha;
    if (fecha > ultimo) {
      return new Rechazo(
        'demasiado_lejos',
        `Solo se dan citas con ${ANTELACION_DIAS} días de antelación como mucho.`,
      );
    }
    const cierre = ficha.diasCerrados.find((dia) => dia.fecha === fecha);
    if (cierre) return new Rechazo('dia_cerrado', `Ese día está cerrado (${cierre.motivo}).`);
    if (!tramosDe(ficha, fecha).length) {
      const formato = new Intl.DateTimeFormat('es', { weekday: 'long', timeZone: 'UTC' });
      const dia = formato.format(new Date(`${fecha}T00:00:00Z`));
      return new Rechazo('dia_cerrado', `Ese día es ${dia} y está cerrado.`);
    }
    return null;
  }

  /** Comprueba todas las reglas. `cita` es la que se mueve, que no choca consigo misma. */
  function pegaDeLaHora(momento: Momento, minutos: number, cita = 0): Rechazo | null {
    const delDia = pegaDelDia(momento.fecha);
    if (delDia) return delDia;

    const { instante: inicio, existe } = instanteDe(momento);
    if (!existe) {
      return new Rechazo('hora_inexistente', 'Esa hora no existe ese día: se adelanta el reloj.');
    }
    if (inicio <= ahora()) return new Rechazo('hora_pasada', 'Esa hora ya ha pasado.');

    const tramos = tramosDe(ficha, momento.fecha);
    const tramo = tramos.find((t) => t.abre <= momento.hora && momento.hora < t.cierra);
    if (!tramo) {
      const horas = tramos.map((t) => `de ${t.abre} a ${t.cierra}`).join(' y ');
      return new Rechazo('fuera_de_horario', `A esa hora está cerrado. Ese día se abre ${horas}.`);
    }
    const fin = inicio + minutos * 60_000;
    if (fin > instanteDe({ fecha: momento.fecha, hora: tramo.cierra }).instante) {
      return new Rechazo(
        'no_cabe',
        `El servicio dura ${minutos} minutos y no da tiempo antes de cerrar a las ${tramo.cierra}.`,
      );
    }

    const choque = base
      .prepare(
        `SELECT min(inicio) AS inicio FROM citas
         WHERE estado = 'activa' AND inicio < ? AND fin > ? AND id <> ?`,
      )
      .get(fin, inicio, cita) as { inicio: number | null };
    if (choque.inicio !== null) {
      return choque.inicio <= inicio
        ? new Rechazo('hora_ocupada', 'Esa hora ya está ocupada.')
        : new Rechazo(
            'no_cabe',
            `El servicio dura ${minutos} minutos y no da tiempo antes de la siguiente cita.`,
          );
    }
    if ((aMinutos(momento.hora) - aMinutos(tramo.abre)) % PASO_MINUTOS) {
      return new Rechazo(
        'hora_no_ofrecida',
        `Las citas empiezan cada ${PASO_MINUTOS} minutos desde las ${tramo.abre}.`,
      );
    }
    return null;
  }

  function buscar(donde: 'huella' | 'citas.id', valor: string | number | bigint) {
    return base
      .prepare(
        `SELECT citas.*, nombre, telefono
         FROM citas JOIN clientes ON clientes.id = cliente_id WHERE ${donde} = ?`,
      )
      .get(valor) as FilaCita | undefined;
  }

  /** La única puerta a una cita. Si no abre, dice lo mismo exista o no exista. */
  function conCodigo({ codigo, conversacion, abierta }: Llave): FilaCita {
    if (!abierta) freno.comprobar(conversacion);
    const fila = buscar('huella', huellaDe(codigo));
    if (fila) return fila;
    if (!abierta) freno.apuntarFallo(conversacion);
    throw new Rechazo('codigo_incorrecto', 'Ese código no corresponde a ninguna cita.');
  }

  function exigirPendiente(cita: FilaCita): void {
    if (cita.estado === 'cancelada') {
      throw new Rechazo('cita_cancelada', 'Esa cita está cancelada.');
    }
    if (cita.inicio <= ahora()) {
      throw new Rechazo('cita_pasada', 'La hora de esa cita ya ha pasado y no se puede cambiar.');
    }
  }

  function presentar(id: number | bigint): Cita {
    const fila = buscar('citas.id', id);
    if (!fila) throw new Error(`No está la cita ${id}`);
    return {
      servicio: { id: fila.servicio_id, nombre: fila.servicio },
      ...enNegocio(fila.inicio),
      termina: enNegocio(fila.fin).hora,
      nombre: fila.nombre,
      telefono: fila.telefono,
      estado: fila.estado,
    };
  }

  function apuntar(
    cita: number | bigint,
    tipo: Cambio['tipo'],
    antes: number | null,
    despues: number | null,
  ): void {
    base
      .prepare('INSERT INTO cambios (cita_id, tipo, cuando, antes, despues) VALUES (?, ?, ?, ?, ?)')
      .run(cita, tipo, ahora(), antes, despues);
  }

  const momento = (instante: number | null) => (instante === null ? null : enNegocio(instante));

  function leerCambios(donde: string, valor: number | null, maximo = -1): Panel['cambios'] {
    const filas = base
      .prepare(
        `SELECT cambios.id, cita_id, servicio, nombre, telefono, tipo, cuando, antes, despues
         FROM cambios
         JOIN citas ON citas.id = cita_id
         JOIN clientes ON clientes.id = cliente_id
         WHERE ${donde}
         ORDER BY cambios.id DESC LIMIT ?`,
      )
      .all(valor, maximo) as (Pick<FilaCita, 'id' | 'servicio' | 'nombre' | 'telefono'> & {
      cita_id: number;
      tipo: Cambio['tipo'];
      cuando: number;
      antes: number | null;
      despues: number | null;
    })[];
    return filas.map(({ id, cita_id, servicio, nombre, telefono, ...cambio }) => ({
      id,
      cita: { id: cita_id, servicio, nombre, telefono },
      tipo: cambio.tipo,
      cuando: enNegocio(cambio.cuando),
      antes: momento(cambio.antes),
      despues: momento(cambio.despues),
    }));
  }

  function leerAvisos(donde = 'true', maximo = -1): AvisoDelPanel[] {
    const filas = base
      .prepare(
        `SELECT id, cuando, nombre, contacto, motivo, frases, version, atendido FROM avisos
         WHERE ${donde} ORDER BY avisos.cuando DESC, id DESC LIMIT ?`,
      )
      .all(maximo) as (Omit<Aviso, 'cuando' | 'frases'> & {
      cuando: number;
      frases: string;
      version: number;
      atendido: number | null;
    })[];
    return filas.map(({ atendido, ...fila }) => ({
      ...fila,
      cuando: enNegocio(fila.cuando),
      frases: JSON.parse(fila.frases) as Frase[],
      ampliado: atendido !== null && atendido !== fila.version,
    }));
  }

  /** La cita que se está moviendo no le quita sitio a la hora nueva. */
  const idDe = (codigo: string | undefined) =>
    codigo === undefined ? 0 : (buscar('huella', huellaDe(codigo))?.id ?? 0);

  return {
    /** Con `moviendo`, el código de la cita que se quiere cambiar de hora. */
    horasLibres(idServicio: string, fecha: string, moviendo?: string): HorasLibres {
      const servicio = servicioDe(idServicio);
      const suya = idDe(moviendo);
      const horas: string[] = [];
      let pega = pegaDelDia(fecha);
      if (!pega) {
        for (const { abre, cierra } of tramosDe(ficha, fecha)) {
          for (let m = aMinutos(abre); m < aMinutos(cierra); m += PASO_MINUTOS) {
            const hora = aHora(m);
            if (!pegaDeLaHora({ fecha, hora }, servicio.duracionMinutos, suya)) horas.push(hora);
          }
        }
        if (!horas.length) {
          pega = new Rechazo('sin_huecos', 'Ese día no queda ninguna hora para ese servicio.');
        }
      }
      return {
        servicio: servicio.id,
        fecha,
        horas,
        ...(pega && { motivo: pega.motivo, mensaje: pega.message }),
      };
    },

    /** Por qué no se puede reservar a esa hora, o nada si se puede. */
    pega(idServicio: string, momento: Momento, moviendo?: string): Rechazo | null {
      return pegaDeLaHora(momento, servicioDe(idServicio).duracionMinutos, idDe(moviendo));
    },

    /** El código solo se conoce aquí: después no hay forma de recuperarlo. */
    reservar(pedido: Momento & { servicio: string; nombre: string; telefono: string }): {
      codigo: string;
      cita: Cita;
    } {
      const servicio = servicioDe(pedido.servicio);
      return escribir(() => {
        const pega = pegaDeLaHora(pedido, servicio.duracionMinutos);
        if (pega) throw pega;
        const { nombre, telefono } = pedido;
        base
          .prepare('INSERT INTO clientes (nombre, telefono) VALUES (?, ?) ON CONFLICT DO NOTHING')
          .run(nombre, telefono);
        const cliente = base
          .prepare('SELECT id FROM clientes WHERE telefono = ? AND nombre = ?')
          .get(telefono, nombre) as { id: number };
        const codigo = crearCodigo();
        const inicio = instanteDe(pedido).instante;
        const fin = inicio + servicio.duracionMinutos * 60_000;
        const { lastInsertRowid: id } = base
          .prepare(
            `INSERT INTO citas (huella, cliente_id, servicio_id, servicio, inicio, fin)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run(huellaDe(codigo), cliente.id, servicio.id, servicio.nombre, inicio, fin);
        apuntar(id, 'reservada', null, inicio);
        return { codigo, cita: presentar(id) };
      });
    },

    ver(llave: Llave): Cita {
      return presentar(conCodigo(llave).id);
    },

    mover(llave: Llave, destino: Momento): Cita {
      return escribir(() => {
        const cita = conCodigo(llave);
        exigirPendiente(cita);
        // Mientras el servicio exista manda la ficha. Si se quitó, vale lo que se reservó.
        const minutos =
          ficha.servicios.find((uno) => uno.id === cita.servicio_id)?.duracionMinutos ??
          (cita.fin - cita.inicio) / 60_000;
        const actual = enNegocio(cita.inicio);
        if (destino.fecha === actual.fecha && destino.hora === actual.hora) {
          return presentar(cita.id);
        }
        const pega = pegaDeLaHora(destino, minutos, cita.id);
        if (pega) throw pega;
        const inicio = instanteDe(destino).instante;
        base
          .prepare('UPDATE citas SET inicio = ?, fin = ? WHERE id = ?')
          .run(inicio, inicio + minutos * 60_000, cita.id);
        apuntar(cita.id, 'movida', cita.inicio, inicio);
        return presentar(cita.id);
      });
    },

    /** Repetirlo no hace nada más: quien no supo si llegó la primera vez puede insistir. */
    cancelar(llave: Llave): Cita {
      return escribir(() => {
        const cita = conCodigo(llave);
        if (cita.estado === 'activa') {
          exigirPendiente(cita);
          base.prepare("UPDATE citas SET estado = 'cancelada' WHERE id = ?").run(cita.id);
          apuntar(cita.id, 'cancelada', cita.inicio, null);
        }
        return presentar(cita.id);
      });
    },

    /** Del cambio más nuevo al más antiguo; de todas las citas o de una. */
    historial(cita?: number): Cambio[] {
      const cambios = leerCambios('cita_id = coalesce(?, cita_id)', cita ?? null);
      return cambios.map(({ id: _, ...cambio }) => cambio);
    },

    dejarAviso({ nombre, contacto, motivo, frases = [], conversacion }: AvisoNuevo): void {
      const suya = conversacion && createHash('sha256').update(conversacion).digest('hex');
      escribir(() => {
        const previo = suya
          ? (base.prepare('SELECT id, motivo FROM avisos WHERE conversacion = ?').get(suya) as
              | { id: number; motivo: string }
              | undefined)
          : undefined;
        const lineas = new Set([...(previo?.motivo.split('\n') ?? []), ...motivo.split('\n')]);
        const todo = [...lineas].join('\n').slice(-LARGO_DEL_MOTIVO);
        const datos = [ahora(), nombre ?? null, contacto, todo, JSON.stringify(frases)] as const;
        if (previo) {
          base
            .prepare(
              `UPDATE avisos SET cuando = ?, nombre = coalesce(?, nombre), contacto = ?, motivo = ?,
               frases = ?, version = version + 1 WHERE id = ?`,
            )
            .run(...datos, previo.id);
        } else {
          base
            .prepare(
              `INSERT INTO avisos (cuando, nombre, contacto, motivo, frases, conversacion)
               VALUES (?, ?, ?, ?, ?, ?)`,
            )
            .run(...datos, suya ?? null);
        }
      });
    },

    /** Primero lo último que se ha dejado o añadido. */
    avisos(): Aviso[] {
      return leerAvisos().map(({ version: _, ampliado: __, ...aviso }) => aviso);
    },

    /**
     * Marca el aviso como atendido, o lo devuelve a pendientes. `version` es la que leyó el dueño:
     * si el cliente ha añadido algo desde entonces no se marca, para que no se quede sin leer.
     */
    atender(id: number, version: number, atendido: boolean): void {
      escribir(() => {
        const aviso = base.prepare('SELECT version FROM avisos WHERE id = ?').get(id) as
          | { version: number }
          | undefined;
        if (!aviso) throw new Rechazo('aviso_desconocido', 'Ese aviso ya no existe.');
        if (atendido && aviso.version !== version) {
          throw new Rechazo(
            'aviso_cambiado',
            'El cliente acaba de añadir algo a este aviso. Léelo antes de marcarlo.',
          );
        }
        base
          .prepare('UPDATE avisos SET atendido = ? WHERE id = ?')
          .run(atendido ? version : null, id);
      });
    },

    panel(): Panel {
      const hoy = enNegocio(ahora());
      const medianoche = Date.parse(`${hoy.fecha}T00:00:00Z`);
      const desdeElLunes = (new Date(medianoche).getUTCDay() + 6) % 7;
      const lunes = new Date(medianoche - desdeElLunes * DIA_MS).toISOString().slice(0, 10);
      const filas = base
        .prepare(
          `SELECT citas.id, servicio, inicio, fin, nombre, telefono
           FROM citas JOIN clientes ON clientes.id = cliente_id
           WHERE estado = 'activa' AND inicio >= ? ORDER BY inicio`,
        )
        .all(instanteDe({ fecha: lunes, hora: '00:00' }).instante) as Omit<
        FilaCita,
        'servicio_id' | 'estado'
      >[];
      return {
        ahora: hoy,
        citas: filas.map(({ inicio, fin, ...cita }) => ({
          ...cita,
          ...enNegocio(inicio),
          termina: enNegocio(fin).hora,
        })),
        pendientes: leerAvisos('atendido IS NOT version'),
        atendidos: leerAvisos('atendido = version', MAXIMO_ATENDIDOS),
        cambios: leerCambios('cuando > ?', ahora() - RECIENTE_DIAS * DIA_MS, MAXIMO_CAMBIOS),
      };
    },

    /** Llama a `oyente` cada vez que se guarda algo. Devuelve cómo dejar de hacerlo. */
    alCambiar(oyente: () => void): () => void {
      oyentes.add(oyente);
      return () => {
        oyentes.delete(oyente);
      };
    },

    cerrar(): void {
      if (base.isOpen) base.close();
    },
  };
}
