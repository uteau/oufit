import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, vi } from "vitest";
import { FalloDelEstilista, type Estilista } from "@/closet/estilista";
import type { CambiosDeEtiquetas } from "@/closet/etiquetas";
import { FalloDelFotografo } from "@/closet/fotografo";
import { borrar, carpetaTemporal, corregir, esperarOufit, esperarSugerencias, fotoGif, fotoJpg, levantarApi, listar, pedir,
  prendaCon, recrear, reemplazar, subir, subirInspo, verOufit, verOufits } from "./ayudas";

type AComparar = Parameters<Estilista["comparar"]>[0];

/** Ve esas piezas en cualquier inspo y, para cada una, elige según `elegir`: la primera ofrecida. */
function estilistaQueVe(
  piezas: Awaited<ReturnType<Estilista["describir"]>>,
  elegir: (comparacion: AComparar) => ReturnType<Estilista["comparar"]> = async ({ piezas: vistas }) =>
    vistas.map(({ candidatas }, pieza) => ({ pieza, prenda: candidatas[0]! })),
) {
  const comparaciones: AComparar[] = [];
  const estilista: Estilista = {
    disponible: true,
    describir: async () => piezas,
    comparar: async (comparacion) => (comparaciones.push(comparacion), elegir(comparacion)),
  };
  return { estilista, comparaciones };
}

const BLAZER = { tipo: "abrigo", clase: "blazer", color: "negro", estampado: "liso" };

test("subir una inspo responde de inmediato y después entrega un oufit con prendas y huecos", async () => {
  const pausa = Promise.withResolvers<void>();
  const { estilista } = estilistaQueVe([
    { tipo: "calzado", clase: "botas", color: "marrón", estampado: "liso" }, BLAZER,
  ]);
  const { api } = await levantarApi({
    estilista: { ...estilista, describir: async (inspo) => (await pausa.promise, estilista.describir(inspo)) },
  });
  const chaqueta = await prendaCon(api, { tipo: "abrigo", clase: "chaqueta", color: "negro", estampado: "liso" });

  const respuesta = await subirInspo(api, await fotoJpg());

  expect(respuesta.status).toBe(201);
  const creado = await respuesta.json();
  expect(creado).toMatchObject({ estado: "recreando", error: null, piezas: [] });
  pausa.resolve();
  const oufit = await esperarOufit(api, creado.id);
  expect(oufit).toMatchObject({
    id: creado.id,
    estado: "listo",
    error: null,
    piezas: [
      { vista: BLAZER, prenda: { id: chaqueta }, diferencia: "chaqueta en vez de blazer", hueco: null },
      { prenda: null, diferencia: null, hueco: { motivo: "sin_parecidas", texto: "Te faltan unas botas marrones" } },
    ],
  });
  const inspo = await pedir(api, oufit.inspo);
  expect(inspo.headers.get("content-type")).toBe("image/jpeg");
  expect(new Uint8Array(await inspo.arrayBuffer())).toEqual(await fotoJpg());
});

const POLERA = { tipo: "superior", clase: "polera", color: "blanco", estampado: "liso" };
const ninguna: Estilista["comparar"] = async () => [];

test.each<[string, string, string[], string[]]>([
  ["pantalón", "inferior", ["pantalón", "jean"], ["short", "falda", "calza"]],
  ["jean", "inferior", ["jean", "pantalón"], ["short"]],
  ["short", "inferior", ["short"], ["pantalón", "jean"]],
  ["zapatos", "calzado", ["zapatos", "botas"], ["zapatillas", "tacos"]],
  ["blazer", "abrigo", ["blazer", "chaqueta"], ["cortavientos", "abrigo"]],
  ["cortavientos", "abrigo", ["cortavientos", "chaqueta"], ["blazer", "impermeable"]],
  ["impermeable", "abrigo", ["impermeable", "abrigo"], ["chaqueta"]],
  ["blusa", "superior", ["blusa", "camisa"], ["polera"]],
  ["polera", "superior", ["polera", "polo", "top"], ["camisa", "polerón"]],
  ["top", "superior", ["top", "polera"], ["polo"]],
])("para %s solo se ofrecen esa clase y sus equivalentes", async (clase, tipo, sirven, noSirven) => {
  const { estilista, comparaciones } = estilistaQueVe([{ tipo, clase, color: "negro" }], ninguna);
  const { api } = await levantarApi({ estilista });
  const ids = new Map<string, string>();
  for (const una of [...noSirven, ...sirven])
    ids.set(una, await prendaCon(api, { tipo, clase: una } as CambiosDeEtiquetas));

  await recrear(api);

  expect(comparaciones[0]!.piezas[0]!.candidatas.toSorted()).toEqual(
    sirven.map((una) => ids.get(una)!).toSorted(),
  );
});

