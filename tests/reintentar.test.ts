import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, expect, test, vi } from "vitest";
import { FalloDelEstilista, type Estilista } from "@/closet/estilista";
import type { CambiosDeEtiquetas } from "@/closet/etiquetas";
import { borrar, borrarOufit, cambiarPieza, carpetaTemporal, corregir, esperarOufit, estilistaQueVe, fotoJpg, guardar, inspos, levantarApi, prendaCon, recrear,
  recrearYGuardar, reintentar, subirInspo, verOufit, verOufits } from "./ayudas";

const BLAZER = { tipo: "abrigo", clase: "blazer", color: "negro", estampado: "liso" } as const;

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

/** Falla en las comparaciones que se le digan, contando desde la primera. */
function estilistaQueFalla(piezas: object[], cuando: (vez: number) => boolean = () => true) {
  let vez = 0;
  return estilistaQueVe(piezas, async ({ piezas: vistas }) => {
    if (cuando(++vez)) throw new FalloDelEstilista("Gemini duerme.");
    return vistas.map(({ candidatas }, pieza) => ({ pieza, prenda: candidatas[0]! }));
  });
}

test.each<[string, object, CambiosDeEtiquetas, boolean]>([
  ["de la misma clase y otro color", BLAZER, { clase: "blazer", color: "verde" }, true],
  ["de una clase equivalente y otro color", BLAZER, { clase: "chaqueta", color: "verde" }, true],
  ["sin clase, del mismo color", BLAZER, { color: "negro" }, true],
  ["sin clase y de otro color", BLAZER, { color: "verde" }, false],
  ["sin clase ni color", BLAZER, {}, false],
  ["del mismo color, si no se distinguió la clase", { tipo: "abrigo", color: "negro" }, { clase: "blazer", color: "negro" }, true],
  ["de otro color, si no se distinguió la clase", { tipo: "abrigo", color: "negro" }, { clase: "blazer", color: "verde" }, false],
  ["cualquiera, si solo se distinguió el tipo", { tipo: "abrigo" }, { clase: "blazer", color: "negro" }, false],
])("sin comparar las fotos, una prenda %s", async (_, vista, etiquetas, sePropone) => {
  const { api } = await levantarApi({ estilista: estilistaQueFalla([vista]).estilista });
  const id = await prendaCon(api, { tipo: "abrigo", ...etiquetas });
  const oufit = await recrear(api);
  expect(oufit).toMatchObject({ estado: "listo", error: null, sinComparar: "Gemini duerme." });
  expect(oufit.piezas).toMatchObject(
    sePropone
      ? [{ prenda: { id }, hueco: null }]
      : [{ prenda: null, hueco: { motivo: "sin_parecidas" } }],
  );
});

test("sin comparar las fotos se elige la más parecida por etiquetas, sin repetirla", async () => {
  const { api } = await levantarApi({ estilista: estilistaQueFalla([BLAZER, BLAZER, BLAZER]).estilista });
  await prendaCon(api, { tipo: "abrigo", color: "verde" });
  const verde = await prendaCon(api, { tipo: "abrigo", clase: "blazer", color: "verde" });
  const negra = await prendaCon(api, { tipo: "abrigo", clase: "chaqueta", color: "negro" });
  const { piezas } = await recrear(api);
  expect(piezas.map(({ prenda }) => prenda?.id ?? null)).toEqual([negra, verde, null]);
});

