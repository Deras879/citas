import { DatabaseSync } from 'node:sqlite';
import { ErrorDeUso } from './ficha.ts';

/** Lo que lleva a cada versión desde la anterior. Las ya publicadas no se tocan: se añade otra. */
const VERSIONES = [
  `
  CREATE TABLE clientes (
    id INTEGER PRIMARY KEY,
    nombre TEXT NOT NULL,
    telefono TEXT NOT NULL,
    UNIQUE (telefono, nombre)
  ) STRICT;
  CREATE TABLE citas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    -- El código no se guarda, solo su huella: quien lea este archivo no puede usar las citas.
    huella TEXT NOT NULL UNIQUE,
    cliente_id INTEGER NOT NULL REFERENCES clientes (id),
    servicio_id TEXT NOT NULL,
    servicio TEXT NOT NULL,
    -- Instantes en milisegundos desde 1970.
    inicio INTEGER NOT NULL,
    fin INTEGER NOT NULL CHECK (fin > inicio),
    estado TEXT NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa', 'cancelada'))
  ) STRICT;
  CREATE INDEX citas_activas ON citas (inicio) WHERE estado = 'activa';
  CREATE TABLE cambios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cita_id INTEGER NOT NULL REFERENCES citas (id),
    tipo TEXT NOT NULL CHECK (tipo IN ('reservada', 'movida', 'cancelada')),
    cuando INTEGER NOT NULL,
    antes INTEGER,
    despues INTEGER
  ) STRICT;
  CREATE INDEX cambios_por_cita ON cambios (cita_id);
  CREATE TABLE avisos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cuando INTEGER NOT NULL,
    nombre TEXT,
    contacto TEXT NOT NULL,
    texto TEXT NOT NULL
  ) STRICT;
  `,
  // Un aviso por conversación, con lo último que se habló.
  `
  ALTER TABLE avisos RENAME COLUMN texto TO motivo;
  ALTER TABLE avisos ADD COLUMN frases TEXT NOT NULL DEFAULT '[]';
  -- La huella: con la conversación misma se podría seguir hablando en ella.
  ALTER TABLE avisos ADD COLUMN conversacion TEXT;
  CREATE UNIQUE INDEX avisos_por_conversacion ON avisos (conversacion);
  `,
  // `version` sube cuando el cliente añade algo, y `atendido` es la que atendió el dueño: si no
  // coinciden, el aviso está pendiente.
  `
  ALTER TABLE avisos ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE avisos ADD COLUMN atendido INTEGER;
  `,
];

/** Abre el archivo de la agenda y crea o pone al día sus tablas. */
export function abrirBase(archivo: string): DatabaseSync {
  let base: DatabaseSync | undefined;
  try {
    // Si otro proceso está escribiendo, se espera a que acabe.
    base = new DatabaseSync(archivo, { timeout: 5000 });
    base.exec('BEGIN IMMEDIATE');
    const { user_version: version } = base.prepare('PRAGMA user_version').get() as {
      user_version: number;
    };
    if (version > VERSIONES.length) {
      throw new Error('lo creó una versión más nueva de este programa');
    }
    for (const paso of VERSIONES.slice(version)) base.exec(paso);
    base.exec(`PRAGMA user_version = ${VERSIONES.length}`);
    base.exec('COMMIT');
    return base;
  } catch (error) {
    base?.close();
    throw new ErrorDeUso(`No se puede abrir la agenda ${archivo}: ${(error as Error).message}`);
  }
}

/** Todo o nada, y de uno en uno aunque otro proceso tenga abierto el mismo archivo. */
export function deUnaVez<T>(base: DatabaseSync, hacer: () => T): T {
  base.exec('BEGIN IMMEDIATE');
  try {
    const resultado = hacer();
    base.exec('COMMIT');
    return resultado;
  } catch (error) {
    if (base.isTransaction) base.exec('ROLLBACK');
    throw error;
  }
}
