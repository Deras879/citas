import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { matarArbol } from '../src/procesos.ts';
import { RAIZ } from '../src/rutas.ts';
import { abrirModeloFalso, type ModeloFalso } from './modelo-falso.ts';

let falso: ModeloFalso;
let carpeta: string;
const abiertos = new Set<ChildProcess>();

before(async () => {
  falso = await abrirModeloFalso();
  carpeta = await mkdtemp(join(tmpdir(), 'citas-prueba-'));
});

after(async () => {
  await Promise.all([...abiertos].map(matarArbol));
  await falso.cerrar();
  await rm(carpeta, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

/** Ejecuta lo mismo que `npm run dev`, con su carpeta temporal para ver qué deja. */
function lanzarDev(env: NodeJS.ProcessEnv) {
  const proceso = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/dev.ts'], {
    cwd: RAIZ,
    env: {
      ...process.env,
      MODELO_URL: falso.url,
      MODELO_NOMBRE: falso.nombre,
      PUERTO: '0',
      AGENDA: join(carpeta, 'agenda.sqlite'),
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  });
  abiertos.add(proceso);
  let salida = '';
  proceso.stdout.on('data', (trozo) => (salida += trozo));
  proceso.stderr.on('data', (trozo) => (salida += trozo));
  const fin = new Promise<number | null>((listo) => {
    proceso.once('close', (codigo) => {
      abiertos.delete(proceso);
      listo(codigo);
    });
  });
  return { proceso, fin, salida: () => salida };
}

test('sin Ollama o sin el modelo, dice qué hacer y no arranca', async () => {
  const sinOllama = lanzarDev({ MODELO_URL: 'http://127.0.0.1:1' });
  assert.equal(await sinOllama.fin, 1);
  assert.match(sinOllama.salida(), /Ollama no contesta\p{Any}*ollama serve/u);

  const sinModelo = lanzarDev({ MODELO_NOMBRE: 'otro:1b' });
  assert.equal(await sinModelo.fin, 1);
  assert.match(sinModelo.salida(), /ollama pull otro:1b/);
});

test('con la ficha mal rellena no arranca y dice qué campo es', async () => {
  const ficha = JSON.parse(await readFile(join(RAIZ, 'ficha.json'), 'utf8'));
  ficha.servicios[0].precio = 'barato';
  const ruta = join(carpeta, 'ficha.json');
  await writeFile(ruta, JSON.stringify(ficha));
  const dev = lanzarDev({ FICHA: ruta });
  assert.equal(await dev.fin, 1);
  assert.match(dev.salida(), /servicios\[0\]\.precio/);
});

test('dos a la vez no se estorban, y al cerrarse o morir no dejan nada en marcha', async () => {
  const devs = await Promise.all(
    ['uno', 'dos'].map(async (nombre) => {
      const temporal = await mkdtemp(join(carpeta, `${nombre}-`));
      return { ...lanzarDev({ TEMP: temporal, TMP: temporal, TMPDIR: temporal }), temporal };
    }),
  );
  const urls = await Promise.all(devs.map((dev) => esperarDireccion(dev)));
  assert.notEqual(urls[0], urls[1]);
  const respuestas = await Promise.all(urls.map((url) => preguntar(url)));
  for (const respuesta of respuestas) assert.match(respuesta, /asistente automático/);

  const hijos = await Promise.all(devs.map((dev) => descendientes(dev.proceso.pid as number)));
  for (const pids of hijos) assert.ok(pids.length > 0, 'n8n está en marcha');

  // El primero se cierra como con Ctrl+C. En Windows no se puede enviar esa señal a otro
  // proceso: allí, como el segundo, muere de golpe, que es el caso más difícil.
  devs[0]?.proceso.kill('SIGINT');
  devs[1]?.proceso.kill('SIGKILL');
  await Promise.all(devs.map((dev) => dev.fin));
  for (const pid of hijos.flat()) await esperarFin(pid);
  if (process.platform !== 'win32') {
    const restos = await readdir(devs[0]?.temporal as string);
    assert.deepEqual(
      restos.filter((nombre) => nombre.startsWith('citas-n8n-')),
      [],
    );
  }
});

async function esperarDireccion(dev: ReturnType<typeof lanzarDev>): Promise<string> {
  for (;;) {
    const url = dev.salida().match(/Ábrelo en:\s+(http:\S+)/)?.[1];
    if (url) return url;
    if (dev.proceso.exitCode !== null) assert.fail(`dev se cerró:\n${dev.salida()}`);
    await esperar(200);
  }
}

async function preguntar(url: string): Promise<string> {
  const respuesta = await fetch(`${url}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sesion: 'a', mensaje: '¿Quiénes sois?' }),
  });
  return respuesta.text();
}

async function descendientes(raiz: number): Promise<number[]> {
  const orden =
    process.platform === 'win32'
      ? spawn('powershell', [
          '-NoProfile',
          '-Command',
          'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }',
        ])
      : spawn('ps', ['-A', '-o', 'pid=,ppid=']);
  let salida = '';
  orden.stdout.on('data', (trozo) => (salida += trozo));
  await new Promise((listo) => orden.once('close', listo));
  const parejas = salida
    .trim()
    .split('\n')
    .map((linea) => linea.trim().split(/\s+/).map(Number));
  const encontrados: number[] = [];
  const pendientes = [raiz];
  for (let padre = pendientes.pop(); padre !== undefined; padre = pendientes.pop()) {
    for (const [pid, suPadre] of parejas) {
      if (suPadre === padre && pid) {
        encontrados.push(pid);
        pendientes.push(pid);
      }
    }
  }
  return encontrados;
}

async function esperarFin(pid: number): Promise<void> {
  for (let intento = 0; intento < 100; intento++) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await esperar(200);
  }
  assert.fail(`El proceso ${pid} sigue en marcha`);
}