test("si no se pudo leer la inspo, reintentar usa la que ya está guardada", async () => {
  const { estilista, comparaciones } = estilistaQueVe([BLAZER]);
  const leidas: Uint8Array[] = [];
  const { api, carpeta } = await levantarApi({
    estilista: {
      ...estilista,
      describir: async (inspo) => {
        if (leidas.push(inspo.bytes) < 3) throw new FalloDelEstilista("Gemini duerme.");
        return estilista.describir(inspo);
      },
    },
  });
  const id = await prendaCon(api, BLAZER);
  const fallido = await recrear(api);
  expect(fallido).toMatchObject({ estado: "error", error: "No pudimos leer tu inspo. Gemini duerme." });
  // Nunca se reintenta solo: gastaría cuota.
  await new Promise((r) => setTimeout(r, 50));
  expect(leidas).toHaveLength(1);

  const respuesta = await reintentar(api, fallido.id);
  expect(respuesta.status).toBe(202);
  expect(await respuesta.json()).toMatchObject({ id: fallido.id, estado: "recreando", error: null });
  expect(await esperarOufit(api, fallido.id)).toMatchObject({ estado: "error", error: fallido.error });

  await reintentar(api, fallido.id);
  expect(await esperarOufit(api, fallido.id)).toMatchObject({
    estado: "listo", error: null, sinComparar: null, piezas: [{ prenda: { id } }],
  });
  expect(leidas).toEqual([await fotoJpg(), await fotoJpg(), await fotoJpg()]);
  expect(comparaciones).toHaveLength(1);
  expect(await inspos(carpeta)).toHaveLength(1);
});

/** Falla la primera comparación. Las siguientes esperan a `seguir`. */
function reintentoEnPausa(piezas: object[], alSeguir?: Estilista["comparar"]) {
  const inicio = Promise.withResolvers<void>();
  const pausa = Promise.withResolvers<void>();
  let vez = 0;
  let descripciones = 0;
  const { estilista, comparaciones } = estilistaQueVe(piezas, async (comparacion) => {
    if (++vez === 1) throw new FalloDelEstilista("Gemini duerme.");
    inicio.resolve();
    await pausa.promise;
    if (alSeguir) return alSeguir(comparacion);
    return comparacion.piezas.map(({ candidatas }, pieza) => ({ pieza, prenda: candidatas[0]! }));
  });
  return {
    estilista: { ...estilista, describir: async () => (descripciones++, piezas) },
    comparaciones, inicio: inicio.promise, seguir: pausa.resolve,
    descripciones: () => descripciones,
  };
}

test("reintentar la comparación no vuelve a describir, y ofrece las prendas de ahora", async () => {
  const { estilista, comparaciones, seguir, descripciones } = reintentoEnPausa([BLAZER]);
  const { api } = await levantarApi({ estilista });
  const vieja = await prendaCon(api, { tipo: "abrigo", clase: "chaqueta" });
  const corregida = await prendaCon(api, BLAZER);
  const { id } = await recrear(api);
  await corregir(api, corregida, { tipo: "superior" });
  const nueva = await prendaCon(api, BLAZER);
  await prendaCon(api, { color: "negro" });
  seguir();

  await reintentar(api, id);

  expect(await esperarOufit(api, id)).toMatchObject({
    sinComparar: null, fuera: { sinTipo: 1 }, piezas: [{ prenda: { id: nueva }, diferencia: null }],
  });
  expect(comparaciones[1]!.piezas[0]!.candidatas).toEqual([nueva, vieja]);
  expect(descripciones()).toBe(1);
});

test("reintentar solo sustituye lo elegido a mano si se acepta", async () => {
  const GAFAS = { tipo: "accesorio", clase: "gafas" } as const;
  const { estilista, comparaciones, seguir } = reintentoEnPausa([BLAZER, GAFAS]);
  const { api } = await levantarApi({ estilista });
  const blazer = await prendaCon(api, BLAZER);
  const otra = await prendaCon(api, { tipo: "abrigo", clase: "impermeable" });
  const gafas = await prendaCon(api, GAFAS);
  const { id } = await recrearYGuardar(api);
  await cambiarPieza(api, id, 0, otra);
  await cambiarPieza(api, id, 1, null);
  const cambiado = await verOufit(api, id);
  seguir();

  // Se pudo cambiar en otro dispositivo, y aquí no se sabía.
  const respuesta = await reintentar(api, id);
  expect(respuesta.status).toBe(409);
  expect((await respuesta.json()).error).toBe(
    "Cambiaste prendas de este oufit a mano, y reintentar las sustituye. Pulsa otra vez para confirmarlo.",
  );
  expect(await verOufit(api, id)).toEqual(cambiado);
  expect(comparaciones).toHaveLength(1);

  expect((await reintentar(api, id, true)).status).toBe(202);
  expect(await esperarOufit(api, id)).toMatchObject({
    guardado: true, cambiadoAMano: false, sinComparar: null,
    piezas: [{ prenda: { id: blazer }, hueco: null }, { prenda: { id: gafas }, hueco: null }],
  });
});

