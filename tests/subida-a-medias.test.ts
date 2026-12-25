import { chmod, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, test, vi } from "vitest";
import {
  borrar, borrarOufit, carpetaTemporal, completar, esperarEstado, esperarSugerencias, estilistaQueVe,
  fotoJpg, inspos, levantarApi, listar, pedir, prendaCon, recrear, recrearYGuardar, reprocesar, subir,
  subirInspo, verOufits,
} from "./ayudas";

type Escribir = (ruta: string, bytes: Uint8Array) => Promise<void>;

/** El disco de verdad, salvo cuando una prueba lo detiene o lo llena a mitad de una foto. */
const disco = vi.hoisted(() => ({
  aMitad: null as null | (() => Promise<void>),
  antesDeLeer: null as null | (() => Promise<unknown>),
  trasBorrar: null as null | (() => Promise<void>),
}));
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  const writeFile: Escribir = async (ruta, bytes) => {
    if (!disco.aMitad) return real.writeFile(ruta, bytes);
    await real.writeFile(ruta, bytes.subarray(0, bytes.length / 2));
    await disco.aMitad();
    await real.writeFile(ruta, bytes);
  };
  const readFile = async (ruta: string) => {
    const antes = disco.antesDeLeer;
    disco.antesDeLeer = null;
    await antes?.();
    return real.readFile(ruta);
  };
  const rm: typeof real.rm = async (ruta, opciones) => {
    await real.rm(ruta, opciones);
    await disco.trasBorrar?.();
  };
  return { ...real, writeFile, readFile, rm };
});
afterEach(() => {
  disco.aMitad = null;
  disco.antesDeLeer = null;
  disco.trasBorrar = null;
  vi.restoreAllMocks();
});

/** Detiene la próxima foto a mitad de escribirla, hasta que se le diga. */
function detenerDisco() {
  const mitad = Promise.withResolvers<void>();
  const pausa = Promise.withResolvers<void>();
  disco.aMitad = () => (mitad.resolve(), pausa.promise);
  return { mitad: mitad.promise, seguir: pausa.resolve };
}

const sinEspacio = async () => {
  throw new Error("No queda espacio en el disco");
};

const callarErrores = () => vi.spyOn(console, "error").mockImplementation(() => {});

const BLAZER = { tipo: "abrigo", clase: "blazer", color: "negro", estampado: "liso" };

const fotos = (carpeta: string) => readdir(join(carpeta, "fotos"));

test("si la app se cierra a mitad de subir una prenda, al abrirla no queda ni la prenda ni su archivo", async () => {
  const antes = await levantarApi();
  const { id: queda } = await (await subir(antes.api, await fotoJpg())).json();
  await esperarEstado(antes.api, queda, "lista");
  const { mitad } = detenerDisco();
  // Nunca termina: la app se cerró sin aviso.
  void subir(antes.api, await fotoJpg());
  await mitad;
  await antes.apagar();
  expect(await fotos(antes.carpeta)).toHaveLength(2);

  const { api } = await levantarApi({ carpeta: antes.carpeta });

  expect((await listar(api)).map((p) => p.id)).toEqual([queda]);
  expect(await fotos(antes.carpeta)).toEqual([queda]);
});

test("si no se puede quitar una subida cortada, no se ve y se quita la próxima vez", async () => {
  callarErrores();
  const antes = await levantarApi();
  const { mitad } = detenerDisco();
  void subir(antes.api, await fotoJpg());
  await mitad;
  await antes.apagar();
  const [cortada] = await fotos(antes.carpeta);
  await chmod(join(antes.carpeta, "fotos", cortada!), 0o500);

  const sinPermiso = await levantarApi({ carpeta: antes.carpeta });
  expect(await listar(sinPermiso.api)).toEqual([]);
  expect(await fotos(antes.carpeta)).toEqual([cortada]);
  await sinPermiso.apagar();
  await chmod(join(antes.carpeta, "fotos", cortada!), 0o700);

  const { api } = await levantarApi({ carpeta: antes.carpeta });
  expect(await listar(api)).toEqual([]);
  expect(await fotos(antes.carpeta)).toEqual([]);
});

