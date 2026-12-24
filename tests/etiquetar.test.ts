import { expect, test } from "vitest";
import {
  corregir, esperarSugerencias, fotoJpg, fotoPng, levantarApi, listar, pedir, reprocesar, subir,
} from "./ayudas";

const SIN_ETIQUETAS = {
  tipo: null, clase: null, color: null, estampado: null, estilo: null, temporadas: null,
};

async function conPrenda(opciones: Parameters<typeof levantarApi>[0] = {}) {
  const levantada = await levantarApi(opciones);
  const { id } = await (await subir(levantada.api, await fotoJpg())).json();
  const prenda = await esperarSugerencias(levantada.api, id);
  return { ...levantada, id, prenda };
}

test("el dueño fija y corrige las etiquetas de una prenda, y siguen ahí al reiniciar", async () => {
  const { api, carpeta, apagar, id, prenda } = await conPrenda();
  expect(prenda.etiquetas).toEqual(SIN_ETIQUETAS);

  await corregir(api, id, { tipo: "abrigo", color: "negro" });
  const respuesta = await corregir(api, id, {
    tipo: "vestido",
    estilo: "formal",
    temporadas: ["invierno", "otoño", "invierno"],
  });

  expect(respuesta.status).toBe(200);
  const corregida = await respuesta.json();
  expect(corregida).toEqual({
    ...prenda,
    etiquetas: {
      tipo: { valor: "vestido", origen: "dueno" },
      clase: null,
      color: { valor: "negro", origen: "dueno" },
      estampado: null,
      estilo: { valor: "formal", origen: "dueno" },
      temporadas: { valor: ["otoño", "invierno"], origen: "dueno" },
    },
  });
  await apagar();
  expect(await listar((await levantarApi({ carpeta })).api)).toEqual([corregida]);
});

test("quitar todas las temporadas deja la prenda sin esa etiqueta", async () => {
  const { api, id } = await conPrenda();
  await corregir(api, id, { color: "azul", temporadas: ["verano"] });

  const { etiquetas } = await (await corregir(api, id, { temporadas: [] })).json();

  expect(etiquetas).toEqual({ ...SIN_ETIQUETAS, color: { valor: "azul", origen: "dueno" } });
});

test.each([
  [{ tipo: "sombrero" }, "Ese tipo no está en la lista. Elige entre superior, inferior, vestido, abrigo, calzado y accesorio."],
  [{ color: "fucsia" }, "Ese color no está en la lista. Elige entre negro, blanco, gris, beige, marrón, rojo, rosa, naranja, amarillo, verde, azul y morado."],
  [{ estilo: ["casual"] }, "Ese estilo no está en la lista. Elige entre casual, formal, deportivo y elegante."],
  [{ estilo: null }, "Ese estilo no está en la lista. Elige entre casual, formal, deportivo y elegante."],
  [{ temporadas: ["verano", "lluvia"] }, "Esa temporada no está en la lista. Elige entre primavera, verano, otoño e invierno."],
  [{ temporadas: "verano" }, "Esa temporada no está en la lista. Elige entre primavera, verano, otoño e invierno."],
  [{ estampado: "lunares" }, "Ese estampado no está en la lista. Elige entre liso, rayas, cuadros, flores, gráfico o logo y otro."],
  [{ clase: "poncho" }, "Esa clase no está en la lista. Elige entre polera, camisa, blusa, polo, chaleco, polerón, top, jean, pantalón, short, falda, calza, vestido, enterizo, chaqueta, blazer, abrigo, impermeable, cortavientos, zapatillas, zapatos, botas, sandalias, tacos, bolso, cinturón, jockey, sombrero, bufanda, gafas y joyería."],
  [{ talla: "M" }, "Solo se pueden corregir el tipo, la clase, el color, el estampado, el estilo y las temporadas."],
  [["tipo"], "No entendimos las etiquetas. Inténtalo de nuevo."],
  [null, "No entendimos las etiquetas. Inténtalo de nuevo."],
])("rechaza %j y no cambia nada", async (cambios, mensaje) => {
  const { api, id } = await conPrenda();
  const antes = await (await corregir(api, id, { tipo: "abrigo" })).json();

  const respuesta = await corregir(
    api, id, Array.isArray(cambios) || !cambios ? cambios : { color: "negro", ...cambios },
  );

  expect(respuesta.status).toBe(400);
  expect(await respuesta.json()).toEqual({ error: mensaje });
  expect(await listar(api)).toEqual([antes]);
});

test("rechaza unas etiquetas que no son JSON", async () => {
  const { api, id } = await conPrenda();
  const respuesta = await pedir(api, `/api/prendas/${id}/etiquetas`, { method: "PATCH", body: "{" });
  expect(respuesta.status).toBe(400);
  expect((await respuesta.json()).error).toBe("No entendimos las etiquetas. Inténtalo de nuevo.");
});

