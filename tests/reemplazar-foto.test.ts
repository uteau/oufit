import { chmod, readdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  borrar, carpetaTemporal, corregir, descargar, esperarEstado, esperarSugerencias, fotoGif, fotoJpg,
  fotoPng, levantarApi, listar, pedir, reemplazar, reprocesar, subir,
} from "./ayudas";

const OCUPADA = { error: "Esta prenda ya se está procesando. Espera a que termine." };

test("reemplazar la foto rehace la de catálogo, borra las anteriores y conserva las etiquetas del dueño", async () => {
  const pausa = Promise.withResolvers<void>();
  let veces = 0;
  const { api, carpeta } = await levantarApi({
    fotografo: { fotografiar: async (foto) => (veces++ > 0 && (await pausa.promise), foto) },
    etiquetador: { sugerir: async () => ({ tipo: "abrigo", color: "negro" }) },
  });
  const { id } = await (await subir(api, await fotoJpg())).json();
  await esperarSugerencias(api, id);
  const antes = await (await corregir(api, id, { color: "gris" })).json();
  const nueva = await fotoPng();

  const respuesta = await reemplazar(api, id, nueva);

  expect(respuesta.status).toBe(202);
  const enCurso = await respuesta.json();
  expect(enCurso).toMatchObject({ id, creadaEn: antes.creadaEn, estado: "procesando" });
  // La foto de catálogo anterior ya no corresponde a la original.
  expect(enCurso.fotos.catalogo).toBeNull();
  expect(enCurso.fotos.original).not.toBe(antes.fotos.original);
  expect(await descargar(api, enCurso.fotos.original)).toEqual(nueva);

  pausa.resolve();
  const lista = await esperarSugerencias(api, id);
  expect(await descargar(api, lista.fotos.catalogo!)).toEqual(nueva);
  expect(lista.etiquetas).toEqual({
    tipo: { valor: "abrigo", origen: "ia" },
    clase: null,
    color: { valor: "gris", origen: "dueno" },
    estampado: null,
    estilo: null,
    temporadas: null,
  });
  expect(await readdir(join(carpeta, "fotos", id))).toHaveLength(2);
  expect(await listar(api)).toEqual([lista]);
});

test("una prenda en error se arregla con otra foto", async () => {
  const { api } = await levantarApi({
    fotografo: {
      fotografiar: async (foto) => {
        if (foto.formato === "jpeg") throw new Error("sin luz");
        return foto;
      },
    },
  });
  const { id } = await (await subir(api, await fotoJpg())).json();
  await esperarEstado(api, id, "error");

  expect((await reemplazar(api, id, await fotoPng())).status).toBe(202);

  expect((await esperarEstado(api, id, "lista")).error).toBeNull();
});

test("un archivo no admitido no cambia la prenda ni sus fotos", async () => {
  const { api, carpeta } = await levantarApi();
  const foto = await fotoJpg();
  const { id } = await (await subir(api, foto)).json();
  const lista = await esperarSugerencias(api, id);

  expect((await reemplazar(api, id, await fotoGif())).status).toBe(415);
  const pesada = await reemplazar(api, id, new Uint8Array(20 * 1024 * 1024 + 1));
  expect(pesada.status).toBe(413);
  const sinFoto = await pedir(api, `/api/prendas/${id}/fotos/original`, { method: "PUT" });
  expect(sinFoto.status).toBe(400);

  expect(await listar(api)).toEqual([lista]);
  expect(await descargar(api, lista.fotos.original)).toEqual(foto);
  expect(await readdir(join(carpeta, "fotos", id))).toHaveLength(2);
});

test("si la foto nueva no se puede guardar, la prenda queda como estaba", async () => {
  const { api, carpeta } = await levantarApi();
  const foto = await fotoJpg();
  const { id } = await (await subir(api, foto)).json();
  const lista = await esperarSugerencias(api, id);
  const suCarpeta = join(carpeta, "fotos", id);
  await chmod(suCarpeta, 0o500);

  expect((await reemplazar(api, id, await fotoPng())).status).toBe(500);
  await chmod(suCarpeta, 0o700);

  expect(await listar(api)).toEqual([lista]);
  expect(await descargar(api, lista.fotos.original)).toEqual(foto);
  expect((await reemplazar(api, id, await fotoPng())).status).toBe(202);
});

test("no se reemplaza la foto de una prenda ocupada, y solo gana uno de dos cambios a la vez", async () => {
  const pausa = Promise.withResolvers<void>();
  const { api, carpeta } = await levantarApi({
    fotografo: { fotografiar: async (foto) => (await pausa.promise, foto) },
  });
  const { id } = await (await subir(api, await fotoJpg())).json();
  const ocupada = await reemplazar(api, id, await fotoPng());
  expect(ocupada.status).toBe(409);
  expect(await ocupada.json()).toEqual(OCUPADA);
  pausa.resolve();
  await esperarEstado(api, id, "lista");

  const foto = await fotoPng();
  const respuestas = await Promise.all([
    reemplazar(api, id, foto), reemplazar(api, id, foto), reprocesar(api, id),
  ]);

  const aceptadas = respuestas.filter((r) => r.status === 202);
  expect(aceptadas).toHaveLength(1);
  expect(respuestas.filter((r) => r.status === 409)).toHaveLength(2);
  await esperarEstado(api, id, "lista");
  expect(await readdir(join(carpeta, "fotos", id))).toHaveLength(2);
});

test("borrar una prenda mientras se reemplaza su foto no deja archivos", async () => {
  const { api, carpeta } = await levantarApi();
  const { id } = await (await subir(api, await fotoJpg())).json();
  await esperarEstado(api, id, "lista");

  const reemplazo = reemplazar(api, id, await fotoPng());
  const borrado = borrar(api, id);

  expect((await borrado).status).toBe(204);
  expect([202, 404]).toContain((await reemplazo).status);
  expect(await listar(api)).toEqual([]);
  expect(await readdir(join(carpeta, "fotos"))).toEqual([]);
});

test("no se reemplaza la foto de una prenda que no existe o es de otro dueño", async () => {
  const carpeta = await carpetaTemporal();
  const ana = await levantarApi({ carpeta, duenoId: "ana" });
  const { id } = await (await subir(ana.api, await fotoJpg())).json();
  const lista = await esperarSugerencias(ana.api, id);
  const { api } = await levantarApi({ carpeta, duenoId: "luz" });

  for (const cual of [id, "ninguna"]) {
    const respuesta = await reemplazar(api, cual, await fotoPng());
    expect(respuesta.status).toBe(404);
    expect(await respuesta.json()).toEqual({ error: "No encontramos esa prenda." });
  }
  expect(await listar(ana.api)).toEqual([lista]);
  expect(await readdir(join(carpeta, "fotos"))).toEqual([id]);
});
