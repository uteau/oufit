import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { cambiarPieza, carpetaTemporal, corregir, esperarOufit, estilistaQueVe, fotoJpg, levantarApi, prendaCon, recrear, recrearYGuardar, subir, subirInspo,
  borrar, listar, pedir, verOpciones, verOufit, verOufits, type PrendaJson } from "./ayudas";

const BLAZER = { tipo: "abrigo", clase: "blazer", color: "negro", estampado: "liso" } as const;
const GAFAS = { tipo: "accesorio", clase: "gafas", color: "negro", estampado: "liso" } as const;

test("cambiar la prenda de una pieza recalcula la diferencia sin llamar a Gemini", async () => {
  const { estilista, comparaciones } = estilistaQueVe([BLAZER]);
  const { api } = await levantarApi({ estilista });
  const parecida = await prendaCon(api, BLAZER);
  const otra = await prendaCon(api, { tipo: "abrigo", clase: "cortavientos", color: "verde" });
  const oufit = await recrear(api);
  expect(oufit).toMatchObject({
    cambiadoAMano: false,
    piezas: [{ prenda: { id: parecida }, diferencia: null }],
  });

  const respuesta = await cambiarPieza(api, oufit.id, 0, otra);

  expect(respuesta.status).toBe(200);
  const cambiado = await respuesta.json();
  expect(cambiado).toMatchObject({
    cambiadoAMano: true,
    piezas: [
      { prenda: { id: otra }, diferencia: "cortavientos en vez de blazer, verde en vez de negro", hueco: null },
    ],
  });
  expect(await verOufit(api, oufit.id)).toEqual(cambiado);
  expect(comparaciones).toHaveLength(1);

  await corregir(api, otra, { color: "negro" });
  expect((await verOufit(api, oufit.id)).piezas[0]!.diferencia).toBe("cortavientos en vez de blazer");
});

test("quitar una prenda deja un hueco que lo dice, y se puede volver a llenar", async () => {
  const { api } = await levantarApi({ estilista: estilistaQueVe([BLAZER]).estilista });
  const id = await prendaCon(api, BLAZER);
  const oufit = await recrear(api);
  const [pieza] = oufit.piezas;

  // Dos veces: un doble toque no cambia nada más.
  for (let i = 0; i < 2; i++) {
    const respuesta = await cambiarPieza(api, oufit.id, 0, null);
    expect(respuesta.status).toBe(200);
    expect(await respuesta.json()).toMatchObject({
      cambiadoAMano: true,
      piezas: [{ vista: BLAZER, prenda: null, diferencia: null, hueco: { motivo: "quitada", texto: "Quitaste esta prenda" } }],
    });
  }

  await cambiarPieza(api, oufit.id, 0, id);
  expect((await verOufit(api, oufit.id)).piezas).toEqual([pieza]);
});

test("quitar lo que ya es un hueco no cambia su motivo ni cuenta como un cambio", async () => {
  const { api } = await levantarApi({ estilista: estilistaQueVe([BLAZER]).estilista });
  const oufit = await recrear(api);
  expect(await (await cambiarPieza(api, oufit.id, 0, null)).json()).toEqual(oufit);
});

test("no se puede poner una prenda de otro tipo, repetida, de otro dueño o que no existe", async () => {
  const carpeta = await carpetaTemporal();
  const ana = await levantarApi({ carpeta, duenoId: "ana" });
  const deAna = await prendaCon(ana.api, GAFAS);
  const { api } = await levantarApi({ carpeta, estilista: estilistaQueVe([BLAZER, GAFAS, GAFAS]).estilista });
  const blazer = await prendaCon(api, BLAZER);
  const gafas = await prendaCon(api, GAFAS);
  const sinTipo = await prendaCon(api, { color: "negro" });
  const oufit = await recrear(api);
  expect(oufit.piezas).toMatchObject([{ prenda: { id: blazer } }, { prenda: { id: gafas } }, { prenda: null }]);

  for (const [prenda, mensaje] of [
    [blazer, "Aquí solo va una prenda de tipo accesorio. Elige otra."],
    [sinTipo, "Aquí solo va una prenda de tipo accesorio. Elige otra."],
    [gafas, "Esa prenda ya está en este oufit. Elige otra."],
    [deAna, "Esa prenda no está en tu clóset. Elige otra."],
    ["no-existe", "Esa prenda no está en tu clóset. Elige otra."],
    [undefined, "Falta decir qué prenda va ahí. Inténtalo de nuevo."],
    [7, "Falta decir qué prenda va ahí. Inténtalo de nuevo."],
  ] as const) {
    const respuesta = await cambiarPieza(api, oufit.id, 2, prenda);
    expect([respuesta.status, (await respuesta.json()).error]).toEqual([400, mensaje]);
  }
  expect((await cambiarPieza(api, oufit.id, 3, null)).status).toBe(404);
  expect((await cambiarPieza(api, "no-existe", 0, null)).status).toBe(404);
  expect((await cambiarPieza(ana.api, oufit.id, 0, null)).status).toBe(404);
  expect(await verOufit(api, oufit.id)).toEqual(oufit);
});

