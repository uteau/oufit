import { chmod, readdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import type { Sugerencias } from "@/closet/etiquetas";
import {
  borrar, corregir, descargar, esperarEstado, esperarSugerencias, fotoJpg, fotoPng, levantarApi,
  pedir, reemplazar, reprocesar, subir,
} from "./ayudas";

/** Un Etiquetador que responde cuando la prueba quiere. */
function etiquetadorAMano() {
  const preguntas: ReturnType<typeof Promise.withResolvers<Sugerencias | null>>[] = [];
  return {
    preguntas,
    /** Espera a que haya llegado esa cantidad de preguntas. */
    llegan: (cuantas: number) => vi.waitFor(() => expect(preguntas).toHaveLength(cuantas)),
    sugerir() {
      const pregunta = Promise.withResolvers<Sugerencias | null>();
      preguntas.push(pregunta);
      return pregunta.promise;
    },
  };
}

const subirUna = async (api: Parameters<typeof subir>[0]): Promise<string> =>
  (await (await subir(api, await fotoJpg())).json()).id;

const dejarPasar = () => new Promise((r) => setTimeout(r, 30));

test("las prendas quedan listas con su foto aunque la IA no haya respondido a ninguna", async () => {
  const etiquetador = etiquetadorAMano();
  const { api } = await levantarApi({ etiquetador });
  const ids = [await subirUna(api), await subirUna(api), await subirUna(api)];

  for (const id of ids) {
    const prenda = await esperarEstado(api, id, "lista");
    expect(prenda).toMatchObject({ etiquetando: true, etiquetas: { tipo: null } });
    expect(await descargar(api, prenda.fotos.catalogo!)).toEqual(await fotoJpg());
  }

  // A la IA se le pregunta por una prenda cada vez, para no agotar el cupo de golpe.
  await etiquetador.llegan(1);
  for (const [i, id] of ids.entries()) {
    await etiquetador.llegan(i + 1);
    etiquetador.preguntas[i]!.resolve({ tipo: "abrigo" });
    expect((await esperarSugerencias(api, id)).etiquetas.tipo).toEqual({ valor: "abrigo", origen: "ia" });
  }
});

test("mientras se esperan las sugerencias, el dueño puede etiquetar, y lo suyo gana", async () => {
  const etiquetador = etiquetadorAMano();
  const { api } = await levantarApi({ etiquetador });
  const id = await subirUna(api);
  await esperarEstado(api, id, "lista");
  await etiquetador.llegan(1);

  expect((await corregir(api, id, { color: "gris" })).status).toBe(200);
  etiquetador.preguntas[0]!.resolve({ tipo: "abrigo", color: "negro" });

  expect((await esperarSugerencias(api, id)).etiquetas).toMatchObject({
    tipo: { valor: "abrigo", origen: "ia" },
    color: { valor: "gris", origen: "dueno" },
  });
});

test("las sugerencias que faltaban al apagar la app se piden al volver, sin rehacer la foto", async () => {
  const antes = await levantarApi({ etiquetador: etiquetadorAMano() });
  const id = await subirUna(antes.api);
  const { fotos } = await esperarEstado(antes.api, id, "lista");
  await antes.apagar();

  const { api } = await levantarApi({
    carpeta: antes.carpeta,
    fotografo: { fotografiar: () => Promise.reject(new Error("no debía rehacerse")) },
    etiquetador: { sugerir: async () => ({ tipo: "abrigo" }) },
  });

  const prenda = await esperarSugerencias(api, id);
  expect(prenda.etiquetas.tipo).toEqual({ valor: "abrigo", origen: "ia" });
  expect(prenda.fotos).toEqual(fotos);
});

test("lo que la IA ya respondió o no pudo responder no se vuelve a preguntar al reiniciar", async () => {
  const antes = await levantarApi({ etiquetador: { sugerir: () => Promise.reject(new Error("sin cupo")) } });
  const id = await subirUna(antes.api);
  await esperarSugerencias(antes.api, id);
  await antes.apagar();

  const etiquetador = etiquetadorAMano();
  const { api } = await levantarApi({ carpeta: antes.carpeta, etiquetador });
  await dejarPasar();

  expect(etiquetador.preguntas).toEqual([]);
  expect(await esperarSugerencias(api, id)).toMatchObject({ id });
});

test.each([
  ["reprocesar", async (api, id) => reprocesar(api, id)],
  ["reemplazar", async (api, id) => reemplazar(api, id, await fotoPng())],
] as [string, (api: Parameters<typeof subir>[0], id: string) => Promise<Response>][])(
  "%s sin esperar a la IA descarta la respuesta sobre la foto anterior",
  async (_, cambiar) => {
    const etiquetador = etiquetadorAMano();
    const { api } = await levantarApi({ etiquetador });
    const id = await subirUna(api);
    await esperarEstado(api, id, "lista");
    await etiquetador.llegan(1);

    expect((await cambiar(api, id)).status).toBe(202);
    await esperarEstado(api, id, "lista");
    etiquetador.preguntas[0]!.resolve({ tipo: "calzado", color: "rojo" });

    await etiquetador.llegan(2);
    expect(await esperarEstado(api, id, "lista")).toMatchObject({
      etiquetando: true, etiquetas: { tipo: null, color: null },
    });
    etiquetador.preguntas[1]!.resolve({ tipo: "abrigo" });
    expect((await esperarSugerencias(api, id)).etiquetas).toMatchObject({
      tipo: { valor: "abrigo", origen: "ia" }, color: null,
    });
    await dejarPasar();
    expect(etiquetador.preguntas).toHaveLength(2);
  },
);

test("borrar una prenda que espera a la IA no la devuelve ni frena a las demás", async () => {
  const etiquetador = etiquetadorAMano();
  const { api, carpeta } = await levantarApi({ etiquetador });
  const id = await subirUna(api);
  const otra = await subirUna(api);
  await esperarEstado(api, otra, "lista");
  await etiquetador.llegan(1);

  expect((await borrar(api, id)).status).toBe(204);
  etiquetador.preguntas[0]!.resolve({ tipo: "calzado" });
  await etiquetador.llegan(2);
  etiquetador.preguntas[1]!.resolve({ tipo: "abrigo" });

  expect((await esperarSugerencias(api, otra)).etiquetas.tipo?.valor).toBe("abrigo");
  expect((await pedir(api, `/api/prendas/${id}`)).status).toBe(404);
  expect(await readdir(join(carpeta, "fotos"))).toEqual([otra]);
});

test("si el borrado falla mientras responde la IA, la prenda no se queda esperando sugerencias", async () => {
  const etiquetador = etiquetadorAMano();
  const { api, carpeta } = await levantarApi({ etiquetador });
  const id = await subirUna(api);
  await esperarEstado(api, id, "lista");
  await etiquetador.llegan(1);
  const carpetaDeLaPrenda = join(carpeta, "fotos", id);
  // Sin permiso de escritura en su carpeta, las fotos no se pueden borrar.
  await chmod(carpetaDeLaPrenda, 0o500);
  try {
    const borrado = borrar(api, id);
    etiquetador.preguntas[0]!.resolve({ tipo: "abrigo" });
    expect((await borrado).status).toBe(500);
  } finally {
    await chmod(carpetaDeLaPrenda, 0o700);
  }

  // Según quién llegue primero, la respuesta se guarda o se vuelve a pedir.
  await vi.waitFor(async () => {
    etiquetador.preguntas.at(-1)!.resolve({ tipo: "abrigo" });
    const prenda = await (await pedir(api, `/api/prendas/${id}`)).json();
    expect(prenda).toMatchObject({ etiquetando: false, etiquetas: { tipo: { valor: "abrigo" } } });
  });
});
