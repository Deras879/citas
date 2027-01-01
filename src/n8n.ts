import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { ErrorDeUso } from './ficha.ts';
import { alCerrar, matarArbol } from './procesos.ts';
import { CARPETA_N8N, RAIZ, VERSION_N8N } from './rutas.ts';

const FLUJO = join(RAIZ, 'n8n', 'bot.json');
const VIGIA = join(RAIZ, 'n8n', 'vigia.cjs');
const MAXIMO_ARRANQUE_MS = 180_000;
const INTENTOS = 3;
/** Va seguido del proceso que la creó. */
const PREFIJO_CARPETA = 'citas-n8n-';

export type Modelo = {
  url: string;
  nombre: string;
  /** Lo que se espera como mucho a cada respuesta del modelo. */
  esperaMs: number;
};

export type N8n = {
  /** Dirección donde el flujo recibe los mensajes. */
  webhook: string;
  puertos: number[];
  carpeta: string;
  proceso: ChildProcess;
  parar: () => Promise<void>;
};

type Opciones = {
  modelo: Modelo;
  /** Dirección de la API de la agenda y la clave que tiene el flujo para usarla. */
  agenda: { url: string; clave: string };
  avisar?: (texto: string) => void;
  /** Módulos que se cargan dentro de n8n. Lo usan las pruebas para vigilar qué conexiones abre. */
  precargar?: string[];
};

export function n8nInstalado(carpeta = CARPETA_N8N): boolean {
  try {
    const paquete = readFileSync(join(carpeta, 'node_modules', 'n8n', 'package.json'), 'utf8');
    // npm escribe .package-lock.json al final: sin él, la instalación se quedó a medias.
    return (
      JSON.parse(paquete).version === VERSION_N8N &&
      existsSync(join(carpeta, 'node_modules', '.package-lock.json'))
    );
  } catch {
    return false;
  }
}

/**
 * Instala n8n si falta. Lo hace en una carpeta aparte y la cambia de nombre al terminar:
 * una instalación cortada no deja nada a medias y dos a la vez no se pisan.
 */
export async function asegurarN8n(avisar: (texto: string) => void = console.log): Promise<void> {
  if (n8nInstalado()) return;
  avisar(`Instalando n8n ${VERSION_N8N} en ${CARPETA_N8N}. Solo pasa una vez y tarda minutos…`);
  await mkdir(dirname(CARPETA_N8N), { recursive: true });
  const provisional = await mkdtemp(`${CARPETA_N8N}-instalando-`);
  const borrar = alCerrar(() => borrarCarpeta(provisional));
  try {
    const codigo = await new Promise<number | null>((listo, fallo) => {
      const npm = spawn(
        `npm install n8n@${VERSION_N8N} --no-audit --no-fund --no-update-notifier --loglevel=error`,
        {
          cwd: provisional,
          shell: true,
          stdio: ['ignore', 'inherit', 'inherit'],
          detached: process.platform !== 'win32',
          // Sin las variables npm_* del proyecto, que apuntarían la instalación a él.
          env: Object.fromEntries(
            Object.entries(process.env).filter(([clave]) => !/^npm_/i.test(clave)),
          ),
        },
      );
      const matar = alCerrar(() => matarArbol(npm));
      npm.once('error', fallo);
      npm.once('exit', (salida) => {
        void matar();
        listo(salida);
      });
    });
    if (codigo !== 0) {
      throw new ErrorDeUso(
        'No se pudo instalar n8n. Mira el error de npm de arriba, comprueba la conexión y vuelve a probar.',
      );
    }
    if (n8nInstalado()) return;
    await rm(CARPETA_N8N, { recursive: true, force: true });
    await renombrar(provisional, CARPETA_N8N);
  } finally {
    await borrar();
  }
}

/** En Windows el antivirus puede retener unos segundos los archivos recién escritos. */
async function renombrar(de: string, a: string): Promise<void> {
  for (let intento = 1; ; intento++) {
    try {
      return await rename(de, a);
    } catch (error) {
      if (n8nInstalado()) return;
      if (intento === 20) throw error;
      await esperar(1000);
    }
  }
}