test("se ofrecen hasta seis prendas: primero las que coinciden y al final las que no tienen clase", async () => {
  const { estilista, comparaciones } = estilistaQueVe([POLERA], ninguna);
  const { api } = await levantarApi({ estilista });
  const sinClase = await prendaCon(api, { tipo: "superior", color: "blanco", estampado: "liso" });
  const otraSinClase = await prendaCon(api, { tipo: "superior", color: "rojo" });
  const roja = await prendaCon(api, { tipo: "superior", clase: "polera", color: "rojo", estampado: "liso" });
  const rojaDeRayas = await prendaCon(api, { tipo: "superior", clase: "polera", color: "rojo", estampado: "rayas" });
  const blancaDeRayas = await prendaCon(api, { tipo: "superior", clase: "polera", color: "blanco", estampado: "rayas" });
  const blanca = await prendaCon(api, { tipo: "superior", clase: "polera", color: "blanco", estampado: "liso" });
  const poloBlanco = await prendaCon(api, { tipo: "superior", clase: "polo", color: "blanco", estampado: "liso" });
  await prendaCon(api, { tipo: "inferior", color: "blanco" });

  await recrear(api);

  const [{ piezas, fotos }] = comparaciones as [AComparar];
  expect(piezas).toEqual([
    { vista: POLERA, posicion: 0, candidatas: [blanca, poloBlanco, blancaDeRayas, roja, rojaDeRayas, sinClase] },
  ]);
  expect([...fotos.keys()]).not.toContain(otraSinClase);
});

test("solo participan prendas con foto de catálogo y tipo, y se dice cuántas quedaron fuera", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  let fallar = false;
  const { estilista, comparaciones } = estilistaQueVe([BLAZER]);
  const { api } = await levantarApi({
    estilista,
    fotografo: {
      fotografiar: async (foto) => {
        if (fallar) throw new FalloDelFotografo("Sin foto.");
        return foto;
      },
    },
  });
  const buena = await prendaCon(api, { tipo: "abrigo" });
  for (let i = 0; i < 2; i++)
    await esperarSugerencias(api, (await (await subir(api, await fotoJpg())).json()).id);
  fallar = true;
  const { id: sinFoto } = await (await subir(api, await fotoJpg())).json();
  await vi.waitFor(async () => expect((await listar(api))[0]!.estado).toBe("error"));
  await corregir(api, sinFoto, { tipo: "abrigo" });

  const oufit = await recrear(api);

  expect(oufit.fuera).toEqual({ sinFoto: 1, sinTipo: 2 });
  expect(comparaciones[0]!.piezas[0]!.candidatas).toEqual([buena]);
});

test("las piezas principales van primero y los accesorios al final", async () => {
  const tipos = ["accesorio", "calzado", "inferior", "vestido", "superior", "abrigo"];
  const { estilista } = estilistaQueVe(tipos.map((tipo) => ({ tipo })));
  const { api } = await levantarApi({ estilista });
  expect((await recrear(api)).piezas.map(({ vista }) => vista.tipo)).toEqual([
    "abrigo", "superior", "vestido", "inferior", "calzado", "accesorio",
  ]);
});

test("una prenda no se repite, y no se acepta una que no se ofreció para esa pieza", async () => {
  const ids: Record<string, string> = {};
  const { estilista } = estilistaQueVe(
    [POLERA, POLERA, { tipo: "inferior", clase: "pantalón" }, { tipo: "calzado", clase: "botas" }],
    async () => [
      { pieza: 0, prenda: ids.polera! },
      { pieza: 1, prenda: ids.polera! },
      { pieza: 2, prenda: ids.short! },
      { pieza: 3, prenda: "inventada" },
      { pieza: 9, prenda: ids.botas! },
    ],
  );
  const { api } = await levantarApi({ estilista });
  ids.polera = await prendaCon(api, { tipo: "superior", clase: "polera" });
  ids.short = await prendaCon(api, { tipo: "inferior", clase: "short" });
  await prendaCon(api, { tipo: "inferior", clase: "jean" });
  ids.botas = await prendaCon(api, { tipo: "calzado", clase: "botas" });

  const { estado, piezas } = await recrear(api);

  expect(estado).toBe("listo");
  expect(piezas.map(({ prenda }) => prenda?.id ?? null)).toEqual([ids.polera, null, null, null]);
});

