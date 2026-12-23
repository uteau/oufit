import { expect, test } from "vitest";
import {
  fotoGif, fotoJpg, fotoPng, fotoWebp, levantarApi, listar, pedir, subir,
} from "./ayudas";

const MB = 1024 * 1024;

test.each([
  ["JPG", fotoJpg, "image/jpeg"],
  ["PNG", fotoPng, "image/png"],
  ["WebP", fotoWebp, "image/webp"],
])("admite %s", async (_nombre, crear, tipo) => {
  const { api } = await levantarApi();
  const respuesta = await subir(api, await crear());
  expect(respuesta.status).toBe(201);
  const { fotos } = await respuesta.json();
  expect((await pedir(api, fotos.original)).headers.get("content-type")).toBe(tipo);
});

test.each([
  ["un texto con nombre de foto", async () => new TextEncoder().encode("no soy una foto")],
  ["un GIF", fotoGif],
  ["un archivo vacío", async () => new Uint8Array()],
  ["una foto cortada a la mitad", async () => { const f = await fotoPng(); return f.slice(0, f.length / 2); }],
])("rechaza %s con un mensaje en español y sin crear la prenda", async (_nombre, crear) => {
  const { api } = await levantarApi();
  const respuesta = await subir(api, await crear());
  expect(respuesta.status).toBe(415);
  expect(await respuesta.json()).toEqual({
    error: "Ese archivo no es una foto que podamos usar. Prueba con una en JPG, PNG o WebP.",
  });
  expect(await listar(api)).toEqual([]);
});

test("rechaza una foto de más de 20 MB", async () => {
  const { api } = await levantarApi();
  const foto = new Uint8Array(20 * MB + 1);
  foto.set(await fotoJpg());
  const respuesta = await subir(api, foto);
  expect(respuesta.status).toBe(413);
  expect(await respuesta.json()).toEqual({
    error: "La foto pesa demasiado. El máximo es 20 MB.",
  });
  expect(await listar(api)).toEqual([]);
});

test("rechaza por el tamaño anunciado sin leer el cuerpo", async () => {
  const { api } = await levantarApi();
  const respuesta = await pedir(api, "/api/prendas", {
    method: "POST",
    headers: { "Content-Type": "multipart/form-data; boundary=x", "Content-Length": String(500 * MB) },
    body: "--x--",
  });
  expect(respuesta.status).toBe(413);
});

test.each([
  ["sin foto", () => new FormData()],
  ["con un texto en lugar de la foto", () => { const f = new FormData(); f.set("foto", "hola"); return f; }],
  ["con un cuerpo que no es un formulario", () => "hola"],
])("rechaza una subida %s", async (_nombre, cuerpo) => {
  const { api } = await levantarApi();
  const respuesta = await pedir(api, "/api/prendas", { method: "POST", body: cuerpo() });
  expect(respuesta.status).toBe(400);
  expect(await respuesta.json()).toEqual({ error: "Falta la foto. Elige una e inténtalo de nuevo." });
});
