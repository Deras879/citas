import { arrancarBot } from './arranque.ts';
import { ErrorDeUso, leerFicha } from './ficha.ts';
import { calentarModelo, comprobarModelo, modeloConfigurado } from './modelo.ts';
import { ejecutar, seEstaCerrando } from './procesos.ts';
import { FICHA } from './rutas.ts';

async function dev(): Promise<undefined> {
  const ficha = leerFicha(FICHA);
  const modelo = modeloConfigurado();
  const puerto = leerPuerto();
  await comprobarModelo(modelo);
  calentarModelo(modelo);
  const bot = await arrancarBot({ ficha, modelo, puerto, avisar: console.log });
  console.log(`\nEl chat de ${ficha.nombre} está en marcha. Ábrelo en:\n\n  ${bot.url}\n`);
  console.log('Para cerrarlo todo, pulsa Ctrl+C.');
  bot.n8n.proceso.once('exit', () => {
    if (seEstaCerrando()) return;
    console.error('n8n se ha cerrado y el chat no puede contestar. Repite npm run dev.');
  });
}

function leerPuerto(): number {
  const puerto = Number(process.env.PUERTO || 3000);
  if (!Number.isInteger(puerto) || puerto < 0 || puerto > 65535) {
    throw new ErrorDeUso(`PUERTO debe ser un número de 0 a 65535, no "${process.env.PUERTO}".`);
  }
  return puerto;
}

await ejecutar(dev, (error) => error instanceof ErrorDeUso);