test("de lo que se ve en la inspo solo se usa lo que está en las listas", async () => {
  const { estilista } = estilistaQueVe([
    { tipo: "peluca", clase: "polera" },
    { tipo: "superior", clase: "jean", color: "fucsia", estampado: ["liso"] },
  ]);
  const { api } = await levantarApi({ estilista });
  expect((await recrear(api)).piezas).toMatchObject([
    { vista: { tipo: "superior", clase: null, color: null, estampado: null }, hueco: { texto: "Te falta una prenda superior" } },
  ]);
});

test("sin candidatas, también con el clóset vacío, no se comparan fotos y todo son huecos", async () => {
  const { estilista, comparaciones } = estilistaQueVe([
    { ...BLAZER, color: "gris" },
    { tipo: "superior", clase: "camisa", color: "blanco", estampado: "rayas" },
    { tipo: "calzado", clase: "zapatos", color: "marrón" },
    { tipo: "calzado", color: "negro" },
    { tipo: "accesorio", clase: "joyería", color: "amarillo" },
    { tipo: "accesorio", clase: "gafas", color: "rosa", estampado: "otro" },
  ]);
  const { api } = await levantarApi({ estilista });

  const vacio = await recrear(api);
  await prendaCon(api, { tipo: "vestido", clase: "vestido" });
  const conOtraRopa = await recrear(api);

  for (const { estado, piezas } of [vacio, conOtraRopa]) {
    expect(estado).toBe("listo");
    expect(piezas.map(({ hueco }) => hueco?.texto)).toEqual([
      "Te falta un blazer gris",
      "Te falta una camisa blanca de rayas",
      "Te faltan unos zapatos marrones",
      "Te falta calzado negro",
      "Te falta joyería amarilla",
      "Te faltan unas gafas rosa con estampado",
    ]);
  }
  expect(comparaciones).toEqual([]);
});

test.each<[string, CambiosDeEtiquetas, string | null]>([
  ["igual", { clase: "blazer", color: "negro", estampado: "liso" }, null],
  ["con lo que no se sabe", {}, null],
  ["de otro color", { clase: "blazer", color: "azul" }, "azul en vez de negro"],
  ["distinta en todo", { clase: "chaqueta", color: "gris", estampado: "otro" },
    "chaqueta en vez de blazer, gris en vez de negro, otro estampado en vez de liso"],
])("la diferencia de una prenda %s se redacta con sus etiquetas de ahora", async (_, etiquetas, diferencia) => {
  const { estilista } = estilistaQueVe([BLAZER]);
  const { api } = await levantarApi({ estilista });
  const id = await prendaCon(api, { tipo: "abrigo", ...etiquetas });

  const oufit = await recrear(api);
  expect(oufit.piezas[0]).toMatchObject({ prenda: { id }, diferencia });

  await corregir(api, id, { clase: "chaqueta", color: "negro", estampado: "liso" });
  expect((await verOufit(api, oufit.id)).piezas[0]!.diferencia).toBe("chaqueta en vez de blazer");
});

test("si no se reconoce ropa, el oufit queda en error y sugiere otra foto", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { estilista, comparaciones } = estilistaQueVe([{ tipo: "desconocido" }]);
  const { api } = await levantarApi({ estilista });
  expect(await recrear(api)).toMatchObject({
    estado: "error",
    error: "No reconocimos ropa en esta foto. Prueba con otra donde el conjunto se vea mejor.",
    piezas: [],
  });
  expect(comparaciones).toEqual([]);
});

test.each<[string, Partial<Estilista>, string]>([
  ["describir", { describir: async () => { throw new FalloDelEstilista("Gemini duerme."); } },
    "No pudimos leer tu inspo. Gemini duerme."],
  ["comparar", { comparar: async () => { throw new FalloDelEstilista("Gemini duerme."); } },
    "Leímos tu inspo, pero no pudimos compararla con tus prendas. Gemini duerme."],
  ["describir sin explicación", { describir: async () => { throw new Error("secreto"); } },
    "No pudimos recrear esta inspo. Prueba de nuevo."],
])("si falla al %s, el oufit queda en error con un mensaje claro", async (_, falla, mensaje) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { estilista } = estilistaQueVe([BLAZER]);
  const { api } = await levantarApi({ estilista: { ...estilista, ...falla } });
  await prendaCon(api, { tipo: "abrigo" });
  const oufit = await recrear(api);
  expect(oufit).toMatchObject({ estado: "error", error: mensaje });
  expect((await pedir(api, oufit.inspo)).status).toBe(200);
});

