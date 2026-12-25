import { expect, test, vi } from "vitest";
import type { Api } from "@/api/api";
import { borrarOufit, carpetaTemporal, descartar, descargar, esperarEstado, esperarOufit, estilistaQueVe, fotoJpg, fotoWebp, guardar, inspos, levantarApi, listar,
  pedir, prendaCon, recrear, recrearYGuardar, reemplazar, subirInspo, verOufit, verOufits, type OufitJson } from "./ayudas";

const BLAZER = { tipo: "abrigo", clase: "blazer", color: "negro", estampado: "liso" };
const BOTAS = { tipo: "calzado", clase: "botas", color: "negro", estampado: "liso" };

test("un oufit solo está entre los guardados si se guarda, del más nuevo al más antiguo", async () => {
  const { api } = await levantarApi({ estilista: estilistaQueVe([BLAZER, BOTAS]).estilista });
  await prendaCon(api, { tipo: "abrigo", clase: "chaqueta" });
  const oufit = await recrear(api);
  expect(oufit.guardado).toBe(false);
  expect(await verOufits(api)).toMatchObject({ sinGuardar: { id: oufit.id }, guardados: [] });

  const respuesta = await guardar(api, oufit.id);

  expect(respuesta.status).toBe(200);
  const [chaqueta, botas] = oufit.piezas;
  const primero = {
    ...oufit, guardado: true, piezas: [{ ...chaqueta, prenda: { ...chaqueta!.prenda, oufits: 1 } }, botas],
  };
  expect(await respuesta.json()).toEqual(primero);
  expect(await verOufits(api)).toMatchObject({ sinGuardar: null, guardados: [primero] });

  const segundo = await recrearYGuardar(api);
  await recrear(api);
  expect((await verOufits(api)).guardados.map(({ id }) => id)).toEqual([segundo.id, primero.id]);
});

const noEsta = async (api: Api, { id, inspo }: OufitJson) => {
  for (const ruta of [`/api/oufits/${id}`, inspo]) expect((await pedir(api, ruta)).status).toBe(404);
};

test("borrar un oufit guardado borra su inspo y no toca las prendas ni los demás", async () => {
  const { api, carpeta } = await levantarApi({ estilista: estilistaQueVe([BLAZER]).estilista });
  await prendaCon(api, { tipo: "abrigo", clase: "blazer" });
  const queda = await recrearYGuardar(api);
  const borrado = await recrearYGuardar(api);
  const prendas = await listar(api);

  expect((await borrarOufit(api, borrado.id)).status).toBe(204);

  await noEsta(api, borrado);
  expect((await verOufits(api)).guardados).toEqual([queda]);
  expect(await inspos(carpeta)).toHaveLength(1);
  expect(await listar(api)).toEqual(prendas.map((prenda) => ({ ...prenda, oufits: 1 })));
  expect((await borrarOufit(api, borrado.id)).status).toBe(404);
});

test("descartar borra el oufit y su inspo, también a media recreación", async () => {
  const pausa = Promise.withResolvers<void>();
  const { estilista } = estilistaQueVe([BLAZER]);
  let pausado = false;
  const { api, carpeta } = await levantarApi({
    estilista: {
      ...estilista,
      describir: async (inspo) => (pausado && (await pausa.promise), estilista.describir(inspo)),
    },
  });
  await prendaCon(api, { tipo: "abrigo" });
  const terminado = await recrear(api);
  expect((await descartar(api, terminado.id)).status).toBe(204);
  await noEsta(api, terminado);

  pausado = true;
  const aMedias = await (await subirInspo(api, await fotoJpg())).json();
  expect((await descartar(api, aMedias.id)).status).toBe(204);
  pausa.resolve();
  await new Promise((r) => setTimeout(r, 50));

  await noEsta(api, aMedias);
  expect(await verOufits(api)).toMatchObject({ sinGuardar: null, guardados: [] });
  expect(await inspos(carpeta)).toEqual([]);
});

test("descartar no borra un oufit que ya se guardó en otro dispositivo", async () => {
  const { api } = await levantarApi({ estilista: estilistaQueVe([BLAZER]).estilista });
  const oufit = await recrearYGuardar(api);
  const respuesta = await descartar(api, oufit.id);
  expect(respuesta.status).toBe(409);
  expect((await respuesta.json()).error).toBe("Ese oufit ya está guardado. Bórralo desde tus oufits.");
  expect((await verOufits(api)).guardados).toEqual([oufit]);
});

test.each(["?solo=", "?solo=otra-cosa", "?solo=sin_guardar"])(
  "si no se entiende qué borrar (%s), no se borra nada",
  async (condicion) => {
    const { api } = await levantarApi({ estilista: estilistaQueVe([BLAZER]).estilista });
    const oufit = await recrearYGuardar(api);
    const respuesta = await pedir(api, `/api/oufits/${oufit.id}${condicion}`, { method: "DELETE" });
    expect(respuesta.status).toBe(400);
    expect((await respuesta.json()).error).toBe("No borramos el oufit: la petición no es válida. Recarga la página.");
    expect((await verOufits(api)).guardados).toEqual([oufit]);
  },
);

