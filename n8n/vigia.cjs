// Se carga dentro de cada proceso de n8n que lanza el proyecto (node --require).
// Si quien lo lanzó desaparece sin despedirse, se corta el canal y n8n se cierra solo.
process.once('disconnect', () => {
  // Fuera de Windows n8n encabeza su propio grupo de procesos: así caen también sus hijos.
  if (process.platform !== 'win32') process.kill(-process.pid, 'SIGKILL');
  process.exit(1);
});
// Que vigilar no impida terminar a los comandos que acaban solos.
process.channel?.unref();