test("una inspo no admitida recibe los mismos mensajes que una prenda y no borra el oufit que había", async () => {
  const { estilista } = estilistaQueVe([BLAZER]);
  const { api } = await levantarApi({ estilista });
  const oufit = await recrear(api);
  const pesada = new Uint8Array(20 * 1024 * 1024 + 1);

  for (const [foto, estado] of [[await fotoGif(), 415], [pesada, 413]] as const) {
    const respuesta = await subirInspo(api, foto);
    expect(respuesta.status).toBe(estado);
    expect(await respuesta.json()).toEqual(await (await subir(api, foto)).json());
  }
  expect((await verOufits(api)).sinGuardar).toEqual(oufit);
});

test("sin key no se puede recrear y se explica, y las prendas siguen igual", async () => {
  const { api } = await levantarApi();
  expect(await verOufits(api)).toEqual({ sePuedeRecrear: false, sinGuardar: null });
  const respuesta = await subirInspo(api, await fotoJpg());
  expect(respuesta.status).toBe(503);
  expect((await respuesta.json()).error).toContain("necesita una key de Gemini");
  await prendaCon(api, { tipo: "abrigo" });
});

/** Se detiene al comparar hasta que se le diga. */
function comparacionEnPausa(piezas = [BLAZER, POLERA]) {
  const inicio = Promise.withResolvers<void>();
  const pausa = Promise.withResolvers<void>();
  const { estilista, comparaciones } = estilistaQueVe(piezas, async ({ piezas: vistas }) => {
    inicio.resolve();
    await pausa.promise;
    return vistas.map(({ candidatas }, pieza) => ({ pieza, prenda: candidatas[0]! }));
  });
  return { estilista, comparaciones, inicio: inicio.promise, seguir: pausa.resolve };
}

test("borrar o cambiar prendas mientras se recrea no rompe el oufit", async () => {
  const { estilista, inicio, seguir } = comparacionEnPausa([BLAZER, POLERA, { tipo: "calzado", clase: "botas", color: "negro", estampado: "liso" }]);
  const { api } = await levantarApi({ estilista });
  const abrigo = await prendaCon(api, { tipo: "abrigo" });
  const superior = await prendaCon(api, { tipo: "superior" });
  const botas = await prendaCon(api, { tipo: "calzado", clase: "botas" });
  const { id } = await (await subirInspo(api, await fotoJpg())).json();
  await inicio;

  await borrar(api, abrigo);
  // Deja de ser del tipo que se buscaba.
  await corregir(api, superior, { tipo: "vestido" });
  await reemplazar(api, botas, await fotoJpg());
  seguir();

  expect(await esperarOufit(api, id)).toMatchObject({
    estado: "listo",
    piezas: [
      { prenda: null, hueco: { motivo: "borrada", texto: "Borraste esta prenda" } },
      { prenda: null, hueco: { motivo: "sin_parecidas" } },
      { prenda: { id: botas }, hueco: null },
    ],
  });
});

test("borrar una prenda de un oufit terminado deja un hueco que lo dice", async () => {
  const { estilista } = estilistaQueVe([BLAZER]);
  const { api } = await levantarApi({ estilista });
  const abrigo = await prendaCon(api, { tipo: "abrigo" });
  const { id } = await recrear(api);
  await borrar(api, abrigo);
  expect((await verOufit(api, id)).piezas).toMatchObject([
    { vista: BLAZER, prenda: null, hueco: { motivo: "borrada" } },
  ]);
});

const inspos = (carpeta: string) => readdir(join(carpeta, "inspos"));

test("empezar otra recreación borra el oufit sin guardar y su inspo, aunque no hubiera terminado", async () => {
  const { estilista, inicio, seguir } = comparacionEnPausa();
  const { api, carpeta } = await levantarApi({ estilista });
  await prendaCon(api, { tipo: "abrigo" });
  const primero = await (await subirInspo(api, await fotoJpg())).json();
  await inicio;

  // Dos dispositivos a la vez: solo queda la última en guardarse.
  const nuevos = await Promise.all(
    [0, 1].map(async () => (await subirInspo(api, await fotoJpg())).json()),
  );
  seguir();
  const queda = (await verOufits(api)).sinGuardar!;
  const oufit = await esperarOufit(api, queda.id);

  expect(oufit.estado).toBe("listo");
  const borrados = [primero, ...nuevos].filter(({ id }) => id !== queda.id);
  expect(borrados).toHaveLength(2);
  for (const { id, inspo } of borrados)
    for (const ruta of [`/api/oufits/${id}`, inspo]) expect((await pedir(api, ruta)).status).toBe(404);
  expect((await verOufits(api)).sinGuardar).toEqual(oufit);
  expect(await inspos(carpeta)).toHaveLength(1);
});