test("no se corrige una prenda que no existe", async () => {
  const { api } = await levantarApi();
  const respuesta = await corregir(api, "ninguna", { tipo: "abrigo" });
  expect(respuesta.status).toBe(404);
  expect(await respuesta.json()).toEqual({ error: "No encontramos esa prenda." });
});

test("distingue las etiquetas que sugirió la IA de las que fijó el dueño", async () => {
  const pausa = Promise.withResolvers<void>();
  const { api } = await levantarApi({
    etiquetador: {
      sugerir: async () => (await pausa.promise, { tipo: "abrigo", color: "negro", temporadas: ["invierno"] }),
    },
  });
  const { id } = await (await subir(api, await fotoJpg())).json();
  // El dueño se adelanta a la IA: su color gana.
  await corregir(api, id, { color: "gris" });
  pausa.resolve();

  const { etiquetas } = await esperarSugerencias(api, id);

  expect(etiquetas).toEqual({
    tipo: { valor: "abrigo", origen: "ia" },
    clase: null,
    color: { valor: "gris", origen: "dueno" },
    estampado: null,
    estilo: null,
    temporadas: { valor: ["invierno"], origen: "ia" },
  });
  expect((await (await corregir(api, id, { tipo: "abrigo" })).json()).etiquetas.tipo).toEqual({
    valor: "abrigo",
    origen: "dueno",
  });
});

test("si el dueño quitó todas las temporadas, la IA no las vuelve a poner", async () => {
  const pausa = Promise.withResolvers<void>();
  const { api } = await levantarApi({
    etiquetador: { sugerir: async () => (await pausa.promise, { temporadas: ["verano"] }) },
  });
  const { id } = await (await subir(api, await fotoJpg())).json();
  await corregir(api, id, { temporadas: ["invierno"] });
  await corregir(api, id, { temporadas: [] });
  pausa.resolve();

  expect((await esperarSugerencias(api, id)).etiquetas.temporadas).toBeNull();

  const { etiquetas } = await (await corregir(api, id, { temporadas: ["otoño"] })).json();
  expect(etiquetas.temporadas).toEqual({ valor: ["otoño"], origen: "dueno" });
});

test("un valor sugerido que no está en las listas se descarta y deja el campo vacío", async () => {
  const { prenda } = await conPrenda({
    etiquetador: {
      sugerir: async () => ({
        tipo: "sombrero",
        color: "negro",
        estilo: ["casual"],
        temporadas: ["verano", "lluvia", "verano"],
        talla: "M",
      }),
    },
  });

  expect(prenda.etiquetas).toEqual({
    ...SIN_ETIQUETAS,
    color: { valor: "negro", origen: "ia" },
    temporadas: { valor: ["verano"], origen: "ia" },
  });
});

test("si el Etiquetador falla, la prenda termina lista y se etiqueta a mano", async () => {
  const { api, id, prenda } = await conPrenda({
    etiquetador: { sugerir: () => Promise.reject(new Error("sin cupo")) },
  });
  expect(prenda).toMatchObject({ error: null, etiquetas: SIN_ETIQUETAS });

  const { etiquetas } = await (await corregir(api, id, { tipo: "abrigo" })).json();
  expect(etiquetas.tipo).toEqual({ valor: "abrigo", origen: "dueno" });
});

test("al reprocesar, las sugerencias nuevas sustituyen a todas las anteriores; si no hay, siguen las de antes", async () => {
  const respuestas = [
    async () => ({ tipo: "abrigo", estilo: "formal", temporadas: ["invierno"] }),
    async () => ({ tipo: "vestido", estilo: "desconocido" }),
    async () => Promise.reject(new Error("sin cupo")),
    async () => null,
  ];
  const { api, id } = await conPrenda({ etiquetador: { sugerir: () => respuestas.shift()!() } });

  for (let i = 0; i < 3; i++) {
    await reprocesar(api, id);
    const { etiquetas } = await esperarSugerencias(api, id);
    expect(etiquetas).toEqual({ ...SIN_ETIQUETAS, tipo: { valor: "vestido", origen: "ia" } });
  }
  expect(respuestas).toEqual([]);
});

test("el Etiquetador recibe la foto de catálogo, sin lo que rodeaba a la prenda", async () => {
  const catalogo = { bytes: await fotoPng(), formato: "png" } as const;
  const recibidas: unknown[] = [];
  await conPrenda({
    fotografo: { fotografiar: async () => catalogo },
    etiquetador: { sugerir: async (foto) => (recibidas.push(foto), null) },
  });
  expect(recibidas).toEqual([catalogo]);
});

