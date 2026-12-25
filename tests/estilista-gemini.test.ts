import sharp from "sharp";
import { expect, test } from "vitest";
import { crearEstilistaDeGemini } from "@/closet/estilista-gemini";
import type { OpcionesDeGemini } from "@/closet/gemini";
import {
  esperarOufit, fotoJpg, levantarApi, prendaCon, recrear, subirInspo, verOufits, type OufitJson,
} from "./ayudas";
import { conRespuesta, geminiDeMentira, registrar, type Respuesta } from "./gemini-de-mentira";

const KEY = "key-secreta-de-prueba";

const VISTAS = conRespuesta({
  piezas: [
    { tipo: "accesorio", clase: "jockey", color: "negro", estampado: "desconocido" },
    { tipo: "inferior", clase: "pantalón", color: "negro", estampado: "liso" },
    { tipo: "superior", clase: "polera", color: "blanco", estampado: "liso" },
  ],
});

/** La API con ese Gemini y tres prendas; ninguna sirve de jockey. */
async function conPrendas(opciones: OpcionesDeGemini) {
  const registro = registrar();
  const { api } = await levantarApi({ estilista: crearEstilistaDeGemini(opciones) });
  const jean = await prendaCon(api, { tipo: "inferior", clase: "jean", color: "azul" });
  const pantalon = await prendaCon(api, { tipo: "inferior", clase: "pantalón", color: "negro" });
  const short = await prendaCon(api, { tipo: "inferior", clase: "short", color: "negro" });
  const polera = await prendaCon(api, { tipo: "superior", clase: "polera", color: "blanco" });
  return { api, registro, jean, pantalon, short, polera };
}

test("recrear hace una sola petición, con la inspo y sin fotos de las prendas", async () => {
  const { recibidas, direccion } = await geminiDeMentira(VISTAS);
  const { api, registro, pantalon, polera } = await conPrendas({ key: KEY, direccion });
  const inspo = new Uint8Array(
    await sharp({ create: { width: 1600, height: 1200, channels: 3, background: "#33a" } })
      .withMetadata({ orientation: 6 }).jpeg().toBuffer(),
  );
  const { id } = (await (await subirInspo(api, inspo)).json()) as OufitJson;

  const oufit = await esperarOufit(api, id);

  expect(oufit.piezas).toMatchObject([
    { prenda: { id: polera }, diferencia: null },
    { prenda: { id: pantalon }, diferencia: null },
    { prenda: null, hueco: { texto: "Te falta un jockey negro" } },
  ]);
  expect(recibidas).toHaveLength(1);
  const [{ ruta, cabeceras, cuerpo }] = recibidas as [(typeof recibidas)[number]];
  expect(ruta).toBe("/v1beta/models/gemini-3.5-flash-lite:generateContent");
  expect(cabeceras["x-goog-api-key"]).toBe(KEY);

  // La inspo va derecha, reducida y sin los datos que añade el celular.
  const partes = cuerpo.contents[0].parts;
  expect(partes).toHaveLength(2);
  const { format, width, height, exif } = await sharp(Buffer.from(partes[0].inlineData.data, "base64")).metadata();
  expect({ format, width, height, exif }).toEqual({ format: "jpeg", width: 768, height: 1024, exif: undefined });
  expect(partes[1].text).toContain("solo la que más destaca");

  const { schema } = cuerpo.generationConfig.responseFormat.text;
  expect(schema.properties.piezas.items.required).toEqual(["tipo", "clase", "color", "estampado"]);

  expect(JSON.stringify(oufit)).not.toContain(KEY);
  expect(registro()).toBe("");
});

test("lo que Gemini responde mal se descarta, y lo demás se usa", async () => {
  const { direccion } = await geminiDeMentira(
    conRespuesta({ piezas: [null, "polera", { tipo: "peluca" }, { tipo: "superior", clase: "polera" }] }),
  );
  const { api, polera } = await conPrendas({ key: KEY, direccion });
  expect((await recrear(api)).piezas).toMatchObject([{ prenda: { id: polera } }]);
});

const deError = (estado: number, status: string, reason?: string): Respuesta => ({
  estado,
  cuerpo: { error: { code: estado, status, message: `Falla ${KEY}`, details: [{ reason }] } },
});

test.each<[string, [Respuesta, ...Respuesta[]], RegExp]>([
  ["key inválida", [deError(400, "INVALID_ARGUMENT", "API_KEY_INVALID")], /^No pudimos leer tu inspo\. Gemini no aceptó la key \(400\)\. Revisa LLM_API_KEY en el archivo \.env de la computadora y reinicia oufit\.$/],
  ["límite de uso", [deError(429, "RESOURCE_EXHAUSTED")], /^No pudimos leer tu inspo\. Se alcanzó el límite de uso de Gemini \(429\)\. Prueba en unos minutos o, si sigue igual, mañana\.$/],
  ["Google saturado", [deError(503, "UNAVAILABLE")], /^No pudimos leer tu inspo\. Gemini no está disponible.*503/],
  ["silencio", [{}], /^No pudimos leer tu inspo\. .*tardó demasiado/],
  ["foto bloqueada", [{ estado: 200, cuerpo: {} }], /^No pudimos leer tu inspo\. Gemini respondió sin/],
  ["respuesta sin piezas", [conRespuesta({ otra: 1 })], /^No pudimos leer tu inspo\. .*no se entiende/],
  ["inspo sin ropa", [conRespuesta({ piezas: [] })], /^No reconocimos ropa/],
])("%s: el oufit explica qué pasó, sin reintentar ni mostrar la key", async (_, respuestas, explicacion) => {
  const { recibidas, direccion } = await geminiDeMentira(...respuestas);
  const { api, registro } = await conPrendas({ key: KEY, direccion, limiteMs: 200 });

  const oufit = await recrear(api);

  expect(oufit).toMatchObject({ estado: "error", piezas: [] });
  expect(oufit.error).toMatch(explicacion);
  expect(recibidas).toHaveLength(respuestas.length);
  expect(registro()).toContain(oufit.id);
  expect(registro() + JSON.stringify(oufit)).not.toContain(KEY);
});

test.each<[string, OpcionesDeGemini, string, RegExp, RegExp]>([
  ["sin key", { key: "" }, "Falta una key de Gemini", /LLM_API_KEY/, /necesita una key de Gemini/],
  ["con una key mal copiada", { key: "key-ñandú" }, "La key de Gemini no sirve", /LLM_API_KEY/, /mal copiada/],
  ["con un modelo que no es gratuito", { key: KEY, modelo: "gemini-3.1-pro-preview" },
    "El modelo de Gemini no sirve", /LLM_MODELO.*gemini-3\.5-flash-lite/, /modelo/],
])("%s no se puede recrear, y la sección y el registro dicen la causa", async (_, opciones, titulo, texto, error) => {
  const { api, registro } = await conPrendas(opciones);
  const { impedimento } = await verOufits(api);
  expect(impedimento).toEqual({ titulo, texto: expect.stringMatching(texto) });
  const respuesta = await subirInspo(api, await fotoJpg());
  expect(respuesta.status).toBe(503);
  const { error: mensaje } = await respuesta.json();
  expect(mensaje).toMatch(error);
  expect(registro()).toMatch(/No se pueden recrear inspos: LLM_(API_KEY|MODELO)/);
  expect(registro() + mensaje + JSON.stringify(impedimento)).not.toMatch(/ñandú|key-secreta|3\.1-pro/);
});
