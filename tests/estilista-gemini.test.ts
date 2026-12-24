import sharp from "sharp";
import { expect, test } from "vitest";
import { crearEstilistaDeGemini } from "@/closet/estilista-gemini";
import type { OpcionesDeGemini } from "@/closet/gemini";
import {
  esperarOufit, fotoJpg, levantarApi, prendaCon, recrear, reintentar, subirInspo, verOufits, type OufitJson,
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
const elecciones = (...lista: unknown[]) => conRespuesta({ elecciones: lista });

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

test("recrear hace dos peticiones: una describe la inspo y otra la compara con las candidatas", async () => {
  const { recibidas, direccion } = await geminiDeMentira(
    VISTAS,
    elecciones(
      { pieza: 1, motivo: "Igual.", prenda: "P1" },
      { pieza: 2, motivo: "Se usa igual.", prenda: "P3" },
    ),
  );
  const { api, registro, jean, polera } = await conPrendas({ key: KEY, direccion });
  const inspo = new Uint8Array(
    await sharp({ create: { width: 1600, height: 1200, channels: 3, background: "#33a" } })
      .withMetadata({ orientation: 6 }).jpeg().toBuffer(),
  );
  const { id } = (await (await subirInspo(api, inspo)).json()) as OufitJson;

  const oufit = await esperarOufit(api, id);

  expect(oufit.piezas).toMatchObject([
    { prenda: { id: polera }, diferencia: null },
    { prenda: { id: jean }, diferencia: "jean en vez de pantalón, azul en vez de negro" },
    { prenda: null, hueco: { texto: "Te falta un jockey negro" } },
  ]);
  expect(recibidas).toHaveLength(2);
  for (const { ruta, cabeceras } of recibidas) {
    expect(ruta).toBe("/v1beta/models/gemini-3.5-flash-lite:generateContent");
    expect(cabeceras["x-goog-api-key"]).toBe(KEY);
  }
  const [describir, comparar] = recibidas.map(({ cuerpo }) => cuerpo);

  // La inspo va derecha, reducida y sin los datos que añade el celular.
  const partes = describir.contents[0].parts;
  expect(partes).toHaveLength(2);
  const { format, width, height, exif } = await sharp(Buffer.from(partes[0].inlineData.data, "base64")).metadata();
  expect({ format, width, height, exif }).toEqual({ format: "jpeg", width: 768, height: 1024, exif: undefined });
  expect(partes[1].text).toContain("solo la que más destaca");

  // Las fotos: la inspo y las tres candidatas. El short no se ofrece para un pantalón.
  const enviadas = comparar.contents[0].parts;
  expect(enviadas.filter((parte: any) => parte.inlineData)).toHaveLength(4);
  const texto: string = enviadas.at(-1).text;
  expect(texto).toContain("Pieza 1: polera, blanco, liso. Puedes usar: P1.");
  expect(texto).toContain("Pieza 2: pantalón, negro, liso. Puedes usar: P2, P3.");
  expect(texto).not.toContain("jockey");
  const { schema } = comparar.generationConfig.responseFormat.text;
  expect(schema.properties.elecciones.items.properties.prenda.enum).toEqual(["P1", "P2", "P3", "ninguna"]);

  expect(JSON.stringify(oufit)).not.toContain(KEY);
  expect(registro()).toBe("");
});

test("si ninguna prenda sirve de candidata, solo se hace una petición", async () => {
  const { recibidas, direccion } = await geminiDeMentira(
    conRespuesta({ piezas: [{ tipo: "calzado", clase: "botas", color: "negro", estampado: "liso" }] }),
  );
  const { api } = await conPrendas({ key: KEY, direccion });
  expect((await recrear(api)).piezas).toMatchObject([{ hueco: { texto: "Te faltan unas botas negras" } }]);
  expect(recibidas).toHaveLength(1);
});

test("lo que Gemini responde mal queda como hueco", async () => {
  const { direccion } = await geminiDeMentira(
    VISTAS, elecciones(null, "P1", { pieza: 1, prenda: "P2" }, { pieza: 2, prenda: "ninguna" }),
  );
  const { api } = await conPrendas({ key: KEY, direccion });
  expect((await recrear(api)).piezas.map(({ hueco }) => hueco?.motivo)).toEqual(
    ["sin_parecidas", "sin_parecidas", "sin_parecidas"],
  );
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

test.each<[string, Respuesta, RegExp]>([
  ["key inválida", deError(403, "PERMISSION_DENIED"), /^Gemini no aceptó la key/],
  ["límite de uso", deError(429, "RESOURCE_EXHAUSTED"), /^Se alcanzó el límite de uso/],
  ["Google saturado", deError(503, "UNAVAILABLE"), /^Gemini no está disponible/],
  ["silencio", {}, /tardó demasiado/],
  ["respuesta sin elecciones", conRespuesta({}), /no se entiende/],
])("%s al comparar: elige por etiquetas y dice por qué; reintentar no vuelve a describir", async (_, falla, motivo) => {
  const { recibidas, direccion } = await geminiDeMentira(
    VISTAS, falla, elecciones({ pieza: 2, motivo: "Igual.", prenda: "P2" }),
  );
  const { api, registro, polera, pantalon } = await conPrendas({ key: KEY, direccion, limiteMs: 200 });

  const oufit = await recrear(api);

  expect(oufit).toMatchObject({
    estado: "listo", error: null,
    piezas: [{ prenda: { id: polera } }, { prenda: { id: pantalon } }, { prenda: null }],
  });
  expect(oufit.sinComparar).toMatch(motivo);
  expect(recibidas).toHaveLength(2);
  expect(registro()).toContain(oufit.id);
  expect(registro() + JSON.stringify(oufit)).not.toContain(KEY);

  expect((await reintentar(api, oufit.id)).status).toBe(202);
  expect(await esperarOufit(api, oufit.id)).toMatchObject({
    sinComparar: null, piezas: [{ prenda: null }, { prenda: { id: pantalon } }, { prenda: null }],
  });
  expect(recibidas).toHaveLength(3);
  expect(recibidas[2]!.cuerpo).toEqual(recibidas[1]!.cuerpo);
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