test("solo se guarda un oufit terminado, y guardarlo dos veces no cambia nada", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const pausa = Promise.withResolvers<void>();
  const { estilista } = estilistaQueVe([]);
  const { api } = await levantarApi({
    estilista: { ...estilista, describir: async () => (await pausa.promise, []) },
  });
  const { id } = await (await subirInspo(api, await fotoJpg())).json();
  const recreando = await guardar(api, id);
  pausa.resolve();
  expect((await esperarOufit(api, id)).estado).toBe("error");
  const conError = await guardar(api, id);

  for (const respuesta of [recreando, conError]) {
    expect(respuesta.status).toBe(409);
    expect((await respuesta.json()).error).toBe("Este oufit aún no está listo para guardarlo.");
  }
  expect((await verOufits(api)).guardados).toEqual([]);
  expect((await guardar(api, "no-existe")).status).toBe(404);

  const otra = await levantarApi({ estilista: estilistaQueVe([BLAZER]).estilista });
  const oufit = await recrearYGuardar(otra.api);
  expect(await (await guardar(otra.api, oufit.id)).json()).toEqual(oufit);
});

test("guardar mientras se sube otra inspo no pierde el oufit", async () => {
  const { api, carpeta } = await levantarApi({ estilista: estilistaQueVe([BLAZER]).estilista });
  const oufit = await recrear(api);
  // Lo que se pide primero gana: si se guardó, la otra inspo ya no lo sustituye.
  const [guardado, otra] = await Promise.all([
    guardar(api, oufit.id),
    fotoJpg().then((foto) => subirInspo(api, foto)),
  ]);
  expect([guardado.status, otra.status]).toEqual([200, 201]);
  expect((await verOufits(api)).guardados).toEqual([{ ...oufit, guardado: true }]);
  expect(await inspos(carpeta)).toHaveLength(2);
});

test("los guardados siguen al reiniciar la app, también sin key, con su inspo, prendas, diferencias y huecos", async () => {
  const antes = await levantarApi({ estilista: estilistaQueVe([BLAZER, BOTAS]).estilista });
  await prendaCon(antes.api, { tipo: "abrigo", clase: "chaqueta" });
  const oufit = await recrearYGuardar(antes.api);
  await recrear(antes.api);
  await antes.apagar();

  const { api } = await levantarApi({ carpeta: antes.carpeta });

  expect(await verOufits(api)).toEqual({
    impedimento: { titulo: "Falta una key de Gemini", texto: expect.any(String) },
    sinGuardar: null, guardados: [oufit],
  });
  expect(await verOufit(api, oufit.id)).toEqual(oufit);
  expect(oufit.piezas).toMatchObject([
    { diferencia: "chaqueta en vez de blazer", hueco: null },
    { prenda: null, hueco: { texto: "Te faltan unas botas negras" } },
  ]);
  expect(await descargar(api, oufit.inspo)).toEqual(await fotoJpg());
  expect((await pedir(api, oufit.miniatura)).headers.get("content-type")).toBe("image/webp");
  expect(await inspos(antes.carpeta)).toHaveLength(1);
  expect((await borrarOufit(api, oufit.id)).status).toBe(204);
});

test("si cambia la foto de una prenda, el oufit guardado muestra la nueva", async () => {
  const { api } = await levantarApi({ estilista: estilistaQueVe([BLAZER]).estilista });
  const id = await prendaCon(api, { tipo: "abrigo", clase: "blazer" });
  const oufit = await recrearYGuardar(api);
  const nueva = await fotoWebp();

  await reemplazar(api, id, nueva);
  await esperarEstado(api, id, "lista");

  const { prenda } = (await verOufit(api, oufit.id)).piezas[0]!;
  expect(prenda!.id).toBe(id);
  expect(prenda!.fotos.catalogo).not.toBe(oufit.piezas[0]!.prenda!.fotos.catalogo);
  expect(await descargar(api, prenda!.fotos.catalogo!)).toEqual(nueva);
});

test("no se ven, guardan ni borran oufits de otro dueño", async () => {
  const carpeta = await carpetaTemporal();
  const { estilista } = estilistaQueVe([BLAZER]);
  const ana = await levantarApi({ carpeta, duenoId: "ana", estilista });
  const guardado = await recrearYGuardar(ana.api);
  const sinGuardar = await recrear(ana.api);
  const { api } = await levantarApi({ carpeta, duenoId: "luz", estilista });

  expect(await verOufits(api)).toMatchObject({ sinGuardar: null, guardados: [] });
  for (const { id } of [guardado, sinGuardar])
    for (const pedirlo of [guardar, borrarOufit, descartar]) expect((await pedirlo(api, id)).status).toBe(404);
  expect(await verOufits(ana.api)).toMatchObject({ sinGuardar, guardados: [guardado] });
});
