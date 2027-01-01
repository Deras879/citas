import { homedir } from 'node:os';
import { join } from 'node:path';

// Vale igual desde src/ que desde dist/.
export const RAIZ = join(import.meta.dirname, '..');
export const FICHA = process.env.FICHA || join(RAIZ, 'ficha.json');
export const AGENDA = process.env.AGENDA || join(RAIZ, 'agenda.sqlite');
export const VERSION_N8N = '2.50.20';
export const CARPETA_N8N = join(homedir(), '.cache', `n8n-${VERSION_N8N}`);
