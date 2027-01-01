import { arrancarBot } from './arranque.ts';
import { ErrorDeUso, leerFicha } from './ficha.ts';
import { calentarModelo, comprobarModelo, modeloConfigurado } from './modelo.ts';
import { ejecutar, seEstaCerrando } from './procesos.ts';
import { AGENDA, FICHA } from './rutas.ts';

async function dev(): Promise<undefined> {
  const ficha = leerFicha(FICHA);
  const modelo = modeloConfigurado();
  const puerto = leerPuerto();
  const claves = {
    flujo: leerClave('AGENDA_CLAVE_FLUJO'),
    dueno: leerClave('AGENDA_CLAVE_DUENO'),
  };
  if (claves.flujo && claves.flujo === claves.dueno) {
    throw new ErrorDeUso('Las dos claves de la agenda deben ser distintas.');
  }
  const claveDueno = leerClaveDueno();
  await comprobarModelo(modelo);
  calentarModelo(modelo);
  const bot = await arrancarBot({
    ficha,
    modelo,
    archivoAgenda: AGENDA,
    claves,
    claveDueno,
    puerto,
    avisar: console.log,
  });
  console.log(`\nEl chat de ${ficha.nombre} está en marcha. Ábrelo en:\n\n  ${bot.url}\n`);
  const cual = claveDueno ? 'la que has puesto en CLAVE_DUENO' : bot.claveDueno;
  console.log(`La página del dueño está en:\n\n  ${bot.url}/dueno\n\n  Clave: ${cual}\n`);
  if (!claveDueno) {
    console.log('Esa clave cambia en cada arranque. Para fijarla, pon la tuya en CLAVE_DUENO.');
  }
  console.log(`Las citas se guardan en ${AGENDA}`);
  console.log(`La API de la agenda está en ${bot.agenda.url} y pide su clave.\n`);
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

/** La de la página del dueño. La escribe una persona, así que vale cualquier letra. */
function leerClaveDueno(): string | undefined {
  const clave = process.env.CLAVE_DUENO?.trim();
  if (!clave) return undefined;
  if (clave.length < 8 || clave.length > 200) {
    throw new ErrorDeUso('CLAVE_DUENO debe tener entre 8 y 200 caracteres.');
  }
  return clave;
}

/** Opcional, para probar la agenda a mano. Si falta se usa una distinta en cada arranque. */
function leerClave(variable: string): string | undefined {
  const clave = process.env[variable];
  if (!clave) return undefined;
  if (!/^[\w-]{16,}$/.test(clave)) {
    throw new ErrorDeUso(
      `${variable} debe tener al menos 16 letras sin acentos, números o guiones.`,
    );
  }
  return clave;
}

await ejecutar(dev, (error) => error instanceof ErrorDeUso);
