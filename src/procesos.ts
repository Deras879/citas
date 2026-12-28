import { type ChildProcess, execFile } from 'node:child_process';

const limpiezas = new Set<() => Promise<void>>();
let cerrando = false;

export const seEstaCerrando = () => cerrando;

/** Apunta algo que hay que cerrar pase lo que pase. Devuelve la función que lo cierra ya. */
export function alCerrar(limpiar: () => Promise<void>): () => Promise<void> {
  let enCurso: Promise<void> | undefined;
  const cerrar = () => {
    enCurso ??= limpiar().finally(() => limpiezas.delete(cerrar));
    return enCurso;
  };
  limpiezas.add(cerrar);
  return cerrar;
}

/** Cierra en orden inverso: lo último que se abrió es lo primero que se va. */
export async function cerrarTodo(): Promise<void> {
  cerrando = true;
  for (const cerrar of [...limpiezas].reverse()) {
    await cerrar().catch((error) => console.error('No se pudo cerrar algo:', error));
  }
}

/** Ejecuta `principal` y garantiza que no quede nada en marcha al acabar, fallar o interrumpir. */
export async function ejecutar(
  principal: () => Promise<number | undefined>,
  esErrorDeUso: (error: unknown) => boolean,
): Promise<void> {
  let saliendo = false;
  const salir = async (codigo: number) => {
    if (saliendo) return;
    saliendo = true;
    await cerrarTodo();
    process.exit(codigo);
  };
  for (const senal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const) {
    if (senal === 'SIGBREAK' && process.platform !== 'win32') continue;
    process.on(senal, () => {
      if (!saliendo) console.log('\nCerrando…');
      void salir(senal === 'SIGINT' ? 130 : 143);
    });
  }
  try {
    const codigo = await principal();
    if (codigo !== undefined) await salir(codigo);
  } catch (error) {
    if (!saliendo) console.error(esErrorDeUso(error) ? `\n${(error as Error).message}` : error);
    await salir(1);
  }
}

/** Mata un proceso y todos sus hijos, y espera a que termine. */
export async function matarArbol(proceso: ChildProcess): Promise<void> {
  if (proceso.pid === undefined || proceso.exitCode !== null || proceso.signalCode !== null) return;
  const { pid } = proceso;
  const fin = new Promise<void>((listo) => proceso.once('exit', () => listo()));
  if (process.platform === 'win32') {
    await new Promise<void>((listo) => {
      execFile('taskkill', ['/pid', String(pid), '/T', '/F'], () => listo());
    });
  } else {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      proceso.kill('SIGKILL');
    }
  }
  await fin;
}
