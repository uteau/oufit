import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  borrar, carpetaTemporal, corregir, descargar, esperarEstado, esperarSugerencias, fotoJpg, fotoPng,
  levantarApi, listar, reprocesar, subir,
} from "./ayudas";

const OCUPADA = { error: "Esta prenda ya se está procesando. Espera a que termine." };

test("una prenda en error se reintenta desde su original y termina lista", async () => {
  let intentos = 0;
  const { api } = await levantarApi({
    fotografo: {
      fotografiar: async (foto) => {
        if (++intentos === 1) throw new Error("sin luz");
        return foto;
      },
    },
  });
  const foto = await fotoJpg();
  const { id } = await (await subir(api, foto)).json();
  await esperarEstado(api, id, "error");

  const respuesta = await reprocesar(api, id);

  expect(respuesta.status).toBe(202);
  expect(await respuesta.json()).toMatchObject({ id, estado: "procesando", error: null });
  const { error, fotos } = await esperarEstado(api, id, "lista");
  expect(error).toBeNull();
  expect(await descargar(api, fotos.catalogo!)).toEqual(foto);
});

test("reprocesar cambia la foto de catálogo y su dirección, y conserva la original y las etiquetas del dueño", async () => {
  const resultados = [await fotoPng(), await fotoJpg()];
  const sugerencias = [
    { tipo: "abrigo", color: "negro" },
    { tipo: "vestido", color: "azul" },
  ] as const;
  let vez = 0;
  const { api, carpeta } = await levantarApi({
    fotografo: { fotografiar: async () => ({ bytes: resultados[vez]!, formato: "jpeg" }) },
    etiquetador: { sugerir: async () => sugerencias[vez++]! },
  });
  const original = await fotoJpg();
  const { id } = await (await subir(api, original)).json();
  await esperarSugerencias(api, id);
  const antes = await (await corregir(api, id, { color: "gris", temporadas: ["invierno"] })).json();

  await reprocesar(api, id);
  const despues = await esperarSugerencias(api, id);

  expect(despues.fotos.original).toBe(antes.fotos.original);
  expect(await descargar(api, despues.fotos.original)).toEqual(original);
  // Con otra dirección, el navegador no muestra la foto que guardó en su caché.
  expect(despues.fotos.catalogo).not.toBe(antes.fotos.catalogo);
  expect(await descargar(api, despues.fotos.catalogo!)).toEqual(resultados[1]);
  expect(await readdir(join(carpeta, "fotos", id))).toHaveLength(2);
  expect(despues.etiquetas).toEqual({
    tipo: { valor: "vestido", origen: "ia" },
    clase: null,
    color: { valor: "gris", origen: "dueno" },
    estampado: null,
    estilo: null,
    temporadas: { valor: ["invierno"], origen: "dueno" },
  });
});

test("si reprocesar falla, la foto de catálogo anterior sigue ahí", async () => {
  let falla = false;
  const { api } = await levantarApi({
    fotografo: {
      fotografiar: async (foto) => {
        if (falla) throw new Error("sin luz");
        return foto;
      },
    },
  });
  const foto = await fotoJpg();
  const { id } = await (await subir(api, foto)).json();
  const antes = await esperarSugerencias(api, id);
  falla = true;

  await reprocesar(api, id);

  const { fotos } = await esperarEstado(api, id, "error");
  expect(fotos).toEqual(antes.fotos);
  expect(await descargar(api, fotos.catalogo!)).toEqual(foto);
});

test("una prenda que ya se está procesando no se lanza dos veces", async () => {
  const pausa = Promise.withResolvers<void>();
  let veces = 0;
  const { api } = await levantarApi({
    fotografo: { fotografiar: async (foto) => (veces++ > 0 && (await pausa.promise), foto) },
  });
  const { id } = await (await subir(api, await fotoJpg())).json();
  await esperarEstado(api, id, "lista");

  const [primera, segunda] = await Promise.all([reprocesar(api, id), reprocesar(api, id)]);

  expect([primera.status, segunda.status]).toEqual([202, 409]);
  expect(await segunda.json()).toEqual(OCUPADA);
  pausa.resolve();
  await esperarEstado(api, id, "lista");
  expect(veces).toBe(2);
});

test("reprocesar una foto que cerró la app varias veces le da intentos nuevos", async () => {
  const carpeta = await carpetaTemporal();
  const seCuelga = { fotografiar: () => new Promise<never>(() => {}) };
  let id = "";
  for (let i = 0; i < 3; i++) {
    const { api, apagar } = await levantarApi({ carpeta, fotografo: seCuelga });
    if (i === 0) ({ id } = await (await subir(api, await fotoJpg())).json());
    await listar(api);
    await apagar();
  }
  const rendida = await levantarApi({ carpeta, fotografo: seCuelga });
  await esperarEstado(rendida.api, id, "error");
  await reprocesar(rendida.api, id);
  await rendida.apagar();

  const { api } = await levantarApi({ carpeta });

  await esperarEstado(api, id, "lista");
});

test("borrar una prenda que se reprocesa no deja archivos", async () => {
  const inicio = Promise.withResolvers<void>();
  const pausa = Promise.withResolvers<void>();
  let veces = 0;
  const { api, carpeta } = await levantarApi({
    fotografo: {
      fotografiar: async (foto) => {
        if (++veces === 2) {
          inicio.resolve();
          await pausa.promise;
        }
        return foto;
      },
    },
  });
  const { id } = await (await subir(api, await fotoJpg())).json();
  await esperarEstado(api, id, "lista");
  await reprocesar(api, id);
  await inicio.promise;

  expect((await borrar(api, id)).status).toBe(204);
  pausa.resolve();
  const { id: siguiente } = await (await subir(api, await fotoJpg())).json();
  await esperarEstado(api, siguiente, "lista");

  expect(await readdir(join(carpeta, "fotos"))).toEqual([siguiente]);
});

test("no se reprocesa una prenda que no existe o es de otro dueño", async () => {
  const carpeta = await carpetaTemporal();
  const ana = await levantarApi({ carpeta, duenoId: "ana" });
  const { id } = await (await subir(ana.api, await fotoJpg())).json();
  const lista = await esperarSugerencias(ana.api, id);
  const { api } = await levantarApi({ carpeta, duenoId: "luz" });

  for (const cual of [id, "ninguna"]) {
    const respuesta = await reprocesar(api, cual);
    expect(respuesta.status).toBe(404);
    expect(await respuesta.json()).toEqual({ error: "No encontramos esa prenda." });
  }
  expect(await listar(ana.api)).toEqual([lista]);
});
