import { rm } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "vitest";
import { esperarEstado, fotoJpg, levantarApi, listar, pedir, subir } from "./ayudas";

test("un fallo inesperado responde con un mensaje en español", async () => {
  const { api, carpeta } = await levantarApi();
  const { id, fotos } = await (await subir(api, await fotoJpg())).json();
  await esperarEstado(api, id, "lista");
  await rm(join(carpeta, "fotos"), { recursive: true });

  const respuesta = await pedir(api, fotos.original);

  expect(respuesta.status).toBe(500);
  expect(await respuesta.json()).toEqual({ error: "Algo falló en oufit. Inténtalo de nuevo." });
});

test("varias subidas seguidas se procesan de una en una, sin perder ninguna", async () => {
  let activas = 0;
  let maximo = 0;
  const { api } = await levantarApi({
    fotografo: {
      async fotografiar(foto) {
        maximo = Math.max(maximo, ++activas);
        await new Promise((r) => setTimeout(r, 20));
        activas--;
        return foto;
      },
    },
  });
  const foto = await fotoJpg();
  const respuestas = await Promise.all([subir(api, foto), subir(api, foto), subir(api, foto)]);
  for (const respuesta of respuestas) await esperarEstado(api, (await respuesta.json()).id, "lista");
  expect(await listar(api)).toHaveLength(3);
  expect(maximo).toBe(1);
});

test("deja de leer una subida sin tamaño anunciado en cuanto pasa del máximo", async () => {
  const { api } = await levantarApi();
  const MB = 1024 * 1024;
  let enviados = 0;
  const inicio = '--x\r\nContent-Disposition: form-data; name="foto"; filename="a.jpg"\r\n\r\n';
  const cuerpo = new ReadableStream<Uint8Array>({
    pull(control) {
      if (enviados === 0) control.enqueue(new TextEncoder().encode(inicio));
      if (enviados++ === 100) return control.close();
      control.enqueue(new Uint8Array(MB));
    },
  });
  const respuesta = await pedir(api, "/api/prendas", {
    method: "POST",
    headers: { "Content-Type": "multipart/form-data; boundary=x" },
    body: cuerpo,
    duplex: "half",
  } as RequestInit);
  expect(respuesta.status).toBe(413);
  expect(enviados).toBeLessThan(30);
});