test("si el reintento también falla, no se pierde lo elegido a mano", async () => {
  const { estilista, comparaciones } = estilistaQueFalla([BLAZER]);
  const { api } = await levantarApi({ estilista });
  await prendaCon(api, BLAZER);
  const otra = await prendaCon(api, { tipo: "abrigo", clase: "impermeable" });
  const { id } = await recrear(api);
  await cambiarPieza(api, id, 0, otra);
  const cambiado = await verOufit(api, id);
  await reintentar(api, id, true);
  expect(await esperarOufit(api, id)).toEqual(cambiado);
  expect(comparaciones).toHaveLength(2);
});

test("un doble toque o dos dispositivos a la vez lanzan un solo reintento", async () => {
  const { estilista, comparaciones, inicio, seguir } = reintentoEnPausa([BLAZER]);
  const { api } = await levantarApi({ estilista });
  await prendaCon(api, BLAZER);
  const { id } = await recrear(api);

  const respuestas = await Promise.all([reintentar(api, id), reintentar(api, id), reintentar(api, id, true)]);
  await inicio;
  // Mientras tanto, no se cambia ni se guarda.
  for (const { status } of [await cambiarPieza(api, id, 0, null), await guardar(api, id)]) expect(status).toBe(409);
  seguir();
  const listo = await esperarOufit(api, id);

  for (const respuesta of respuestas) {
    expect(respuesta.status).toBe(202);
    expect(await respuesta.json()).toMatchObject({ id, estado: "recreando" });
  }
  // Uno que llega tarde ya no tiene nada que repetir.
  expect(await (await reintentar(api, id)).json()).toEqual(listo);
  await new Promise((r) => setTimeout(r, 50));
  expect(await verOufit(api, id)).toEqual(listo);
  expect(comparaciones).toHaveLength(2);
});

test("borrar una prenda o el oufit mientras se reintenta no rompe nada", async () => {
  const { estilista, inicio, seguir } = reintentoEnPausa([BLAZER]);
  const { api, carpeta } = await levantarApi({ estilista });
  const blazer = await prendaCon(api, BLAZER);
  const queda = await recrearYGuardar(api);
  await reintentar(api, queda.id);
  await inicio;
  await borrar(api, blazer);
  seguir();
  expect((await esperarOufit(api, queda.id)).piezas).toMatchObject([{ prenda: null, hueco: { motivo: "borrada" } }]);
  expect((await borrarOufit(api, queda.id)).status).toBe(204);
  expect((await reintentar(api, queda.id)).status).toBe(404);
  expect(await inspos(carpeta)).toEqual([]);
});

