import { beforeEach, expect, test } from "vitest";
import type { Api } from "@/api/api";
import { corregir, fotoJpg, levantarApi, pedir, subir, type PrendaJson } from "./ayudas";

const CLOSET = {
  "abrigo negro": { tipo: "abrigo", color: "negro", estilo: "elegante", temporadas: ["invierno"] },
  "abrigo beige": { tipo: "abrigo", color: "beige", estilo: "casual", temporadas: ["otoño", "invierno"] },
  "vestido negro": { tipo: "vestido", color: "negro", estilo: "elegante", temporadas: ["primavera", "verano"] },
  "zapatillas blancas": { tipo: "calzado", color: "blanco", estilo: "deportivo" },
  "sin etiquetas": {},
};

let api: Api;
let nombres: Map<string, string>;

beforeEach(async () => {
  ({ api } = await levantarApi());
  nombres = new Map();
  for (const [nombre, etiquetas] of Object.entries(CLOSET)) {
    const { id } = await (await subir(api, await fotoJpg())).json();
    await corregir(api, id, etiquetas);
    nombres.set(id, nombre);
  }
});

async function filtrar(filtros: string): Promise<string[]> {
  const respuesta = await pedir(api, `/api/prendas?${filtros}`);
  expect(respuesta.status).toBe(200);
  const { prendas } = (await respuesta.json()) as { prendas: PrendaJson[] };
  return prendas.map(({ id }) => nombres.get(id)!);
}

// De la más reciente a la más antigua, como el clóset sin filtrar.
test.each([
  ["por tipo", "tipo=abrigo", ["abrigo beige", "abrigo negro"]],
  ["por color", "color=negro", ["vestido negro", "abrigo negro"]],
  ["por estilo", "estilo=deportivo", ["zapatillas blancas"]],
  ["por temporada", "temporadas=verano", ["vestido negro"]],
  ["por una de sus varias temporadas", "temporadas=otoño", ["abrigo beige"]],
  ["por otra de sus varias temporadas", "temporadas=invierno", ["abrigo beige", "abrigo negro"]],
  ["sumando valores del mismo filtro", "tipo=vestido&tipo=calzado", ["zapatillas blancas", "vestido negro"]],
  ["sin repetir la que coincide dos veces", "temporadas=otoño&temporadas=invierno", ["abrigo beige", "abrigo negro"]],
  ["restringiendo con filtros distintos", "tipo=abrigo&color=negro", ["abrigo negro"]],
  ["sumando y restringiendo a la vez", "color=negro&color=blanco&estilo=elegante&estilo=deportivo&temporadas=verano", ["vestido negro"]],
  ["con los cuatro filtros", "tipo=abrigo&color=beige&estilo=casual&temporadas=otoño", ["abrigo beige"]],
  ["sin coincidencias", "tipo=calzado&color=negro", []],
  ["sin filtros", "", ["sin etiquetas", "zapatillas blancas", "vestido negro", "abrigo beige", "abrigo negro"]],
])("filtra %s", async (_, filtros, esperadas) => {
  expect(await filtrar(filtros)).toEqual(esperadas);
});

test.each([
  ["color=fucsia", "Ese color no está en la lista. Elige entre negro, blanco, gris, beige, marrón, rojo, rosa, naranja, amarillo, verde, azul y morado."],
  ["tipo=abrigo&tipo=", "Ese tipo no está en la lista. Elige entre superior, inferior, vestido, abrigo, calzado y accesorio."],
  ["talla=M", "Solo se puede filtrar por tipo, color, estilo y temporadas."],
])("rechaza el filtro %s", async (filtros, mensaje) => {
  const respuesta = await pedir(api, `/api/prendas?${filtros}`);
  expect(respuesta.status).toBe(400);
  expect(await respuesta.json()).toEqual({ error: mensaje });
});
