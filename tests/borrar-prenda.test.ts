import { chmod, readdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  borrar, carpetaTemporal, corregir, esperarEstado, esperarSugerencias, fotoJpg, levantarApi, listar, pedir, subir,
} from "./ayudas";

const archivosDeFotos = (carpeta: string) => readdir(join(carpeta, "fotos"), { recursive: true });

test("borrar una prenda la elimina con todas sus fotos y deja las demás", async () => {
  const { api, carpeta } = await levantarApi();
  const { id: queda } = await (await subir(api, await fotoJpg())).json();
  await esperarEstado(api, queda, "lista");
  const archivosDeLaQueQueda = await archivosDeFotos(carpeta);
  const { id } = await (await subir(api, await fotoJpg())).json();
  const { fotos } = await esperarEstado(api, id, "lista");
  await corregir(api, id, { tipo: "abrigo" });

  const respuesta = await borrar(api, id);

  expect(respuesta.status).toBe(204);
  expect((await listar(api)).map((p) => p.id)).toEqual([queda]);
  for (const ruta of [`/api/prendas/${id}`, fotos.original, fotos.catalogo!])
    expect((await pedir(api, ruta)).status).toBe(404);
  expect(await archivosDeFotos(carpeta)).toEqual(archivosDeLaQueQueda);
});

test("borrar una prenda que se está procesando no deja archivos ni frena a las demás", async () => {
  const inicio = Promise.withResolvers<void>();
  const pausa = Promise.withResolvers<void>();
  const { api, carpeta } = await levantarApi({
    fotografo: { fotografiar: async (foto) => (inicio.resolve(), await pausa.promise, foto) },
  });
  const { id: enCurso } = await (await subir(api, await fotoJpg())).json();
  const { id: enEspera } = await (await subir(api, await fotoJpg())).json();
  await inicio.promise;

  expect((await borrar(api, enCurso)).status).toBe(204);
  expect((await borrar(api, enEspera)).status).toBe(204);
  pausa.resolve();
  // Las fotos van de una en una: cuando esta termina, las borradas ya pasaron.
  const { id: siguiente } = await (await subir(api, await fotoJpg())).json();
  await esperarEstado(api, siguiente, "lista");

  expect((await listar(api)).map((p) => p.id)).toEqual([siguiente]);
  expect(await readdir(join(carpeta, "fotos"))).toEqual([siguiente]);
});

test("si el borrado falla mientras se procesa, la prenda termina de procesarse", async () => {
  const inicio = Promise.withResolvers<void>();
  const primera = Promise.withResolvers<void>();
  const segunda = Promise.withResolvers<void>();
  const pausas = [primera, segunda];
  const { api, carpeta } = await levantarApi({
    fotografo: {
      fotografiar: async (foto) => (inicio.resolve(), await pausas.shift()?.promise, foto),
    },
  });
  const { id } = await (await subir(api, await fotoJpg())).json();
  await inicio.promise;
  const suCarpeta = join(carpeta, "fotos", id);
  // Sin permiso de escritura, sus archivos no se pueden eliminar.
  await chmod(suCarpeta, 0o500);

  const borrado = borrar(api, id);
  primera.resolve();
  expect((await borrado).status).toBe(500);
  await chmod(suCarpeta, 0o700);
  segunda.resolve();

  expect((await esperarEstado(api, id, "lista")).fotos.catalogo).not.toBeNull();
  expect((await borrar(api, id)).status).toBe(204);
});

test("no se borra ni se corrige una prenda de otro dueño", async () => {
  const carpeta = await carpetaTemporal();
  const ana = await levantarApi({ carpeta, duenoId: "ana" });
  const { id } = await (await subir(ana.api, await fotoJpg())).json();
  const lista = await esperarSugerencias(ana.api, id);
  const { api } = await levantarApi({ carpeta, duenoId: "luz" });

  for (const respuesta of [await borrar(api, id), await corregir(api, id, { tipo: "abrigo" })]) {
    expect(respuesta.status).toBe(404);
    expect(await respuesta.json()).toEqual({ error: "No encontramos esa prenda." });
  }

  expect(await listar(ana.api)).toEqual([lista]);
  expect((await pedir(ana.api, lista.fotos.original)).status).toBe(200);
});
