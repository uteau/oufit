import { expect, test } from "vitest";
import {
  corregir, esperarEstado, fotoJpg, fotoPng, levantarApi, listar, pedir, reprocesar, subir,
} from "./ayudas";

const SIN_ETIQUETAS = { tipo: null, color: null, estilo: null, temporadas: null };

async function conPrenda(opciones: Parameters<typeof levantarApi>[0] = {}) {
  const levantada = await levantarApi(opciones);
  const { id } = await (await subir(levantada.api, await fotoJpg())).json();
  const prenda = await esperarEstado(levantada.api, id, "lista");
  return { ...levantada, id, prenda };
}

test("el dueño fija y corrige las etiquetas de una prenda, y siguen ahí al reiniciar", async () => {
  const { api, carpeta, apagar, id, prenda } = await conPrenda();
  expect(prenda.etiquetas).toEqual(SIN_ETIQUETAS);

  await corregir(api, id, { tipo: "abrigo", color: "negro" });
  const respuesta = await corregir(api, id, {
    tipo: "vestido",
    estilo: "formal",
    temporadas: ["invierno", "otoño", "invierno"],
  });

  expect(respuesta.status).toBe(200);
  const corregida = await respuesta.json();
  expect(corregida).toEqual({
    ...prenda,
    etiquetas: {
      tipo: { valor: "vestido", origen: "dueno" },
      color: { valor: "negro", origen: "dueno" },
      estilo: { valor: "formal", origen: "dueno" },
      temporadas: { valor: ["otoño", "invierno"], origen: "dueno" },
    },
  });
  await apagar();
  expect(await listar((await levantarApi({ carpeta })).api)).toEqual([corregida]);
});

test("quitar todas las temporadas deja la prenda sin esa etiqueta", async () => {
  const { api, id } = await conPrenda();
  await corregir(api, id, { color: "azul", temporadas: ["verano"] });

  const { etiquetas } = await (await corregir(api, id, { temporadas: [] })).json();

  expect(etiquetas).toEqual({ ...SIN_ETIQUETAS, color: { valor: "azul", origen: "dueno" } });
});

test.each([
  [{ tipo: "sombrero" }, "Ese tipo no está en la lista. Elige entre superior, inferior, vestido, abrigo, calzado y accesorio."],
  [{ color: "fucsia" }, "Ese color no está en la lista. Elige entre negro, blanco, gris, beige, marrón, rojo, rosa, naranja, amarillo, verde, azul y morado."],
  [{ estilo: ["casual"] }, "Ese estilo no está en la lista. Elige entre casual, formal, deportivo y elegante."],
  [{ estilo: null }, "Ese estilo no está en la lista. Elige entre casual, formal, deportivo y elegante."],
  [{ temporadas: ["verano", "lluvia"] }, "Esa temporada no está en la lista. Elige entre primavera, verano, otoño e invierno."],
  [{ temporadas: "verano" }, "Esa temporada no está en la lista. Elige entre primavera, verano, otoño e invierno."],
  [{ talla: "M" }, "Solo se pueden corregir el tipo, el color, el estilo y las temporadas."],
  [["tipo"], "No entendimos las etiquetas. Inténtalo de nuevo."],
  [null, "No entendimos las etiquetas. Inténtalo de nuevo."],
])("rechaza %j y no cambia nada", async (cambios, mensaje) => {
  const { api, id } = await conPrenda();
  const antes = await (await corregir(api, id, { tipo: "abrigo" })).json();

  const respuesta = await corregir(
    api, id, Array.isArray(cambios) || !cambios ? cambios : { color: "negro", ...cambios },
  );

  expect(respuesta.status).toBe(400);
  expect(await respuesta.json()).toEqual({ error: mensaje });
  expect(await listar(api)).toEqual([antes]);
});

test("rechaza unas etiquetas que no son JSON", async () => {
  const { api, id } = await conPrenda();
  const respuesta = await pedir(api, `/api/prendas/${id}/etiquetas`, { method: "PATCH", body: "{" });
  expect(respuesta.status).toBe(400);
  expect((await respuesta.json()).error).toBe("No entendimos las etiquetas. Inténtalo de nuevo.");
});

test("no se corrige una prenda que no existe", async () => {
  const { api } = await levantarApi();
  const respuesta = await corregir(api, "ninguna", { tipo: "abrigo" });
  expect(respuesta.status).toBe(404);
  expect(await respuesta.json()).toEqual({ error: "No encontramos esa prenda." });
});

