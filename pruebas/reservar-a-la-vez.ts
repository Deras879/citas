// Lo lanzan varias veces a la vez las pruebas: cada proceso intenta quedarse la misma hora.
import { setTimeout as esperar } from 'node:timers/promises';
import { abrirAgenda } from '../src/agenda.ts';
import { leerFicha } from '../src/ficha.ts';
import { Rechazo } from '../src/rechazo.ts';
import { FICHA } from '../src/rutas.ts';

const [archivo = '', fecha = '', salida = '0'] = process.argv.slice(2);
const agenda = abrirAgenda({ ficha: leerFicha(FICHA), archivo });
await esperar(Number(salida) - Date.now());
try {
  agenda.reservar({
    servicio: 'pinchazo',
    fecha,
    hora: '10:00',
    nombre: `Proceso ${process.pid}`,
    telefono: '600000002',
  });
  console.log('reservada');
} catch (error) {
  console.log(error instanceof Rechazo ? error.motivo : error);
}
agenda.cerrar();
