import { once } from "node:events";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, vi } from "vitest";

export interface Peticion {
  metodo: string;
  ruta: string;
  cabeceras: IncomingHttpHeaders;
  cuerpo: any;
}
/** Sin `estado`, no responde nunca. */
export interface Respuesta {
  estado?: number;
  cuerpo?: unknown;
  cabeceras?: Record<string, string>;
}

const cierres: Array<() => unknown> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const cerrar of cierres.splice(0)) await cerrar();
});

/** Un servidor local que hace de Gemini y anota lo que recibe. Con varias respuestas, las da en orden y repite la última. */
export async function geminiDeMentira(...respuestas: [Respuesta, ...Respuesta[]]) {
  const recibidas: Peticion[] = [];
  const servidor = createServer(async (peticion, salida) => {
    const trozos: Buffer[] = [];
    for await (const trozo of peticion) trozos.push(trozo as Buffer);
    recibidas.push({
      metodo: peticion.method!,
      ruta: peticion.url!,
      cabeceras: peticion.headers,
      cuerpo: JSON.parse(Buffer.concat(trozos).toString() || "null"),
    });
    const respuesta = respuestas[recibidas.length - 1] ?? respuestas.at(-1)!;
    if (!respuesta.estado) return;
    salida.writeHead(respuesta.estado, respuesta.cabeceras);
    const { cuerpo } = respuesta;
    salida.end(typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo));
  }).listen(0, "127.0.0.1");
  await once(servidor, "listening");
  cierres.push(() => (servidor.closeAllConnections(), servidor.close()));
  const { port } = servidor.address() as AddressInfo;
  return { recibidas, direccion: `http://127.0.0.1:${port}` };
}

/** Lo que Gemini responde cuando todo va bien. */
export const conRespuesta = (respuesta: unknown, extra: object = {}): Respuesta => ({
  estado: 200,
  cuerpo: {
    candidates: [
      { content: { parts: [{ text: JSON.stringify(respuesta) }] }, finishReason: "STOP", ...extra },
    ],
  },
});

/** Calla los registros y devuelve cómo leer todo lo que quede en ellos. */
export function registrar(): () => string {
  const registros = (["log", "info", "warn", "error"] as const).map((nivel) =>
    vi.spyOn(console, nivel).mockImplementation(() => {}),
  );
  return () =>
    registros
      .flatMap((r) => r.mock.calls.flat())
      .map((dato) => (dato instanceof Error ? `${dato.stack} ${String(dato.cause)}` : String(dato)))
      .join("\n");
}
