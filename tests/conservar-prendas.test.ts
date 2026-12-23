import sharp from "sharp";
import { expect, test } from "vitest";
import {
  carpetaTemporal, esperarEstado, fotoGirada, fotoJpg, fotoPng, levantarApi, listar, pedir, subir,
} from "./ayudas";

test("las prendas y sus fotos siguen ahí al reiniciar la app", async () => {
  const foto = await fotoJpg();
  const antes = await levantarApi();
  const { id } = await (await subir(antes.api, foto)).json();
  const lista = await esperarEstado(antes.api, id, "lista");
  await antes.apagar();

  const { api } = await levantarApi({ carpeta: antes.carpeta });

  expect(await listar(api)).toEqual([lista]);
  for (const url of [lista.fotos.original, lista.fotos.catalogo!])
    expect(new Uint8Array(await (await pedir(api, url)).arrayBuffer())).toEqual(foto);
});

test("una prenda que quedó a medias al apagar la app termina de procesarse al volver", async () => {
  const antes = await levantarApi({ fotografo: { fotografiar: () => new Promise(() => {}) } });
  const { id } = await (await subir(antes.api, await fotoJpg())).json();
  await antes.apagar();

  const { api } = await levantarApi({ carpeta: antes.carpeta });

  expect((await esperarEstado(api, id, "lista")).fotos.catalogo).not.toBeNull();
});

test("si falla el Fotógrafo, la prenda queda en error y conserva su original", async () => {
  const { api } = await levantarApi({
    fotografo: { fotografiar: async () => { throw new Error("sin luz"); } },
  });
  const foto = await fotoJpg();
  const { id } = await (await subir(api, foto)).json();

  const prenda = await esperarEstado(api, id, "error");

  expect(prenda.fotos.catalogo).toBeNull();
  expect(new Uint8Array(await (await pedir(api, prenda.fotos.original)).arrayBuffer())).toEqual(foto);
});

test("si falla el Etiquetador, la prenda termina lista igual", async () => {
  const { api } = await levantarApi({
    etiquetador: { sugerir: async () => { throw new Error("sin cupo"); } },
  });
  const { id } = await (await subir(api, await fotoJpg())).json();
  await esperarEstado(api, id, "lista");
});

test("la foto servida conserva la orientación con que se tomó", async () => {
  const { api } = await levantarApi();
  const { fotos } = await (await subir(api, await fotoGirada())).json();
  const servida = new Uint8Array(await (await pedir(api, fotos.original)).arrayBuffer());
  const { width, height } = (await sharp(servida).metadata()).autoOrient;
  expect([width, height]).toEqual([30, 40]);
});

test("la prenda más reciente va primero", async () => {
  const { api } = await levantarApi();
  const ids: string[] = [];
  for (const foto of [await fotoJpg(), await fotoPng(), await fotoGirada()])
    ids.unshift((await (await subir(api, foto)).json()).id);
  expect((await listar(api)).map((p) => p.id)).toEqual(ids);
});

test("nunca devuelve prendas ni fotos de otro dueño", async () => {
  const carpeta = await carpetaTemporal();
  const ana = await levantarApi({ carpeta, duenoId: "ana" });
  const { id } = await (await subir(ana.api, await fotoJpg())).json();
  const { fotos } = await esperarEstado(ana.api, id, "lista");

  const { api } = await levantarApi({ carpeta, duenoId: "luz" });

  expect(await listar(api)).toEqual([]);
  for (const ruta of [`/api/prendas/${id}`, fotos.original, fotos.catalogo!])
    expect((await pedir(api, ruta)).status).toBe(404);
  expect(await listar(ana.api)).toHaveLength(1);
});
