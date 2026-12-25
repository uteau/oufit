import { expect, test, vi } from "vitest";
import type { Api } from "@/api/api";
import { EtiquetadorAgotado } from "@/closet/etiquetador";
import { crearEtiquetadorDeGemini } from "@/closet/etiquetador-gemini";
import type { Sugerencias } from "@/closet/etiquetas";
import {
  completar, corregir, esperarEstado, esperarSugerencias, fotoJpg, levantarApi, listar, pedir,
  porCompletar, reprocesar, subir,
} from "./ayudas";
import { conRespuesta, geminiDeMentira, registrar, type Respuesta } from "./gemini-de-mentira";

/** Lo que sugería la v1: sin clase ni estampado. */
const DE_LA_V1: Sugerencias = {
  tipo: "superior", color: "negro", estilo: "casual", temporadas: ["verano"],
};
/** Contradice en todo a `DE_LA_V1`: lo que cambie de más se nota. */
const AHORA: Sugerencias = {
  tipo: "superior", clase: "camisa", color: "rojo", estampado: "rayas", estilo: "formal",
  temporadas: ["invierno"],
};
const deLaIa = (valor: unknown) => ({ valor, origen: "ia" });
const delDueno = (valor: unknown) => ({ valor, origen: "dueno" });

/** Un Etiquetador que cuenta las fotos que recibe y cuya respuesta cambia cuando la prueba quiere. */
function etiquetadorCambiante(respuesta: () => Promise<Sugerencias | null>) {
  return {
    enviadas: 0,
    respuesta,
    sugerir() {
      this.enviadas++;
      return this.respuesta();
    },
  };
}

async function subirEtiquetada(api: Api): Promise<string> {
  const { id } = await (await subir(api, await fotoJpg())).json();
  await esperarSugerencias(api, id);
  return id;
}

/** Un clóset con prendas que quedaron con las etiquetas de la v1. */
async function closetDeLaV1(cuantas = 1) {
  const etiquetador = etiquetadorCambiante(async () => DE_LA_V1);
  const { api, carpeta, apagar } = await levantarApi({ etiquetador });
  const ids: string[] = [];
  for (let i = 0; i < cuantas; i++) ids.push(await subirEtiquetada(api));
  etiquetador.enviadas = 0;
  etiquetador.respuesta = async () => AHORA;
  return { api, carpeta, apagar, etiquetador, ids, id: ids[0]! };
}

test("completar llena lo vacío y no cambia las sugerencias anteriores ni lo del dueño", async () => {
  const { api, id, etiquetador } = await closetDeLaV1();
  await corregir(api, id, { color: "gris" });

  expect(await porCompletar(api)).toEqual([id]);
  expect(etiquetador.enviadas).toBe(0);
  const respuesta = await completar(api, [id]);
  expect(respuesta.status).toBe(202);
  expect(await respuesta.json()).toEqual({ prendas: [id] });

  expect((await esperarSugerencias(api, id)).etiquetas).toEqual({
    tipo: deLaIa("superior"),
    clase: deLaIa("camisa"),
    color: delDueno("gris"),
    estampado: deLaIa("rayas"),
    estilo: deLaIa("casual"),
    temporadas: deLaIa(["verano"]),
  });
  expect(etiquetador.enviadas).toBe(1);
  expect(await porCompletar(api)).toEqual([]);
});

test("lo que el dueño vació a propósito sigue vacío, y si no falta nada más, ni se cuenta ni se envía", async () => {
  const { api, id, etiquetador } = await closetDeLaV1();
  await corregir(api, id, { temporadas: [] });
  await completar(api, [id]);
  const { etiquetas } = await esperarSugerencias(api, id);
  expect(etiquetas).toMatchObject({ clase: deLaIa("camisa"), estampado: deLaIa("rayas"), temporadas: null });

  expect(await porCompletar(api)).toEqual([]);
  expect(await (await completar(api, [id])).json()).toEqual({ prendas: [] });
  expect(etiquetador.enviadas).toBe(1);
});

test("la respuesta a cada cambio dice si la prenda se puede completar", async () => {
  const { api, id } = await closetDeLaV1();
  const alCorregir = async (cambios: unknown) => (await corregir(api, id, cambios)).json();

  expect(await alCorregir({ clase: "polera" })).toMatchObject({ sePuedeCompletar: true });
  expect(await alCorregir({ estampado: "liso" })).toMatchObject({ sePuedeCompletar: false });
  expect(await alCorregir({ temporadas: [] })).toMatchObject({ sePuedeCompletar: false });
  // Cambiar el tipo quita la clase, y la IA puede volver a sugerirla.
  expect(await alCorregir({ tipo: "abrigo" })).toMatchObject({ sePuedeCompletar: true });
  expect(await (await reprocesar(api, id)).json()).toMatchObject({ sePuedeCompletar: false });
});