test("distingue las etiquetas que sugirió la IA de las que fijó el dueño", async () => {
  const pausa = Promise.withResolvers<void>();
  const { api } = await levantarApi({
    etiquetador: {
      sugerir: async () => (await pausa.promise, { tipo: "abrigo", color: "negro", temporadas: ["invierno"] }),
    },
  });
  const { id } = await (await subir(api, await fotoJpg())).json();
  // El dueño se adelanta a la IA: su color gana.
  await corregir(api, id, { color: "gris" });
  pausa.resolve();

  const { etiquetas } = await esperarEstado(api, id, "lista");

  expect(etiquetas).toEqual({
    tipo: { valor: "abrigo", origen: "ia" },
    color: { valor: "gris", origen: "dueno" },
    estilo: null,
    temporadas: { valor: ["invierno"], origen: "ia" },
  });
  expect((await (await corregir(api, id, { tipo: "abrigo" })).json()).etiquetas.tipo).toEqual({
    valor: "abrigo",
    origen: "dueno",
  });
});

test("si el dueño quitó todas las temporadas, la IA no las vuelve a poner", async () => {
  const pausa = Promise.withResolvers<void>();
  const { api } = await levantarApi({
    etiquetador: { sugerir: async () => (await pausa.promise, { temporadas: ["verano"] }) },
  });
  const { id } = await (await subir(api, await fotoJpg())).json();
  await corregir(api, id, { temporadas: ["invierno"] });
  await corregir(api, id, { temporadas: [] });
  pausa.resolve();

  expect((await esperarEstado(api, id, "lista")).etiquetas.temporadas).toBeNull();

  const { etiquetas } = await (await corregir(api, id, { temporadas: ["otoño"] })).json();
  expect(etiquetas.temporadas).toEqual({ valor: ["otoño"], origen: "dueno" });
});

test("un valor sugerido que no está en las listas se descarta y deja el campo vacío", async () => {
  const { prenda } = await conPrenda({
    etiquetador: {
      sugerir: async () => ({
        tipo: "sombrero",
        color: "negro",
        estilo: ["casual"],
        temporadas: ["verano", "lluvia", "verano"],
        talla: "M",
      }),
    },
  });

  expect(prenda.etiquetas).toEqual({
    ...SIN_ETIQUETAS,
    color: { valor: "negro", origen: "ia" },
    temporadas: { valor: ["verano"], origen: "ia" },
  });
});

test("si el Etiquetador falla, la prenda termina lista y se etiqueta a mano", async () => {
  const { api, id, prenda } = await conPrenda({
    etiquetador: { sugerir: () => Promise.reject(new Error("sin cupo")) },
  });
  expect(prenda).toMatchObject({ error: null, etiquetas: SIN_ETIQUETAS });

  const { etiquetas } = await (await corregir(api, id, { tipo: "abrigo" })).json();
  expect(etiquetas.tipo).toEqual({ valor: "abrigo", origen: "dueno" });
});

test("al reprocesar, las sugerencias nuevas sustituyen a todas las anteriores; si no hay, siguen las de antes", async () => {
  const respuestas = [
    async () => ({ tipo: "abrigo", estilo: "formal", temporadas: ["invierno"] }),
    async () => ({ tipo: "vestido", estilo: "desconocido" }),
    async () => Promise.reject(new Error("sin cupo")),
    async () => null,
  ];
  const { api, id } = await conPrenda({ etiquetador: { sugerir: () => respuestas.shift()!() } });

  for (let i = 0; i < 3; i++) {
    await reprocesar(api, id);
    const { etiquetas } = await esperarEstado(api, id, "lista");
    expect(etiquetas).toEqual({ ...SIN_ETIQUETAS, tipo: { valor: "vestido", origen: "ia" } });
  }
  expect(respuestas).toEqual([]);
});

test("el Etiquetador recibe la foto de catálogo, sin lo que rodeaba a la prenda", async () => {
  const catalogo = { bytes: await fotoPng(), formato: "png" } as const;
  const recibidas: unknown[] = [];
  await conPrenda({
    fotografo: { fotografiar: async () => catalogo },
    etiquetador: { sugerir: async (foto) => (recibidas.push(foto), null) },
  });
  expect(recibidas).toEqual([catalogo]);
});