test("una prenda ya subida se conserva al abrir la app aunque falten sus fotos, terminada o no", async () => {
  callarErrores();
  const seCuelga = { fotografiar: () => new Promise<never>(() => {}) };
  const primera = await levantarApi();
  const lista = await prendaCon(primera.api, { tipo: "abrigo" });
  await primera.apagar();
  const segunda = await levantarApi({ carpeta: primera.carpeta, fotografo: seCuelga });
  const { id: sinProcesar } = await (await subir(segunda.api, await fotoJpg())).json();
  await segunda.apagar();
  await rm(join(primera.carpeta, "fotos"), { recursive: true });

  const { api } = await levantarApi({ carpeta: primera.carpeta });

  await esperarEstado(api, sinProcesar, "error");
  const prendas = await listar(api);
  expect(prendas.map((p) => p.id)).toEqual([sinProcesar, lista]);
  expect(prendas[1]!.etiquetas.tipo).toEqual({ valor: "abrigo", origen: "dueno" });
});

test("si falla la escritura de la foto, el dueño ve el error y no queda nada de la prenda", async () => {
  callarErrores();
  const { api, carpeta } = await levantarApi();
  disco.aMitad = sinEspacio;

  const respuesta = await subir(api, await fotoJpg());

  expect(respuesta.status).toBe(500);
  expect(await respuesta.json()).toEqual({ error: "Algo falló en oufit. Inténtalo de nuevo." });
  expect(await listar(api)).toEqual([]);
  expect(await fotos(carpeta)).toEqual([]);
  disco.aMitad = null;
  expect((await subir(api, await fotoJpg())).status).toBe(201);
});

test("mientras se escribe su foto, la prenda no se ve, no se cambia ni se procesa", async () => {
  let fotografiadas = 0;
  const { api, carpeta } = await levantarApi({
    fotografo: { fotografiar: async (foto) => (fotografiadas++, foto) },
    estilista: estilistaQueVe([BLAZER]).estilista,
  });
  const { mitad, seguir } = detenerDisco();
  const subida = subir(api, await fotoJpg());
  await mitad;
  disco.aMitad = null;
  const [id] = await fotos(carpeta);

  expect(await listar(api)).toEqual([]);
  for (const respuesta of [
    await pedir(api, `/api/prendas/${id}`),
    await pedir(api, `/api/prendas/${id}/fotos/original`),
    await reprocesar(api, id!),
    await borrar(api, id!),
  ])
    expect(respuesta.status).toBe(404);
  expect(await (await completar(api, [id])).json()).toEqual({ prendas: [] });
  expect((await recrear(api)).fuera).toEqual({ sinFoto: 0, sinTipo: 0 });
  expect(fotografiadas).toBe(0);

  seguir();
  const respuesta = await subida;
  expect(respuesta.status).toBe(201);
  expect(await respuesta.json()).toMatchObject({ id, estado: "procesando" });
  await esperarEstado(api, id!, "lista");
  expect(fotografiadas).toBe(1);
});

test("si la app se cierra a mitad de subir una inspo, o falla su escritura, no queda nada de ella", async () => {
  callarErrores();
  const { estilista } = estilistaQueVe([BLAZER]);
  const antes = await levantarApi({ estilista });
  disco.aMitad = sinEspacio;
  expect((await subirInspo(antes.api, await fotoJpg())).status).toBe(500);
  expect((await verOufits(antes.api)).sinGuardar).toBeNull();
  expect(await inspos(antes.carpeta)).toEqual([]);

  const { mitad } = detenerDisco();
  void subirInspo(antes.api, await fotoJpg());
  await mitad;
  await antes.apagar();
  expect(await inspos(antes.carpeta)).toHaveLength(1);

  const { api } = await levantarApi({ carpeta: antes.carpeta, estilista });
  expect((await verOufits(api)).sinGuardar).toBeNull();
  expect(await inspos(antes.carpeta)).toEqual([]);
});