test("si la app se cierra mientras se reintenta un oufit guardado, vuelve a como estaba, sin gastar cuota", async () => {
  const { estilista, inicio, seguir } = reintentoEnPausa([BLAZER]);
  const antes = await levantarApi({ estilista });
  await prendaCon(antes.api, BLAZER);
  const otra = await prendaCon(antes.api, { tipo: "abrigo", clase: "impermeable" });
  const { id } = await recrearYGuardar(antes.api);
  await cambiarPieza(antes.api, id, 0, otra);
  const cambiado = await verOufit(antes.api, id);
  await reintentar(antes.api, id, true);
  await inicio;
  await antes.apagar();
  seguir();

  const nuevo = estilistaQueVe([BLAZER]);
  const { api } = await levantarApi({ carpeta: antes.carpeta, estilista: nuevo.estilista });

  expect(cambiado).toMatchObject({ sinComparar: "Gemini duerme.", cambiadoAMano: true, piezas: [{ prenda: { id: otra } }] });
  expect((await verOufits(api)).guardados).toEqual([cambiado]);
  await new Promise((r) => setTimeout(r, 50));
  expect(nuevo.comparaciones).toHaveLength(0);
  await reintentar(api, id, true);
  expect(await esperarOufit(api, id)).toMatchObject({ sinComparar: null, cambiadoAMano: false });
});

test("sin key no se reintenta, y el oufit guardado se sigue viendo", async () => {
  const antes = await levantarApi({ estilista: estilistaQueFalla([BLAZER]).estilista });
  await prendaCon(antes.api, BLAZER);
  const oufit = await recrearYGuardar(antes.api);
  await antes.apagar();
  const { api } = await levantarApi({ carpeta: antes.carpeta });
  const respuesta = await reintentar(api, oufit.id);
  expect(respuesta.status).toBe(503);
  expect((await respuesta.json()).error).toContain("necesita una key de Gemini");
  expect(await verOufit(api, oufit.id)).toEqual(oufit);
});

test("no se reintenta un oufit de otro dueño", async () => {
  const carpeta = await carpetaTemporal();
  const ana = await levantarApi({ carpeta, duenoId: "ana", estilista: estilistaQueFalla([BLAZER]).estilista });
  await prendaCon(ana.api, BLAZER);
  const oufit = await recrearYGuardar(ana.api);
  const { api } = await levantarApi({ carpeta, duenoId: "luz", estilista: estilistaQueVe([BLAZER]).estilista });
  expect((await reintentar(api, oufit.id)).status).toBe(404);
  expect(await verOufit(ana.api, oufit.id)).toEqual(oufit);
});

test("los oufits de antes de poder reintentar se conservan, como comparados", async () => {
  const antes = await levantarApi({ estilista: estilistaQueVe([BLAZER]).estilista });
  await prendaCon(antes.api, BLAZER);
  const oufit = await recrearYGuardar(antes.api);
  await antes.apagar();
  // Como la dejó la versión anterior.
  const db = new DatabaseSync(join(antes.carpeta, "oufit.db"));
  db.exec("ALTER TABLE oufits DROP COLUMN sin_comparar;");
  db.close();

  const { estilista, comparaciones } = estilistaQueVe([BLAZER]);
  const { api } = await levantarApi({ carpeta: antes.carpeta, estilista });
  expect((await verOufits(api)).guardados).toEqual([oufit]);
  // Ya está comparado: no hay nada que repetir.
  expect(await (await reintentar(api, oufit.id)).json()).toEqual(oufit);
  await cambiarPieza(api, oufit.id, 0, null);
  expect(await (await reintentar(api, oufit.id)).json()).toMatchObject({ piezas: [{ hueco: { motivo: "quitada" } }] });
  expect(comparaciones).toHaveLength(0);
});

test("subir otra inspo mientras se reintenta deja solo la nueva", async () => {
  const { estilista, inicio, seguir } = reintentoEnPausa([BLAZER]);
  const { api, carpeta } = await levantarApi({ estilista });
  await prendaCon(api, BLAZER);
  const { id } = await recrear(api);
  await reintentar(api, id);
  await inicio;
  const nueva = await (await subirInspo(api, await fotoJpg(), id)).json();
  seguir();
  expect((await esperarOufit(api, nueva.id)).estado).toBe("listo");
  expect((await reintentar(api, id)).status).toBe(404);
  expect(await inspos(carpeta)).toHaveLength(1);
});
