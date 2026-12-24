import sharp from "sharp";
import { expect, test } from "vitest";
import {
  carpetaTemporal, descargar, esperarEstado, esperarSugerencias, fotoJpg, levantarApi, pedir, reemplazar, subir,
} from "./ayudas";

/** Una foto con el detalle de una de verdad, tomada con el celular en vertical. */
const fotoDeCelular = async () =>
  new Uint8Array(
    await sharp({
      create: {
        width: 1600, height: 1200, channels: 3, background: "#a33",
        noise: { type: "gaussian", mean: 128, sigma: 20 },
      },
    })
      .withMetadata({ orientation: 6 })
      .jpeg({ quality: 90 })
      .toBuffer(),
  );

test("la miniatura de cada foto pesa mucho menos y se ve entera y derecha", async () => {
  const { api } = await levantarApi();
  const foto = await fotoDeCelular();
  const { id } = await (await subir(api, foto)).json();
  const { fotos, miniaturas } = await esperarEstado(api, id, "lista");

  for (const ruta of [miniaturas.original, miniaturas.catalogo!]) {
    const respuesta = await pedir(api, ruta);
    expect(respuesta.headers.get("content-type")).toBe("image/webp");
    const bytes = new Uint8Array(await respuesta.arrayBuffer());
    const { width, height, orientation } = await sharp(bytes).metadata();
    expect([width, height, orientation]).toEqual([600, 800, undefined]);
    expect(bytes.length).toBeLessThan(foto.length / 4);
  }
  // Las fotos completas siguen intactas.
  expect(await descargar(api, fotos.original)).toEqual(foto);
});

test("una foto pequeña no se agranda en su miniatura", async () => {
  const { api } = await levantarApi();
  const { miniaturas } = await (await subir(api, await fotoJpg())).json();
  const { width, height } = await sharp(await descargar(api, miniaturas.original)).metadata();
  expect([width, height]).toEqual([40, 30]);
});

test("al reemplazar la foto, la miniatura también cambia de dirección", async () => {
  const { api } = await levantarApi();
  const { id } = await (await subir(api, await fotoJpg())).json();
  const antes = await esperarSugerencias(api, id);

  const despues = await (await reemplazar(api, id, await fotoDeCelular())).json();

  expect(despues.miniaturas.original).not.toBe(antes.miniaturas.original);
  expect(despues.miniaturas.catalogo).toBeNull();
  const { width } = await sharp(await descargar(api, despues.miniaturas.original)).metadata();
  expect(width).toBe(600);
});

test("la miniatura de una prenda de otro dueño no se entrega", async () => {
  const carpeta = await carpetaTemporal();
  const ana = await levantarApi({ carpeta, duenoId: "ana" });
  const { miniaturas } = await (await subir(ana.api, await fotoJpg())).json();
  const { api } = await levantarApi({ carpeta, duenoId: "luz" });
  expect((await pedir(api, miniaturas.original)).status).toBe(404);
});