test("una foto que se borra justo antes de leerla ya no está, sea de una prenda o una inspo", async () => {
  const { api } = await levantarApi({ estilista: estilistaQueVe([BLAZER]).estilista });
  const id = await prendaCon(api, { tipo: "abrigo" });
  const oufit = await recrearYGuardar(api);

  disco.antesDeLeer = () => borrar(api, id);
  expect((await pedir(api, `/api/prendas/${id}/fotos/original`)).status).toBe(404);
  disco.antesDeLeer = () => borrarOufit(api, oufit.id);
  expect((await pedir(api, oufit.inspo)).status).toBe(404);
});

test("una foto que se pide mientras se borra ya no está, sea de una prenda o una inspo", async () => {
  const { api } = await levantarApi({ estilista: estilistaQueVe([BLAZER]).estilista });
  const id = await prendaCon(api, { tipo: "abrigo" });
  const oufit = await recrearYGuardar(api);

  for (const [foto, borrarla] of [
    [`/api/prendas/${id}/fotos/original`, () => borrar(api, id)],
    [oufit.inspo, () => borrarOufit(api, oufit.id)],
  ] as const) {
    const borrado = Promise.withResolvers<void>();
    const pausa = Promise.withResolvers<void>();
    disco.trasBorrar = () => (borrado.resolve(), pausa.promise);
    const respuesta = borrarla();
    await borrado.promise;
    const pedida = pedir(api, foto);
    // Para que intente leerla cuando el archivo ya no está y su dueña sí.
    await new Promise((r) => setTimeout(r, 50));
    pausa.resolve();
    expect((await respuesta).status).toBe(204);
    expect((await pedida).status).toBe(404);
  }
});

test("si no se puede confirmar la subida, no queda nada de la prenda", async () => {
  callarErrores();
  const { api, carpeta } = await levantarApi();
  const db = new DatabaseSync(join(carpeta, "oufit.db"));
  db.exec(`
    CREATE TRIGGER sin_confirmar BEFORE UPDATE OF subiendo ON prendas
    BEGIN SELECT RAISE(ABORT, 'no se puede escribir'); END;
  `);
  db.close();

  expect((await subir(api, await fotoJpg())).status).toBe(500);

  expect(await listar(api)).toEqual([]);
  expect(await fotos(carpeta)).toEqual([]);
});

test("un clóset creado antes de marcar las subidas conserva todas sus prendas, también sin fotos", async () => {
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
      ('a-medias', 'dueno-de-prueba', '2026-12-25T10:00:00.000Z', 'procesando',
       'a-medias/original-a.jpeg', NULL, NULL, 1, 0),
      ('completa', 'dueno-de-prueba', '2026-12-24T10:00:00.000Z', 'lista',
       'completa/original-a.jpeg', 'completa/catalogo-b.jpeg', NULL, 1, 0),
      ('sin-fotos', 'dueno-de-prueba', '2026-12-23T10:00:00.000Z', 'lista',
       'sin-fotos/original-a.jpeg', 'sin-fotos/catalogo-b.jpeg', NULL, 1, 0);
    INSERT INTO etiquetas VALUES
      ('completa', 'tipo', 'abrigo', 'dueno'), ('sin-fotos', 'tipo', 'calzado', 'dueno');
  `);
  db.close();
  const foto = await fotoJpg();
  // La huérfana la dejó una versión anterior: no se borra nada solo por no reconocerlo.
  for (const archivo of [
    "a-medias/original-a", "completa/original-a", "completa/catalogo-b", "huerfana/original-a",
  ]) {
    await mkdir(join(carpeta, "fotos", archivo, ".."), { recursive: true });
    await writeFile(join(carpeta, "fotos", `${archivo}.jpeg`), foto);
  }

  const { api } = await levantarApi({ carpeta });

  await esperarSugerencias(api, "a-medias");
  expect((await listar(api)).map((p) => [p.id, p.estado, p.etiquetas.tipo?.valor])).toEqual([
    ["a-medias", "lista", undefined],
    ["completa", "lista", "abrigo"],
    ["sin-fotos", "lista", "calzado"],
  ]);
  for (const cual of ["original", "catalogo"])
    expect((await pedir(api, `/api/prendas/completa/fotos/${cual}`)).status).toBe(200);
  expect((await fotos(carpeta)).sort()).toEqual(["a-medias", "completa", "huerfana"]);
  expect((await subir(api, foto)).status).toBe(201);
});