test("en un oufit guardado los cambios quedan al momento, también al reiniciar y sin key", async () => {
  const antes = await levantarApi({ estilista: estilistaQueVe([BLAZER, GAFAS]).estilista });
  await prendaCon(antes.api, BLAZER);
  await prendaCon(antes.api, GAFAS);
  const otra = await prendaCon(antes.api, { tipo: "abrigo", clase: "impermeable" });
  const { id } = await recrearYGuardar(antes.api);
  await cambiarPieza(antes.api, id, 0, otra);
  await antes.apagar();

  const { api } = await levantarApi({ carpeta: antes.carpeta });
  expect((await verOufits(api)).guardados).toMatchObject([
    { id, guardado: true, cambiadoAMano: true, piezas: [{ prenda: { id: otra } }, { hueco: null }] },
  ]);
  expect((await cambiarPieza(api, id, 1, null)).status).toBe(200);
  expect((await verOufits(api)).guardados[0]!.piezas[1]!.hueco!.motivo).toBe("quitada");
});

test("no se cambia un oufit que aún se recrea", async () => {
  const pausa = Promise.withResolvers<void>();
  const { estilista } = estilistaQueVe([BLAZER]);
  const { api } = await levantarApi({
    estilista: { ...estilista, describir: async (inspo) => (await pausa.promise, estilista.describir(inspo)) },
  });
  const { id } = await (await subirInspo(api, await fotoJpg())).json();
  const respuesta = await cambiarPieza(api, id, 0, null);
  expect([respuesta.status, (await respuesta.json()).error]).toEqual([409, "Este oufit aún no está listo para cambiarlo."]);
  pausa.resolve();
  expect((await esperarOufit(api, id)).estado).toBe("listo");
});

test("si después se corrige el tipo de una prenda, sigue en sus oufits", async () => {
  const { api } = await levantarApi({ estilista: estilistaQueVe([BLAZER]).estilista });
  const id = await prendaCon(api, BLAZER);
  const oufit = await recrearYGuardar(api);
  await corregir(api, id, { tipo: "superior" });
  const [pieza] = (await verOufit(api, oufit.id)).piezas;
  expect(pieza).toMatchObject({ prenda: { id, etiquetas: { tipo: { valor: "superior" } } }, hueco: null });
  expect((await cambiarPieza(api, oufit.id, 0, id)).status).toBe(200);
});

test("se ofrecen primero las preseleccionadas y después el resto de ese tipo", async () => {
  const carpeta = await carpetaTemporal();
  await prendaCon((await levantarApi({ carpeta, duenoId: "ana" })).api, BLAZER);
  const { estilista, comparaciones } = estilistaQueVe([BLAZER, GAFAS, { ...GAFAS, clase: "jockey" }]);
  const { api } = await levantarApi({ carpeta, estilista });
  const impermeable = await prendaCon(api, { tipo: "abrigo", clase: "impermeable" });
  const chaqueta = await prendaCon(api, { tipo: "abrigo", clase: "chaqueta" });
  const blazer = await prendaCon(api, BLAZER);
  const corregida = await prendaCon(api, BLAZER);
  const borrada = await prendaCon(api, BLAZER);
  await prendaCon(api, { tipo: "superior" });
  const gafas = await prendaCon(api, GAFAS);
  const { id } = await recrear(api);
  await corregir(api, corregida, { tipo: "superior" });
  await borrar(api, borrada);
  const nueva = await prendaCon(api, BLAZER);

  const opciones = async (pieza: number) => {
    const respuesta = await verOpciones(api, id, pieza);
    expect(respuesta.status).toBe(200);
    const { preseleccionadas, resto } = await respuesta.json();
    const ids = (prendas: PrendaJson[]) => prendas.map((prenda) => prenda.id);
    return { preseleccionadas: ids(preseleccionadas), resto: ids(resto) };
  };

  expect(await opciones(0)).toEqual({ preseleccionadas: [blazer, chaqueta], resto: [nueva, impermeable] });
  // La que ocupa la pieza sale; la que está en otra, no, porque no se puede repetir.
  expect(await opciones(1)).toEqual({ preseleccionadas: [gafas], resto: [] });
  expect(await opciones(2)).toEqual({ preseleccionadas: [], resto: [] });
  expect(comparaciones).toHaveLength(1);

  for (const [oufit, pieza] of [[id, 3], ["no-existe", 0]] as const)
    expect((await verOpciones(api, oufit, pieza)).status).toBe(404);
});