test("una clase que no es del tipo que ya tenía la prenda se descarta", async () => {
  const { api, id, etiquetador } = await closetDeLaV1();
  etiquetador.respuesta = async () => ({ ...AHORA, tipo: "abrigo", clase: "chaqueta" });
  await completar(api, [id]);

  expect((await esperarSugerencias(api, id)).etiquetas).toMatchObject({
    tipo: deLaIa("superior"), clase: null, estampado: deLaIa("rayas"),
  });
  expect(await porCompletar(api)).toEqual([id]);
});

test("se envían solo las prendas anunciadas que aún se pueden completar", async () => {
  const { api, ids, etiquetador } = await closetDeLaV1(3);
  const [borrada, , anunciada] = ids as [string, string, string];
  expect(await porCompletar(api)).toEqual(ids.toReversed());
  // Después del anuncio, se borra una y aparece otra incompleta.
  await pedir(api, `/api/prendas/${borrada}`, { method: "DELETE" });
  etiquetador.respuesta = async () => DE_LA_V1;
  const nueva = await subirEtiquetada(api);
  etiquetador.enviadas = 0;
  etiquetador.respuesta = async () => AHORA;

  const respuesta = await completar(api, [anunciada, anunciada, borrada, "no-existe"]);

  expect(await respuesta.json()).toEqual({ prendas: [anunciada] });
  await esperarSugerencias(api, anunciada);
  expect(etiquetador.enviadas).toBe(1);
  expect(await porCompletar(api)).toEqual([nueva, ids[1]]);
});

test("mientras espera, la prenda sigue lista, dice que busca y no se vuelve a pedir", async () => {
  const { api, id, etiquetador } = await closetDeLaV1();
  const respuesta = Promise.withResolvers<Sugerencias>();
  etiquetador.respuesta = () => respuesta.promise;
  await completar(api, [id]);

  expect(await listar(api)).toMatchObject([{ id, estado: "lista", etiquetando: true }]);
  expect(await porCompletar(api)).toEqual([]);
  expect(await (await completar(api, [id])).json()).toEqual({ prendas: [] });
  await vi.waitFor(() => expect(etiquetador.enviadas).toBe(1));
  // Lo que el dueño toca durante la espera es suyo, también lo que deja vacío.
  await corregir(api, id, { estampado: "flores" });
  await corregir(api, id, { temporadas: [] });
  respuesta.resolve(AHORA);

  expect((await esperarSugerencias(api, id)).etiquetas).toMatchObject({
    clase: deLaIa("camisa"), estampado: delDueno("flores"), temporadas: null,
  });
  expect(etiquetador.enviadas).toBe(1);
});

test("si el dueño la completa antes de que llegue su turno, su foto no se envía", async () => {
  const { api, ids, etiquetador } = await closetDeLaV1(2);
  const [segunda, primera] = ids as [string, string];
  const respuesta = Promise.withResolvers<Sugerencias>();
  etiquetador.respuesta = () => respuesta.promise;
  await completar(api, ids);
  await vi.waitFor(() => expect(etiquetador.enviadas).toBe(1));
  await corregir(api, segunda, { clase: "polera", estampado: "liso" });
  respuesta.resolve(AHORA);

  await esperarSugerencias(api, primera);
  await esperarSugerencias(api, segunda);
  expect(etiquetador.enviadas).toBe(1);
});

test("si la IA falla con una prenda, queda como estaba, las demás siguen y se puede repetir", async () => {
  const { api, ids, etiquetador } = await closetDeLaV1(2);
  const [segunda, primera] = ids as [string, string];
  const antes = await esperarSugerencias(api, primera);
  etiquetador.respuesta = async () => {
    if (etiquetador.enviadas === 1) throw new Error("sin cupo");
    return AHORA;
  };
  await completar(api, ids);
  await esperarSugerencias(api, segunda);

  expect(await esperarSugerencias(api, primera)).toEqual(antes);
  expect(await porCompletar(api)).toEqual([primera]);
  await completar(api, [primera]);
  expect((await esperarSugerencias(api, primera)).etiquetas.clase).toEqual(deLaIa("camisa"));
});

const deError = (estado: number, status: string, reason?: string): Respuesta => ({
  estado, cuerpo: { error: { code: estado, status, message: "Falla", details: [{ reason }] } },
});

/** Reabre con Gemini un clóset de tres prendas por completar, y las pide todas. */
async function completarConGemini(...respuestas: [Respuesta, ...Respuesta[]]) {
  registrar();
  const { carpeta, apagar, ids } = await closetDeLaV1(3);
  await apagar();
  const { recibidas, direccion } = await geminiDeMentira(...respuestas);
  const { api } = await levantarApi({
    carpeta, etiquetador: crearEtiquetadorDeGemini({ key: "key-de-prueba", direccion }),
  });
  const antes = await listar(api);
  await completar(api, ids);
  const terminar = async () => {
    for (const id of ids) await esperarSugerencias(api, id);
    // Una petición de más saldría justo después.
    await new Promise((r) => setTimeout(r, 50));
  };
  await terminar();
  return { api, ids, antes, recibidas, terminar };
}

