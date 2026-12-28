import { ErrorDeUso } from './ficha.ts';
import type { Modelo } from './n8n.ts';

const URL_OLLAMA = 'http://127.0.0.1:11434';

export function modeloConfigurado(): Modelo {
  return {
    url: (process.env.MODELO_URL || URL_OLLAMA).replace(/[/]+$/, ''),
    nombre: process.env.MODELO_NOMBRE || 'qwen3.5:9b',
    esperaMs: 60_000,
  };
}

/** Comprueba que Ollama contesta y tiene el modelo. Si no, explica qué hacer. */
export async function comprobarModelo({ url, nombre }: Modelo): Promise<void> {
  let modelos: { name: string }[];
  try {
    const respuesta = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(5000) });
    modelos = ((await respuesta.json()) as { models: { name: string }[] }).models;
    if (!Array.isArray(modelos)) throw new Error('respuesta inesperada');
  } catch {
    throw new ErrorDeUso(
      [
        `Ollama no contesta en ${url}. El bot lo necesita para entender los mensajes.`,
        '  1. Si no lo tienes, instálalo desde https://ollama.com/download',
        '  2. Ábrelo, o ejecuta: ollama serve',
        `  3. Descarga el modelo si aún no está: ollama pull ${nombre}`,
        '  4. Repite la orden.',
      ].join('\n'),
    );
  }
  const buscado = nombre.includes(':') ? nombre : `${nombre}:latest`;
  if (!modelos.some((modelo) => modelo.name === buscado)) {
    throw new ErrorDeUso(
      `Ollama está en marcha, pero le falta el modelo ${nombre}. Descárgalo y repite la orden:\n  ollama pull ${nombre}`,
    );
  }
}

/** Pide a Ollama que cargue el modelo ya, para que el primer cliente no espere esa carga. */
export function calentarModelo({ url, nombre }: Modelo): void {
  fetch(`${url}/api/generate`, {
    method: 'POST',
    body: JSON.stringify({ model: nombre }),
    signal: AbortSignal.timeout(120_000),
  })
    .then((respuesta) => respuesta.text())
    // Solo es una ayuda: si falla, el primer mensaje cargará el modelo o dará su propio error.
    .catch(() => {});
}
