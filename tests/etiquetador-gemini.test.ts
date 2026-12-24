import { once } from "node:events";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import sharp from "sharp";
import { afterEach, expect, test, vi } from "vitest";
import {
  crearEtiquetadorDeGemini, type OpcionesDeGemini,
} from "@/closet/etiquetador-gemini";
import { corregir, esperarSugerencias, levantarApi, listar, reprocesar, subir } from "./ayudas";

const KEY = "key-secreta-de-prueba";
const SIN_ETIQUETAS = {
  tipo: null, clase: null, color: null, estampado: null, estilo: null, temporadas: null,
};

interface Peticion {
  metodo: string;
  ruta: string;
  cabeceras: IncomingHttpHeaders;
  cuerpo: any;
}
/** Sin `estado`, no responde nunca. */
interface Respuesta {
  estado?: number;
  cuerpo?: unknown;
  cabeceras?: Record<string, string>;
}

const cierres: Array<() => unknown> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const cerrar of cierres.splice(0)) await cerrar();
});

/** Un servidor local que hace de Gemini y anota lo que recibe. */
async function geminiDeMentira(respuesta: Respuesta) {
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

const conEtiquetas = (etiquetas: unknown, extra: object = {}): Respuesta => ({
  estado: 200,
  cuerpo: {
    candidates: [
      { content: { parts: [{ text: JSON.stringify(etiquetas) }] }, finishReason: "STOP", ...extra },
    ],
  },
});

/** Acostada y con una marca de giro, como la guarda un celular en vertical. */
const fotoGrande = async () =>
  new Uint8Array(
    await sharp({ create: { width: 1600, height: 1200, channels: 3, background: "#a33" } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer(),
  );

/** Sube una prenda con ese Etiquetador. Devuelve también todo lo que quedó en los registros. */
async function etiquetar(opciones: OpcionesDeGemini) {
  const registros = (["log", "info", "warn", "error"] as const).map((nivel) =>
    vi.spyOn(console, nivel).mockImplementation(() => {}),
  );
  const { api } = await levantarApi({ etiquetador: crearEtiquetadorDeGemini(opciones) });
  const { id } = await (await subir(api, await fotoGrande())).json();
  const prenda = await esperarSugerencias(api, id);
  const registro = () =>
    registros
      .flatMap((r) => r.mock.calls.flat())
      .map((dato) => (dato instanceof Error ? `${dato.stack} ${String(dato.cause)}` : String(dato)))
      .join("\n");
  return { api, id, prenda, registro };
}

test("con key, una prenda nueva recibe las etiquetas que sugiere Gemini", async () => {
  const { recibidas, direccion } = await geminiDeMentira(
    conEtiquetas({ tipo: "abrigo", clase: "blazer", color: "marrón", estampado: "cuadros", estilo: "desconocido", temporadas: ["otoño", "invierno"] }),
  );

  const { api, prenda, registro } = await etiquetar({ key: ` ${KEY}\n`, direccion });

  expect(prenda.etiquetas).toEqual({
    tipo: { valor: "abrigo", origen: "ia" },
    clase: { valor: "blazer", origen: "ia" },
    color: { valor: "marrón", origen: "ia" },
    estampado: { valor: "cuadros", origen: "ia" },
    estilo: null,
    temporadas: { valor: ["otoño", "invierno"], origen: "ia" },
  });
  expect(recibidas).toHaveLength(1);
  const [{ metodo, ruta, cabeceras, cuerpo }] = recibidas as [Peticion];
  expect([metodo, ruta]).toEqual(["POST", "/v1beta/models/gemini-3.5-flash-lite:generateContent"]);
  expect(cabeceras["x-goog-api-key"]).toBe(KEY);

  // La foto va derecha, reducida y sin los datos que añade el celular.
  const { mimeType, data } = cuerpo.contents[0].parts[0].inlineData;
  const { format, width, height, exif } = await sharp(Buffer.from(data, "base64")).metadata();
  expect({ mimeType, format, width, height, exif }).toEqual({
    mimeType: "image/jpeg", format: "jpeg", width: 768, height: 1024, exif: undefined,
  });

  // Se le piden la clase y el estampado, con las palabras del dueño y la regla de los chalecos.
  const { schema } = cuerpo.generationConfig.responseFormat.text;
  expect(schema.required).toEqual(expect.arrayContaining(["clase", "estampado"]));
  expect(schema.properties.clase.enum).toEqual(expect.arrayContaining(["polera", "blazer", "jockey"]));
  expect(schema.properties.estampado.enum).toEqual(expect.arrayContaining(["liso", "gráfico o logo"]));
  const instrucciones: string = cuerpo.contents[0].parts[1].text;
  expect(instrucciones).toMatch(/todo chaleco, tejido o acolchado, es "superior"/i);

  // La key no sale del servidor.
  expect(JSON.stringify([prenda, await listar(api)])).not.toContain(KEY);
  expect(registro()).toBe("");
});

test("el modelo se elige por configuración", async () => {
  const { recibidas, direccion } = await geminiDeMentira(conEtiquetas({ tipo: "abrigo" }));
  await etiquetar({ key: KEY, modelo: "gemini-3.8-flash", direccion });
  expect(recibidas[0]!.ruta).toBe("/v1beta/models/gemini-3.8-flash:generateContent");
});

test.each(["gemini-3.1-pro-preview", "gemini-flash-latest", "../../otro"])(
  "con un modelo fuera de la lista gratuita (%s) no llama a Gemini y lo explica",
  async (modelo) => {
    const { recibidas, direccion } = await geminiDeMentira(conEtiquetas({ tipo: "abrigo" }));

    const { prenda, registro } = await etiquetar({ key: KEY, modelo, direccion });

    expect(prenda.etiquetas).toEqual(SIN_ETIQUETAS);
    expect(recibidas).toEqual([]);
    expect(registro()).toContain("LLM_MODELO");
    expect(registro()).toContain("gemini-3.5-flash-lite");
  },
);

test.each([undefined, "", "  "])("sin key (%j) no llama a Gemini y lo explica", async (key) => {
  const { recibidas, direccion } = await geminiDeMentira(conEtiquetas({ tipo: "abrigo" }));
  const { prenda, registro } = await etiquetar({ key, direccion });
  expect(prenda.etiquetas).toEqual(SIN_ETIQUETAS);
  expect(recibidas).toEqual([]);
  expect(registro()).toMatch(/Sin sugerencias de la IA.*LLM_API_KEY/);
});

test("si Gemini no reconoce nada en la foto, el registro lo dice", async () => {
  const { direccion } = await geminiDeMentira(
    conEtiquetas({ tipo: "desconocido", color: "desconocido", estilo: "desconocido", temporadas: [] }),
  );
  const { id, prenda, registro } = await etiquetar({ key: KEY, direccion });
  expect(prenda.etiquetas).toEqual(SIN_ETIQUETAS);
  expect(registro()).toContain("Sin sugerencias de la IA");
  expect(registro()).toContain(id);
  expect(registro()).not.toContain(KEY);
});

const deError = (estado: number, status: string, reason?: string): Respuesta => ({
  estado,
  // Aunque Google repitiera la key en su mensaje, no debe llegar al registro.
  cuerpo: { error: { code: estado, status, message: `Falla ${KEY}`, details: [{ reason }] } },
});

test.each<[string, Respuesta, string]>([
  ["key inválida", deError(400, "INVALID_ARGUMENT", "API_KEY_INVALID"), "LLM_API_KEY"],
  ["key sin permiso", deError(403, "PERMISSION_DENIED"), "LLM_API_KEY"],
  ["key de pago sin saldo", deError(402, "RESOURCE_EXHAUSTED"), "facturación"],
  ["límite de uso", deError(429, "RESOURCE_EXHAUSTED"), "límite de uso"],
  ["país sin plan gratuito", deError(400, "FAILED_PRECONDITION"), "400 FAILED_PRECONDITION"],
  ["fallo de Google", { estado: 503, cuerpo: `<html>${KEY}` }, "503"],
  ["redirección", { estado: 307, cabeceras: { Location: "/otra" } }, "No se pudo conectar"],
  ["respuesta que no es JSON", { estado: 200, cuerpo: "hola" }, "no se entiende"],
  ["foto bloqueada", { estado: 200, cuerpo: { promptFeedback: { blockReason: "SAFETY" } } }, "sin etiquetas"],
  ["respuesta cortada", conEtiquetas({ tipo: "abrigo" }, { finishReason: "MAX_TOKENS" }), "sin etiquetas"],
  ["etiquetas que no son JSON", conEtiquetas(null, { content: { parts: [{ text: "{" }] } }), "no se entiende"],
  ["etiquetas que no son un objeto", conEtiquetas(null), "no se entiende"],
  ["silencio", {}, "tardó demasiado"],
])("%s: la prenda termina lista, con las etiquetas a mano, y el registro dice qué pasó", async (_, respuesta, explicacion) => {
  const { recibidas, direccion } = await geminiDeMentira(respuesta);

  const { api, id, prenda, registro } = await etiquetar({ key: KEY, direccion, limiteMs: 200 });

  expect(prenda).toMatchObject({ error: null, etiquetas: SIN_ETIQUETAS });
  // Los intentos fallidos también gastan el cupo gratuito: no se insiste.
  expect(recibidas).toHaveLength(1);
  expect(registro()).toContain(explicacion);
  expect(registro()).not.toContain(KEY);
  expect((await corregir(api, id, { tipo: "calzado" })).status).toBe(200);
});

test("sin conexión con Gemini, la prenda termina lista", async () => {
  // Es la dirección real: `sin-red.ts` corta la petición antes de que salga.
  const { prenda, registro } = await etiquetar({ key: KEY });
  expect(prenda.etiquetas).toEqual(SIN_ETIQUETAS);
  expect(registro()).toContain("No se pudo conectar");
});

test("una key mal copiada no aparece en el registro", async () => {
  const { recibidas, direccion } = await geminiDeMentira(conEtiquetas({ tipo: "abrigo" }));
  const { registro } = await etiquetar({ key: "key-ñandú\nsegunda-línea…", direccion });
  expect(recibidas).toEqual([]);
  expect(registro()).toContain("LLM_API_KEY");
  expect(registro()).not.toMatch(/ñandú|segunda/);
});

test("reprocesar con Gemini respeta lo que fijó el dueño", async () => {
  const { direccion } = await geminiDeMentira(conEtiquetas({ tipo: "abrigo", color: "negro" }));
  const { api, id } = await etiquetar({ key: KEY, direccion });
  await corregir(api, id, { color: "gris" });

  await reprocesar(api, id);

  expect((await esperarSugerencias(api, id)).etiquetas).toMatchObject({
    tipo: { valor: "abrigo", origen: "ia" },
    color: { valor: "gris", origen: "dueno" },
  });
});
