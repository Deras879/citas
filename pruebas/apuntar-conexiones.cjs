// Se carga dentro de n8n en las pruebas: apunta en conexiones.txt cada equipo con el que
// intenta conectar o cuyo nombre intenta resolver, para comprobar que no sale de este.
const { appendFileSync } = require('node:fs');
const { join } = require('node:path');
const dns = require('node:dns');
const net = require('node:net');

const archivo = join(process.cwd(), 'conexiones.txt');
const apuntar = (equipo) => appendFileSync(archivo, `${equipo}\n`);
apuntar('vigilando');

const { connect } = net.Socket.prototype;
net.Socket.prototype.connect = function (...argumentos) {
  const opciones = Array.isArray(argumentos[0]) ? argumentos[0][0] : argumentos[0];
  if (typeof opciones === 'object' && !opciones.path) apuntar(opciones.host ?? 'localhost');
  else if (typeof opciones === 'number') apuntar(argumentos[1] ?? 'localhost');
  return connect.apply(this, argumentos);
};

for (const origen of [dns, dns.promises]) {
  const { lookup } = origen;
  origen.lookup = function (equipo, ...resto) {
    apuntar(equipo);
    return lookup.call(this, equipo, ...resto);
  };
}
