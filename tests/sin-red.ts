/** Ninguna prueba sale de esta computadora ni usa la key que haya en el entorno. */
const esLocal = (direccion: string) =>
  ["127.0.0.1", "localhost"].includes(new URL(direccion).hostname);

delete process.env.LLM_API_KEY;
delete process.env.LLM_MODELO;

const fetchReal = globalThis.fetch;
globalThis.fetch = async (destino, opciones) => {
  const direccion = destino instanceof Request ? destino.url : String(destino);
  if (!esLocal(direccion)) throw new Error(`Una prueba intentó salir a ${new URL(direccion).host}`);
  return fetchReal(destino, opciones);
};