test.each<[string, Respuesta]>([
  ["se alcanza el límite de uso", deError(429, "RESOURCE_EXHAUSTED")],
  ["la key no es válida", deError(400, "INVALID_ARGUMENT", "API_KEY_INVALID")],
  ["la key no tiene permiso", deError(403, "PERMISSION_DENIED")],
  ["falta saldo", deError(402, "RESOURCE_EXHAUSTED")],
])("si %s, no se envían las fotos que faltan, y se puede repetir", async (_, fallo) => {
  const { api, ids, antes, recibidas, terminar } = await completarConGemini(fallo, conRespuesta(AHORA));

  expect(recibidas).toHaveLength(1);
  expect(await listar(api)).toEqual(antes);
  expect(await porCompletar(api)).toEqual(ids.toReversed());

  await completar(api, ids);
  await terminar();
  expect(recibidas).toHaveLength(4);
  expect(await porCompletar(api)).toEqual([]);
});

test("si Gemini está saturado con una prenda, las demás se envían igual", async () => {
  const { api, recibidas } = await completarConGemini(deError(503, "UNAVAILABLE"), conRespuesta(AHORA));
  expect(recibidas).toHaveLength(3);
  expect(await porCompletar(api)).toHaveLength(1);
});

test("si se alcanza el límite al completar, una prenda recién subida se envía igual", async () => {
  registrar();
  const { api, ids, etiquetador } = await closetDeLaV1(3);
  const limite = Promise.withResolvers<Sugerencias>();
  etiquetador.respuesta = () => limite.promise;
  await completar(api, ids);
  await vi.waitFor(() => expect(etiquetador.enviadas).toBe(1));
  const { id: nueva } = await (await subir(api, await fotoJpg())).json();
  await esperarEstado(api, nueva, "lista");
  // La que se estaba enviando se borra: el límite vale igual para las demás.
  const enviada = ids.at(-1)!;
  await pedir(api, `/api/prendas/${enviada}`, { method: "DELETE" });
  etiquetador.respuesta = async () => AHORA;
  limite.reject(new EtiquetadorAgotado("Se alcanzó el límite."));

  expect((await esperarSugerencias(api, nueva)).etiquetas.clase).toEqual(deLaIa("camisa"));
  expect(etiquetador.enviadas).toBe(2);
  expect(await porCompletar(api)).toHaveLength(2);
});

test("lo pendiente al apagar la app se retoma al abrirla, también llenando solo lo vacío", async () => {
  const antes = await closetDeLaV1(2);
  antes.etiquetador.respuesta = () => new Promise(() => {});
  const [pedida, sinPedir] = antes.ids as [string, string];
  await completar(antes.api, [pedida]);
  await antes.apagar();

  const etiquetador = etiquetadorCambiante(async () => AHORA);
  const { api } = await levantarApi({ carpeta: antes.carpeta, etiquetador });

  expect((await esperarSugerencias(api, pedida)).etiquetas).toMatchObject({
    clase: deLaIa("camisa"), color: deLaIa("negro"), estilo: deLaIa("casual"),
    temporadas: deLaIa(["verano"]),
  });
  expect(etiquetador.enviadas).toBe(1);
  expect(await porCompletar(api)).toEqual([sinPedir]);
});

test("volver a procesar durante la espera sustituye las sugerencias, como siempre", async () => {
  const { api, id, etiquetador } = await closetDeLaV1();
  const vieja = Promise.withResolvers<Sugerencias>();
  etiquetador.respuesta = () => vieja.promise;
  await completar(api, [id]);
  await vi.waitFor(() => expect(etiquetador.enviadas).toBe(1));
  etiquetador.respuesta = async () => AHORA;
  await reprocesar(api, id);
  await esperarEstado(api, id, "lista");
  vieja.resolve({ clase: "blusa" });

  expect((await esperarSugerencias(api, id)).etiquetas).toMatchObject({
    clase: deLaIa("camisa"), color: deLaIa("rojo"),
  });
});

test("sin IA no hay nada que completar", async () => {
  const { carpeta, apagar, id } = await closetDeLaV1();
  await apagar();
  const { api } = await levantarApi({ carpeta });

  expect(await porCompletar(api)).toEqual([]);
  expect(await (await completar(api, [id])).json()).toEqual({ prendas: [] });
});

test("no cuenta ni envía las prendas de otro dueño", async () => {
  const { carpeta, id } = await closetDeLaV1();
  const etiquetador = etiquetadorCambiante(async () => AHORA);
  const { api } = await levantarApi({ carpeta, duenoId: "luz", etiquetador });

  expect(await porCompletar(api)).toEqual([]);
  expect(await (await completar(api, [id])).json()).toEqual({ prendas: [] });
  expect(etiquetador.enviadas).toBe(0);
});

test.each([[undefined], ["todas"], [[1]]])("pedir completar %j se rechaza con un mensaje", async (prendas) => {
  const { api } = await levantarApi();
  const respuesta = await completar(api, prendas);
  expect(respuesta.status).toBe(400);
  expect(await respuesta.json()).toEqual({
    error: "Falta decir qué prendas completar. Inténtalo de nuevo.",
  });
});