async function borrarCarpeta(carpeta: string): Promise<void> {
  await rm(carpeta, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}

/** Una ejecución matada de golpe no llega a borrar su carpeta: lo hace la siguiente. */
async function borrarCarpetasHuerfanas(): Promise<void> {
  for (const nombre of await readdir(tmpdir())) {
    if (!nombre.startsWith(PREFIJO_CARPETA)) continue;
    const pid = Number(nombre.slice(PREFIJO_CARPETA.length).split('-')[0]);
    if (!pid || estaVivo(pid)) continue;
    // Si no se puede, ya la borrará otra ejecución.
    await rm(join(tmpdir(), nombre), { recursive: true, force: true }).catch(() => {});
  }
}

function estaVivo(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

async function puertosLibres(cuantos: number): Promise<number[]> {
  const servidores = await Promise.all(
    Array.from({ length: cuantos }, async () => {
      const servidor = createServer();
      await new Promise<void>((listo, fallo) => {
        servidor.once('error', fallo);
        servidor.listen(0, '127.0.0.1', listo);
      });
      return servidor;
    }),
  );
  const puertos = servidores.map((s) => (s.address() as { port: number }).port);
  await Promise.all(servidores.map((s) => new Promise((listo) => s.close(listo))));
  return puertos;
}

/** Del entorno de quien lo lanza, n8n solo recibe lo que un programa necesita para funcionar. */
function entornoDelSistema(): NodeJS.ProcessEnv {
  const permitidas =
    /^(path|pathext|systemroot|systemdrive|windir|comspec|temp|tmp|tmpdir|home|userprofile|homedrive|homepath|appdata|localappdata|lang|lc_all|tz)$/i;
  return Object.fromEntries(
    Object.entries(process.env).filter(([clave]) => permitidas.test(clave)),
  );
}

export async function arrancarN8n(opciones: Opciones): Promise<N8n> {
  const { modelo, agenda, avisar = () => {}, precargar = [] } = opciones;
  await asegurarN8n(avisar);

  await borrarCarpetasHuerfanas();
  const carpeta = await mkdtemp(join(tmpdir(), `${PREFIJO_CARPETA}${process.pid}-`));
  let proceso: ChildProcess | undefined;
  const parar = alCerrar(async () => {
    if (proceso) await matarArbol(proceso);
    await borrarCarpeta(carpeta);
  });

  const lanzar = (argumentos: string[], env: NodeJS.ProcessEnv) => {
    const modulos = [VIGIA, ...precargar].flatMap((ruta) => ['--require', ruta]);
    const binario = join(CARPETA_N8N, 'node_modules', 'n8n', 'bin', 'n8n');
    const hijo = spawn(process.execPath, [...modulos, binario, ...argumentos], {
      // n8n lee el .env de la carpeta en la que arranca: que no encuentre ninguno.
      cwd: carpeta,
      env,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    });
    proceso = hijo;
    let salida = '';
    const apuntar = (trozo: Buffer) => {
      salida = (salida + trozo).slice(-4000);
    };
    hijo.stdout?.on('data', apuntar);
    hijo.stderr?.on('data', apuntar);
    return { hijo, salida: () => salida.trim() };
  };

  const comando = async (argumentos: string[], env: NodeJS.ProcessEnv, exito: RegExp) => {
    const { hijo, salida } = lanzar(argumentos, env);
    const limite = setTimeout(() => void matarArbol(hijo), MAXIMO_ARRANQUE_MS);
    const codigo = await new Promise<number | null>((listo, fallo) => {
      hijo.once('error', fallo);
      hijo.once('close', listo);
    }).finally(() => clearTimeout(limite));
    // Estos comandos pueden fallar y salir con 0: se comprueba además lo que dicen.
    if (codigo !== 0 || !exito.test(salida())) {
      throw new Error(`Falló «n8n ${argumentos[0]}» (código ${codigo}):\n${salida()}`);
    }
  };

  try {
    const clave = randomBytes(12).toString('hex');
    const base: NodeJS.ProcessEnv = {
      ...entornoDelSistema(),
      N8N_USER_FOLDER: carpeta,
      N8N_ENCRYPTION_KEY: clave,
      N8N_LOG_LEVEL: 'info',
      // Solo en este equipo.
      N8N_LISTEN_ADDRESS: '127.0.0.1',
      N8N_HOST: '127.0.0.1',
      N8N_RUNNERS_BROKER_LISTEN_ADDRESS: '127.0.0.1',
      // Sin telemetría ni consultas a servidores de n8n.
      N8N_DIAGNOSTICS_ENABLED: 'false',
      N8N_VERSION_NOTIFICATIONS_ENABLED: 'false',
      N8N_VERSION_NOTIFICATIONS_WHATS_NEW_ENABLED: 'false',
      N8N_DYNAMIC_BANNERS_ENABLED: 'false',
      N8N_TEMPLATES_ENABLED: 'false',
      N8N_PERSONALIZATION_ENABLED: 'false',
      // Estos módulos consultan catálogos en api.n8n.io aunque lo demás esté apagado.
      N8N_DISABLED_MODULES: 'community-packages,mcp-registry,instance-ai',
      N8N_LICENSE_AUTO_RENEW_ENABLED: 'false',
      // El flujo se cambia en git, no en el editor.
      N8N_DISABLE_UI: 'true',
      N8N_PUBLIC_API_DISABLED: 'true',
      // Rutas imposibles de adivinar: otra web u otra ejecución no pueden hablar con este flujo.
      N8N_ENDPOINT_WEBHOOK: `chat-${clave}`,
      // El flujo lee con $env las del modelo y las de la agenda.
      N8N_BLOCK_ENV_ACCESS_IN_NODE: 'false',
      MODELO_URL: modelo.url,
      MODELO_NOMBRE: modelo.nombre,
      MODELO_ESPERA_MS: String(modelo.esperaMs),
      AGENDA_URL: agenda.url,
      AGENDA_CLAVE: agenda.clave,
    };

    avisar('Preparando n8n…');
    const { id } = JSON.parse(readFileSync(FLUJO, 'utf8')) as { id: string };
    await comando(['import:workflow', `--input=${FLUJO}`], base, /Successfully imported 1/);
    await comando(['publish:workflow', `--id=${id}`], base, /Publishing workflow/);

    avisar('Arrancando n8n…');
    for (let intento = 1; ; intento++) {
      const puertos = await puertosLibres(2);
      const [puerto, puertoInterno] = puertos;
      const direccion = `http://127.0.0.1:${puerto}`;
      const { hijo, salida } = lanzar(['start'], {
        ...base,
        N8N_PORT: String(puerto),
        N8N_RUNNERS_BROKER_PORT: String(puertoInterno),
      });
      const webhook = `${direccion}/chat-${clave}/chat`;
      if (await estaListo(hijo, webhook)) {
        return { webhook, puertos, carpeta, proceso: hijo, parar };
      }
      await matarArbol(hijo);
      // Otro programa pudo quedarse el puerto entre elegirlo y usarlo.
      if (intento === INTENTOS || !/EADDRINUSE|already in use/i.test(salida())) {
        throw new Error(`n8n no arrancó:\n${salida()}`);
      }
    }
  } catch (error) {
    await parar();
    throw error;
  }
}

/**
 * n8n dice que está listo antes de atender el flujo recién publicado, así que se pregunta por el
 * propio flujo: con GET contesta que ahí solo admite POST, sin llegar a ejecutarlo.
 */
async function estaListo(hijo: ChildProcess, webhook: string): Promise<boolean> {
  const limite = Date.now() + MAXIMO_ARRANQUE_MS;
  while (Date.now() < limite && hijo.exitCode === null && hijo.signalCode === null) {
    const bien = await fetch(webhook, { signal: AbortSignal.timeout(2000) })
      .then(async (r) => /not registered for GET requests/.test(await r.text()))
      .catch(() => false);
    if (bien) return true;
    await esperar(200);
  }
  return false;
}