test("el dueño fija la clase y el estampado, y siguen ahí al reiniciar", async () => {
  const { api, carpeta, apagar, id } = await conPrenda();

  // En una misma petición, la clase se comprueba contra el tipo que llega con ella.
  const respuesta = await corregir(api, id, { tipo: "superior", clase: "camisa", estampado: "rayas" });

  expect(respuesta.status).toBe(200);
  const corregida = await respuesta.json();
  expect(corregida.etiquetas).toEqual({
    ...SIN_ETIQUETAS,
    tipo: { valor: "superior", origen: "dueno" },
    clase: { valor: "camisa", origen: "dueno" },
    estampado: { valor: "rayas", origen: "dueno" },
  });
  await apagar();
  expect(await listar((await levantarApi({ carpeta })).api)).toEqual([corregida]);
});

test.each([
  ["de otro tipo", { tipo: "abrigo" }, { clase: "camisa" }, "La clase camisa no es del tipo abrigo. Elige entre chaqueta, blazer, abrigo, impermeable y cortavientos."],
  ["que no es del tipo que llega con ella", { tipo: "superior" }, { tipo: "abrigo", clase: "camisa" }, "La clase camisa no es del tipo abrigo. Elige entre chaqueta, blazer, abrigo, impermeable y cortavientos."],
  ["en una prenda sin tipo", { color: "azul" }, { clase: "camisa" }, "Esta prenda aún no tiene tipo. Elige primero el tipo y después la clase."],
])("rechaza una clase %s y no cambia nada", async (_, previas, cambios, mensaje) => {
  const { api, id } = await conPrenda();
  const antes = await (await corregir(api, id, previas)).json();

  const respuesta = await corregir(api, id, { color: "negro", ...cambios });

  expect(respuesta.status).toBe(400);
  expect(await respuesta.json()).toEqual({ error: mensaje });
  expect(await listar(api)).toEqual([antes]);
});

test("cambiar el tipo vacía la clase que ya no le corresponde, y la IA puede volver a sugerirla", async () => {
  const { api, id } = await conPrenda({
    etiquetador: { sugerir: async () => ({ tipo: "abrigo", clase: "blazer" }) },
  });
  await corregir(api, id, { tipo: "superior", clase: "camisa" });

  // Repetir el mismo tipo no la toca.
  const igual = await (await corregir(api, id, { tipo: "superior" })).json();
  expect(igual.etiquetas.clase).toEqual({ valor: "camisa", origen: "dueno" });

  const cambiada = await (await corregir(api, id, { tipo: "abrigo" })).json();
  expect(cambiada.etiquetas).toMatchObject({ tipo: { valor: "abrigo" }, clase: null });

  await reprocesar(api, id);
  expect((await esperarSugerencias(api, id)).etiquetas.clase).toEqual({ valor: "blazer", origen: "ia" });
});

test("la IA sugiere la clase y el estampado junto con las demás etiquetas", async () => {
  const { prenda } = await conPrenda({
    etiquetador: { sugerir: async () => ({ tipo: "superior", clase: "polera", estampado: "gráfico o logo" }) },
  });
  expect(prenda.etiquetas).toEqual({
    ...SIN_ETIQUETAS,
    tipo: { valor: "superior", origen: "ia" },
    clase: { valor: "polera", origen: "ia" },
    estampado: { valor: "gráfico o logo", origen: "ia" },
  });
});

test.each([
  ["no es del tipo que sugirió", { tipo: "abrigo", clase: "camisa" }],
  ["llega con un tipo desconocido", { tipo: "ropa", clase: "camisa" }],
  ["llega sin tipo", { clase: "camisa" }],
])("descarta una clase sugerida que %s", async (_, sugerencias) => {
  const { prenda } = await conPrenda({ etiquetador: { sugerir: async () => sugerencias } });
  expect(prenda.etiquetas.clase).toBeNull();
});

test("la clase sugerida se compara con el tipo que fijó el dueño, no con el que cree la IA", async () => {
  const respuestas = [
    { tipo: "abrigo", clase: "blazer", color: "negro" },
    { tipo: "abrigo", clase: "camisa", color: "negro" },
  ];
  const { api, id } = await conPrenda({ etiquetador: { sugerir: async () => respuestas.shift()! } });
  await corregir(api, id, { tipo: "superior" });

  await reprocesar(api, id);

  expect((await esperarSugerencias(api, id)).etiquetas).toMatchObject({
    tipo: { valor: "superior", origen: "dueno" },
    clase: { valor: "camisa", origen: "ia" },
  });
});

test("fijar la clase fija también su tipo: la IA no la deja en un tipo ajeno", async () => {
  const respuestas = [{ tipo: "superior" }, { tipo: "abrigo", clase: "blazer" }, {}];
  const { api, id } = await conPrenda({ etiquetador: { sugerir: async () => respuestas.shift()! } });
  await corregir(api, id, { clase: "chaleco" });

  for (let i = 0; i < 2; i++) {
    await reprocesar(api, id);
    expect((await esperarSugerencias(api, id)).etiquetas).toMatchObject({
      tipo: { valor: "superior", origen: "dueno" },
      clase: { valor: "chaleco", origen: "dueno" },
    });
  }
});
