import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, expect, test, vi } from "vitest";
import { FalloDelEstilista, type Estilista } from "@/closet/estilista";
import type { Foto } from "@/closet/foto";
import { cambiarPieza, carpetaTemporal, esperarOufit, estilistaQueVe, fotoJpg, guardar, inspos, lecturaEnPausa, levantarApi, prendaCon, recrear,
  recrearYGuardar, reintentar, subirInspo, verOufit, verOufits } from "./ayudas";

const BLAZER = { tipo: "abrigo", clase: "blazer", color: "negro", estampado: "liso" } as const;

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

/** Falla las primeras veces que lee una inspo. En `intentos` queda lo que se le pidió leer. */
function queFalla(veces: number, { estilista } = estilistaQueVe([BLAZER])) {
  const intentos: Foto[] = [];
  const inestable: Estilista = {
    ...estilista,
    describir: async (inspo) => {
      if (intentos.push(inspo) <= veces) throw new FalloDelEstilista("Gemini duerme.");
      return estilista.describir(inspo);
    },
  };
  return { estilista: inestable, intentos };
}

test("si no se pudo leer la inspo, reintentar usa la que ya está guardada", async () => {
  const { estilista, intentos } = queFalla(2);
  const { api, carpeta } = await levantarApi({ estilista });
  const fallido = await recrear(api);
  expect(fallido).toMatchObject({ estado: "error", error: "No pudimos leer tu inspo. Gemini duerme." });
  // Nunca se reintenta solo: gastaría cuota.
  await new Promise((r) => setTimeout(r, 50));
  expect(intentos).toHaveLength(1);

  const respuesta = await reintentar(api, fallido.id);
  expect(respuesta.status).toBe(202);
  expect(await respuesta.json()).toMatchObject({ id: fallido.id, estado: "recreando", error: null });
  expect(await esperarOufit(api, fallido.id)).toMatchObject({ estado: "error", error: fallido.error });

  // Cuentan las prendas de ahora, no las de cuando se subió.
  const id = await prendaCon(api, BLAZER);
  await reintentar(api, fallido.id);
  expect(await esperarOufit(api, fallido.id)).toMatchObject({
    estado: "listo", error: null, piezas: [{ prenda: { id } }],
  });
  expect(intentos.map(({ bytes }) => bytes)).toEqual([await fotoJpg(), await fotoJpg(), await fotoJpg()]);
  expect(await inspos(carpeta)).toHaveLength(1);
});

test("un doble toque o dos dispositivos a la vez lanzan un solo reintento", async () => {
  const pausa = lecturaEnPausa([BLAZER]);
  const { estilista, intentos } = queFalla(1, pausa);
  const { api } = await levantarApi({ estilista });
  await prendaCon(api, BLAZER);
  const { id } = await recrear(api);

  const respuestas = await Promise.all([reintentar(api, id), reintentar(api, id), reintentar(api, id)]);
  await pausa.inicio;
  // Mientras tanto, no se cambia ni se guarda.
  for (const { status } of [await cambiarPieza(api, id, 0, null), await guardar(api, id)]) expect(status).toBe(409);
  pausa.seguir();
  const listo = await esperarOufit(api, id);

  for (const respuesta of respuestas) {
    expect(respuesta.status).toBe(202);
    expect(await respuesta.json()).toMatchObject({ id, estado: "recreando" });
  }
  // Uno que llega tarde ya no tiene nada que repetir, y no pierde lo que cambió el dueño.
  expect(await (await reintentar(api, id)).json()).toEqual(listo);
  await cambiarPieza(api, id, 0, null);
  expect(await (await reintentar(api, id)).json()).toMatchObject({ piezas: [{ hueco: { motivo: "quitada" } }] });
  expect(intentos).toHaveLength(2);
});

test("sin key no se reintenta", async () => {
  const { estilista } = queFalla(1);
  const conKey = { ...estilista, impedimento: null as Estilista["impedimento"] };
  const { api } = await levantarApi({ estilista: conKey });
  const oufit = await recrear(api);
  conKey.impedimento = "sin_key";
  const respuesta = await reintentar(api, oufit.id);
  expect(respuesta.status).toBe(503);
  expect((await respuesta.json()).error).toContain("necesita una key de Gemini");
  expect(await verOufit(api, oufit.id)).toEqual(oufit);
});

test("no se reintenta un oufit de otro dueño", async () => {
  const carpeta = await carpetaTemporal();
  const ana = await levantarApi({ carpeta, duenoId: "ana", estilista: queFalla(1).estilista });
  const oufit = await recrear(ana.api);
  const { api } = await levantarApi({ carpeta, duenoId: "luz", estilista: estilistaQueVe([BLAZER]).estilista });
  expect((await reintentar(api, oufit.id)).status).toBe(404);
  expect(await verOufit(ana.api, oufit.id)).toEqual(oufit);
});

test("subir otra inspo mientras se reintenta deja solo la nueva", async () => {
  const pausa = lecturaEnPausa([BLAZER]);
  const { api, carpeta } = await levantarApi({ estilista: queFalla(1, pausa).estilista });
  const { id } = await recrear(api);
  await reintentar(api, id);
  await pausa.inicio;
  const nueva = await (await subirInspo(api, await fotoJpg(), id)).json();
  pausa.seguir();
  expect((await esperarOufit(api, nueva.id)).estado).toBe("listo");
  expect((await reintentar(api, id)).status).toBe(404);
  expect(await inspos(carpeta)).toHaveLength(1);
});

test("los guardados de cuando se comparaban las fotos se conservan, también si se estaban reintentando", async () => {
  const antes = await levantarApi({ estilista: estilistaQueVe([BLAZER]).estilista });
  await prendaCon(antes.api, BLAZER);
  const otra = await prendaCon(antes.api, { tipo: "abrigo", clase: "impermeable" });
  const primero = await recrearYGuardar(antes.api);
  const segundo = await recrearYGuardar(antes.api);
  await cambiarPieza(antes.api, segundo.id, 0, otra);
  const { guardados } = await verOufits(antes.api);
  await antes.apagar();
  // Como los dejó la versión anterior: con el motivo por el que no se compararon.
  const db = new DatabaseSync(join(antes.carpeta, "oufit.db"));
  db.exec("ALTER TABLE oufits ADD COLUMN sin_comparar TEXT; UPDATE oufits SET sin_comparar = 'Gemini duerme.';");
  db.prepare("UPDATE oufits SET estado = 'recreando' WHERE id = ?").run(segundo.id);
  db.close();

  const { estilista, leidas } = estilistaQueVe([BLAZER]);
  const { api } = await levantarApi({ carpeta: antes.carpeta, estilista });

  expect((await verOufits(api)).guardados).toEqual(guardados);
  expect(await (await reintentar(api, primero.id)).json()).toEqual(guardados.find(({ id }) => id === primero.id));
  await new Promise((r) => setTimeout(r, 50));
  expect(leidas).toHaveLength(0);
  expect((await recrear(api)).estado).toBe("listo");
});
