import { type Browser, chromium } from 'playwright-core';

/** Edge o Chrome, el que haya instalado. No se descarga ninguno: la CI trae los dos. */
export async function abrirNavegador(): Promise<Browser> {
  const fallos: string[] = [];
  for (const channel of ['msedge', 'chrome']) {
    try {
      return await chromium.launch({ channel });
    } catch (error) {
      fallos.push(`${channel}: ${(error as Error).message.split('\n')[0]}`);
    }
  }
  throw new Error(`Las pruebas de navegador necesitan Edge o Chrome.\n${fallos.join('\n')}`);
}
