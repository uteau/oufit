import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { expect, test } from "vitest";
import { FalloDelFotografo } from "@/closet/fotografo";
import {
  carpetaTemporal, corregir, esperarEstado, esperarSugerencias, fotoGirada, fotoJpg, fotoPng, levantarApi, listar, pedir,
  reprocesar, subir,
} from "./ayudas";

test("las prendas y sus fotos siguen ahí al reiniciar la app", async () => {
  const foto = await fotoJpg();
  const antes = await levantarApi();
  const { id } = await (await subir(antes.api, foto)).json();
  const lista = await esperarSugerencias(antes.api, id);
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

test("una foto que cierra la app una y otra vez queda en error y deja pasar a las demás", async () => {
  const carpeta = await carpetaTemporal();
  const seCuelga = { fotografiar: () => new Promise<never>(() => {}) };
  const primera = await levantarApi({ carpeta, fotografo: seCuelga });
  const { id } = await (await subir(primera.api, await fotoJpg())).json();
  const { id: enEspera } = await (await subir(primera.api, await fotoJpg())).json();
  await primera.apagar();
  for (let i = 0; i < 2; i++) {
    const otra = await levantarApi({ carpeta, fotografo: seCuelga });
    expect((await listar(otra.api)).map((p) => p.estado)).toEqual(["procesando", "procesando"]);
    await otra.apagar();
  }

  const { api } = await levantarApi({ carpeta });

  expect((await esperarEstado(api, id, "error")).error).toBe(
    "oufit se cerró varias veces mientras preparaba esta foto. Puede que a la computadora le falte memoria. Tu foto original está guardada.",
  );
  await esperarEstado(api, enEspera, "lista");
});

test("si falla el Fotógrafo, la prenda queda en error y conserva su original", async () => {
  const { api } = await levantarApi({
    fotografo: { fotografiar: async () => { throw new Error("sin luz"); } },
  });
  const foto = await fotoJpg();
  const { id } = await (await subir(api, foto)).json();

  const prenda = await esperarEstado(api, id, "error");

  expect(prenda.fotos.catalogo).toBeNull();
  expect(prenda.error).toBe("No pudimos preparar la foto de catálogo. Tu foto original está guardada.");
  expect(new Uint8Array(await (await pedir(api, prenda.fotos.original)).arrayBuffer())).toEqual(foto);
});

test("si el Fotógrafo explica el fallo, la prenda muestra ese mensaje, también al reiniciar", async () => {
  const antes = await levantarApi({
    fotografo: { fotografiar: async () => { throw new FalloDelFotografo("No encontramos la prenda."); } },
  });
  const { id } = await (await subir(antes.api, await fotoJpg())).json();
  expect((await esperarEstado(antes.api, id, "error")).error).toBe("No encontramos la prenda.");
  await antes.apagar();

  const { api } = await levantarApi({ carpeta: antes.carpeta });

  expect((await listar(api))[0]?.error).toBe("No encontramos la prenda.");
});

test("un clóset creado antes de guardar mensajes de error se abre con sus prendas", async () => {
  const carpeta = await carpetaTemporal();
  const db = new DatabaseSync(join(carpeta, "oufit.db"));
  db.exec(`
    CREATE TABLE prendas (
      id TEXT PRIMARY KEY, dueno_id TEXT NOT NULL, creada_en TEXT NOT NULL,
      estado TEXT NOT NULL CHECK (estado IN ('procesando', 'lista', 'error')),
      foto_original TEXT NOT NULL, foto_catalogo TEXT
    ) STRICT;
    INSERT INTO prendas VALUES
      ('vieja', 'dueno-de-prueba', '2026-12-23T10:00:00.000Z', 'error', 'vieja/original.jpeg', NULL);
  `);
  db.close();

  const { api } = await levantarApi({ carpeta });

  const [vieja] = await listar(api);
  expect(vieja?.id).toBe("vieja");
  expect(vieja?.error).toBe("No pudimos preparar la foto de catálogo. Tu foto original está guardada.");
});

test("un clóset creado antes de las etiquetas se abre con sus prendas y se puede etiquetar", async () => {
  const carpeta = await carpetaTemporal();
  const db = new DatabaseSync(join(carpeta, "oufit.db"));
  db.exec(`
    CREATE TABLE prendas (
      id TEXT PRIMARY KEY, dueno_id TEXT NOT NULL, creada_en TEXT NOT NULL,
      estado TEXT NOT NULL CHECK (estado IN ('procesando', 'lista', 'error')),
      foto_original TEXT NOT NULL, foto_catalogo TEXT,
      error TEXT, intentos INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE INDEX prendas_por_dueno ON prendas (dueno_id, creada_en);
    INSERT INTO prendas VALUES (
      'vieja', 'dueno-de-prueba', '2026-12-23T10:00:00.000Z', 'lista',
      'vieja/original.jpeg', 'vieja/catalogo.webp', NULL, 1
    );
  `);
  db.close();

  const { api } = await levantarApi({ carpeta });

  const [vieja] = await listar(api);
  expect(vieja).toEqual({
    id: "vieja",
    creadaEn: "2026-12-23T10:00:00.000Z",
    estado: "lista",
    etiquetando: false,
    sePuedeCompletar: false,
    oufits: 0,
    error: null,
    fotos: {
      original: "/api/prendas/vieja/fotos/original",
      catalogo: "/api/prendas/vieja/fotos/catalogo",
    },
    miniaturas: {
      original: "/api/prendas/vieja/fotos/original?miniatura=1",
      catalogo: "/api/prendas/vieja/fotos/catalogo?miniatura=1",
    },
    etiquetas: {
      tipo: null, clase: null, color: null, estampado: null, estilo: null, temporadas: null,
    },
  });
  await corregir(api, "vieja", { tipo: "calzado" });
  expect((await listar(api))[0]?.etiquetas.tipo).toEqual({ valor: "calzado", origen: "dueno" });
});

test("un clóset creado antes de separar las sugerencias se abre igual y no envía sus prendas a la IA", async () => {
  const carpeta = await carpetaTemporal();
  const db = new DatabaseSync(join(carpeta, "oufit.db"));
  db.exec(`
    CREATE TABLE prendas (
      id TEXT PRIMARY KEY, dueno_id TEXT NOT NULL, creada_en TEXT NOT NULL,
      estado TEXT NOT NULL CHECK (estado IN ('procesando', 'lista', 'error')),
      foto_original TEXT NOT NULL, foto_catalogo TEXT,
      error TEXT, intentos INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE INDEX prendas_por_dueno ON prendas (dueno_id, creada_en);
    CREATE TABLE etiquetas (
      prenda_id TEXT NOT NULL REFERENCES prendas (id) ON DELETE CASCADE,
      campo TEXT NOT NULL, valor TEXT NOT NULL,
      origen TEXT NOT NULL CHECK (origen IN ('dueno', 'ia')),
      PRIMARY KEY (prenda_id, campo, valor)
    ) STRICT;
    INSERT INTO prendas VALUES (
      'vieja', 'dueno-de-prueba', '2026-12-23T10:00:00.000Z', 'lista',
      'vieja/original-a.jpeg', 'vieja/catalogo-b.jpeg', NULL, 1
    );
    INSERT INTO etiquetas VALUES ('vieja', 'tipo', 'calzado', 'dueno');
  `);
  db.close();
  await mkdir(join(carpeta, "fotos", "vieja"), { recursive: true });
  const foto = await fotoJpg();
  for (const nombre of ["original-a", "catalogo-b"])
    await writeFile(join(carpeta, "fotos", "vieja", `${nombre}.jpeg`), foto);
  let enviadas = 0;

  const { api } = await levantarApi({
    carpeta,
    etiquetador: { sugerir: async () => (enviadas++, { tipo: "abrigo", color: "negro" }) },
  });
  // Al terminar otra prenda, la vieja ya habría pasado por la cola.
  const { id } = await (await subir(api, foto)).json();
  await esperarSugerencias(api, id);

  expect(enviadas).toBe(1);
  const vieja = (await listar(api)).find((p) => p.id === "vieja")!;
  expect(vieja).toMatchObject({ estado: "lista", etiquetando: false });
  expect(vieja.etiquetas).toMatchObject({ tipo: { valor: "calzado", origen: "dueno" }, color: null });
  for (const url of [vieja.fotos.original, vieja.fotos.catalogo!])
    expect(new Uint8Array(await (await pedir(api, url)).arrayBuffer())).toEqual(foto);

  // Si el dueño la vuelve a procesar, sí las recibe.
  await reprocesar(api, "vieja");
  expect((await esperarSugerencias(api, "vieja")).etiquetas).toMatchObject({
    tipo: { valor: "calzado", origen: "dueno" },
    color: { valor: "negro", origen: "ia" },
  });
});

test("un clóset de la v1 conserva sus prendas y etiquetas, y no envía ninguna foto a la IA", async () => {
  const carpeta = await carpetaTemporal();
  const db = new DatabaseSync(join(carpeta, "oufit.db"));
  db.exec(`
    CREATE TABLE prendas (
      id TEXT PRIMARY KEY, dueno_id TEXT NOT NULL, creada_en TEXT NOT NULL,
      estado TEXT NOT NULL CHECK (estado IN ('procesando', 'lista', 'error')),
      foto_original TEXT NOT NULL, foto_catalogo TEXT,
      error TEXT, intentos INTEGER NOT NULL DEFAULT 0, por_etiquetar INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE INDEX prendas_por_dueno ON prendas (dueno_id, creada_en);
    CREATE TABLE etiquetas (
      prenda_id TEXT NOT NULL REFERENCES prendas (id) ON DELETE CASCADE,
      campo TEXT NOT NULL, valor TEXT NOT NULL,
      origen TEXT NOT NULL CHECK (origen IN ('dueno', 'ia')),
      PRIMARY KEY (prenda_id, campo, valor)
    ) STRICT;
    INSERT INTO prendas VALUES
      ('completa', 'dueno-de-prueba', '2026-12-24T10:00:00.000Z', 'lista',
       'completa/original-a.jpeg', 'completa/catalogo-b.jpeg', NULL, 1, 0),
      ('a-medias', 'dueno-de-prueba', '2026-12-23T10:00:00.000Z', 'lista',
       'a-medias/original-a.jpeg', 'a-medias/catalogo-b.jpeg', NULL, 1, 0);
    INSERT INTO etiquetas VALUES
      ('completa', 'tipo', 'superior', 'ia'), ('completa', 'color', 'negro', 'dueno'),
      ('completa', 'estilo', 'casual', 'ia'),
      ('completa', 'temporadas', 'otoño', 'dueno'), ('completa', 'temporadas', 'invierno', 'dueno'),
      ('a-medias', 'tipo', 'abrigo', 'dueno'), ('a-medias', 'temporadas', '', 'dueno');
  `);
  db.close();
  const foto = await fotoJpg();
  for (const id of ["completa", "a-medias"]) {
    await mkdir(join(carpeta, "fotos", id), { recursive: true });
    for (const nombre of ["original-a", "catalogo-b"])
      await writeFile(join(carpeta, "fotos", id, `${nombre}.jpeg`), foto);
  }
  let enviadas = 0;

  const { api } = await levantarApi({
    carpeta, etiquetador: { sugerir: async () => (enviadas++, null) },
  });
  const viejas = await listar(api);
  // Al terminar otra prenda, las viejas ya habrían pasado por la cola.
  const { id } = await (await subir(api, foto)).json();
  await esperarSugerencias(api, id);

  expect(enviadas).toBe(1);
  expect((await listar(api)).slice(1)).toEqual(viejas);
  expect(viejas.map((p) => [p.id, p.estado, p.etiquetando, p.etiquetas])).toEqual([
    ["completa", "lista", false, {
      tipo: { valor: "superior", origen: "ia" },
      clase: null,
      color: { valor: "negro", origen: "dueno" },
      estampado: null,
      estilo: { valor: "casual", origen: "ia" },
      temporadas: { valor: ["otoño", "invierno"], origen: "dueno" },
    }],
    ["a-medias", "lista", false, {
      tipo: { valor: "abrigo", origen: "dueno" },
      clase: null, color: null, estampado: null, estilo: null, temporadas: null,
    }],
  ]);
  for (const { fotos } of viejas)
    for (const url of [fotos.original, fotos.catalogo!])
      expect(new Uint8Array(await (await pedir(api, url)).arrayBuffer())).toEqual(foto);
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
