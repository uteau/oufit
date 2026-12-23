import { expect, test } from "vitest";
import { esperarEstado, fotoJpg, levantarApi, listar, pedir, subir, type PrendaJson } from "./ayudas";

test("subir una foto responde de inmediato en procesando y la prenda termina lista con sus dos fotos", async () => {
  let terminar = () => {};
  const enPausa = new Promise<void>((r) => (terminar = r));
  const { api } = await levantarApi({
    fotografo: { fotografiar: async (foto) => (await enPausa, foto) },
  });
  const foto = await fotoJpg();

  const respuesta = await subir(api, foto);

  expect(respuesta.status).toBe(201);
  const creada = (await respuesta.json()) as PrendaJson;
  expect(creada.estado).toBe("procesando");
  expect(creada.fotos.catalogo).toBeNull();
  expect(await listar(api)).toEqual([creada]);

  terminar();
  const lista = await esperarEstado(api, creada.id, "lista");
  for (const url of [lista.fotos.original, lista.fotos.catalogo!]) {
    const servida = await pedir(api, url);
    expect(servida.status).toBe(200);
    expect(servida.headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await servida.arrayBuffer())).toEqual(foto);
  }
});