test("cada pieza dice qué se vio en la inspo, tenga prenda o no", async () => {
  const { api } = await levantarApi({
    estilista: estilistaQueVe([BLAZER, { tipo: "calzado", clase: "botas", color: "negro" }]).estilista,
  });
  await prendaCon(api, BLAZER);
  expect((await recrear(api)).piezas.map(({ enLaInspo }) => enLaInspo)).toEqual(["un blazer negro", "unas botas negras"]);
});

test("cada prenda dice en cuántos oufits guardados está", async () => {
  const { api } = await levantarApi({ estilista: estilistaQueVe([BLAZER]).estilista });
  const blazer = await prendaCon(api, BLAZER);
  const otra = await prendaCon(api, { tipo: "abrigo", clase: "impermeable" });
  const cuantos = async () => Object.fromEntries((await listar(api)).map(({ id, oufits }) => [id, oufits]));

  await recrearYGuardar(api);
  const segundo = await recrearYGuardar(api);
  // Uno sin guardar no cuenta: es temporal.
  await recrear(api);
  expect(await cuantos()).toEqual({ [blazer]: 2, [otra]: 0 });

  await cambiarPieza(api, segundo.id, 0, otra);
  expect(await cuantos()).toEqual({ [blazer]: 1, [otra]: 1 });
  expect((await (await pedir(api, `/api/prendas/${blazer}`)).json()).oufits).toBe(1);
});

test("borrar una prenda conserva sus oufits guardados con un hueco que se puede llenar", async () => {
  const { api } = await levantarApi({ estilista: estilistaQueVe([BLAZER, GAFAS]).estilista });
  const blazer = await prendaCon(api, BLAZER);
  await prendaCon(api, GAFAS);
  const oufits = [await recrearYGuardar(api), await recrearYGuardar(api)];
  // También si la había puesto el dueño.
  await cambiarPieza(api, oufits[0]!.id, 0, null);
  await cambiarPieza(api, oufits[0]!.id, 0, blazer);

  await borrar(api, blazer);

  const { guardados } = await verOufits(api);
  expect(guardados).toHaveLength(2);
  for (const oufit of guardados)
    expect(oufit.piezas).toMatchObject([
      { prenda: null, hueco: { motivo: "borrada", texto: "Borraste esta prenda" } },
      { prenda: { etiquetas: { clase: { valor: "gafas" } } } },
    ]);

  const { id } = (await (await subir(api, await fotoJpg())).json()) as PrendaJson;
  await corregir(api, id, { tipo: "abrigo" });
  expect((await cambiarPieza(api, oufits[0]!.id, 0, id)).status).toBe(200);
  expect((await verOufit(api, oufits[0]!.id)).piezas[0]).toMatchObject({ prenda: { id }, hueco: null });
});

test("los oufits guardados antes de poder cambiar prendas se conservan y se pueden cambiar", async () => {
  const antes = await levantarApi({ estilista: estilistaQueVe([BLAZER]).estilista });
  await prendaCon(antes.api, BLAZER);
  const oufit = await recrearYGuardar(antes.api);
  await antes.apagar();
  // Como la dejó la versión anterior.
  const db = new DatabaseSync(join(antes.carpeta, "oufit.db"));
  db.exec("DROP INDEX piezas_por_prenda; ALTER TABLE piezas DROP COLUMN a_mano;");
  db.close();

  const { api } = await levantarApi({ carpeta: antes.carpeta });

  expect((await verOufits(api)).guardados).toEqual([oufit]);
  expect((await cambiarPieza(api, oufit.id, 0, null)).status).toBe(200);
  expect((await verOufit(api, oufit.id)).cambiadoAMano).toBe(true);
});