test("si la recreación se abandona antes de comparar, no se gasta la segunda petición", async () => {
  const pausa = Promise.withResolvers<void>();
  const { estilista, comparaciones } = estilistaQueVe([BLAZER]);
  let veces = 0;
  const { api } = await levantarApi({
    estilista: {
      ...estilista,
      describir: async (inspo) => (veces++ === 0 && (await pausa.promise), estilista.describir(inspo)),
    },
  });
  await prendaCon(api, { tipo: "abrigo" });
  await subirInspo(api, await fotoJpg());
  await recrear(api);
  pausa.resolve();
  await new Promise((r) => setTimeout(r, 50));
  expect(comparaciones).toHaveLength(1);
});

test("volver a abrir la app borra el oufit sin guardar y su inspo, terminado o a medias", async () => {
  const antes = await levantarApi({ estilista: estilistaQueVe([BLAZER]).estilista });
  const { id: terminado } = await recrear(antes.api);
  await antes.apagar();
  const { estilista, inicio, seguir } = comparacionEnPausa();
  const despues = await levantarApi({ carpeta: antes.carpeta, estilista });
  expect((await pedir(despues.api, `/api/oufits/${terminado}`)).status).toBe(404);
  expect(await inspos(antes.carpeta)).toEqual([]);

  const abrigo = await prendaCon(despues.api, { tipo: "abrigo" });
  await subirInspo(despues.api, await fotoJpg());
  await inicio;
  await despues.apagar();
  seguir();

  const { api } = await levantarApi({ carpeta: antes.carpeta });
  expect((await verOufits(api)).sinGuardar).toBeNull();
  expect(await inspos(antes.carpeta)).toEqual([]);
  expect((await listar(api)).map((p) => p.id)).toEqual([abrigo]);
});

test("no se usan ni se devuelven prendas u oufits de otro dueño", async () => {
  const carpeta = await carpetaTemporal();
  const ana = await levantarApi({ carpeta, duenoId: "ana", estilista: estilistaQueVe([BLAZER]).estilista });
  await prendaCon(ana.api, { tipo: "abrigo", clase: "blazer" });
  const oufitDeAna = await recrear(ana.api);
  const { estilista, comparaciones } = estilistaQueVe([BLAZER]);
  const { api } = await levantarApi({ carpeta, duenoId: "luz", estilista });

  for (const ruta of [`/api/oufits/${oufitDeAna.id}`, oufitDeAna.inspo])
    expect((await pedir(api, ruta)).status).toBe(404);
  expect((await verOufits(api)).sinGuardar).toBeNull();
  const oufit = await recrear(api);

  expect(oufit.piezas).toMatchObject([{ prenda: null, hueco: { motivo: "sin_parecidas" } }]);
  expect(oufit.fuera).toEqual({ sinFoto: 0, sinTipo: 0 });
  expect(comparaciones).toEqual([]);
  expect((await verOufits(ana.api)).sinGuardar).toEqual(oufitDeAna);
});

test("un clóset creado antes de los oufits se abre con todo y puede recrear", async () => {
  const antes = await levantarApi();
  const id = await prendaCon(antes.api, { tipo: "abrigo", clase: "blazer", color: "negro" });
  const prendas = await listar(antes.api);
  await antes.apagar();
  // Como la dejó la versión anterior: solo con las tablas `prendas` y `etiquetas`.
  const db = new DatabaseSync(join(antes.carpeta, "oufit.db"));
  db.exec("DROP TABLE candidatas; DROP TABLE piezas; DROP TABLE oufits;");
  expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).toEqual([
    { name: "prendas" }, { name: "etiquetas" },
  ]);
  db.close();

  const { api } = await levantarApi({
    carpeta: antes.carpeta, estilista: estilistaQueVe([BLAZER]).estilista,
  });

  expect(await listar(api)).toEqual(prendas);
  expect((await recrear(api)).piezas).toMatchObject([{ prenda: { id }, diferencia: null }]);
});
