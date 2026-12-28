import { ErrorDeUso } from './ficha.ts';
import { asegurarN8n } from './n8n.ts';
import { ejecutar } from './procesos.ts';
import { CARPETA_N8N } from './rutas.ts';

async function instalar(): Promise<number> {
  await asegurarN8n();
  console.log(`n8n está instalado en ${CARPETA_N8N}.`);
  return 0;
}

await ejecutar(instalar, (error) => error instanceof ErrorDeUso);
