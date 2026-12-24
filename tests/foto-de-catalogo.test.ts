import sharp from "sharp";
import { expect, test } from "vitest";
import { crearFotografoLocal, type Recortador } from "@/closet/fotografo-local";
import { esperarEstado, levantarApi, pedir, subir } from "./ayudas";

const FONDO = [241, 241, 239];
const MESA = "#2040c0";

/** Sustituye al modelo: en estas fotos, todo lo que no es la mesa azul es prenda. */
const recortadorDePrueba: Recortador = {
  recortar: async ({ pixeles, ancho, alto }) =>
    Uint8Array.from({ length: ancho * alto }, (_, i) => (pixeles[i * 3 + 2]! > 150 ? 0 : 255)),
};

interface Bloque { x: number; y: number; ancho: number; alto: number; color: string }

const bloque = ({ x, y, ancho, alto, color }: Bloque) => ({
  input: { create: { width: ancho, height: alto, channels: 3 as const, background: color } },
  left: x,
  top: y,
});

const sobreLaMesa = (ancho: number, alto: number, ...prendas: Bloque[]) =>
  sharp({ create: { width: ancho, height: alto, channels: 3, background: MESA } })
    .composite(prendas.map(bloque));

async function catalogar(foto: Buffer) {
  const { api } = await levantarApi({ fotografo: crearFotografoLocal(recortadorDePrueba) });
  const { id } = await (await subir(api, new Uint8Array(foto))).json();
  const { fotos } = await esperarEstado(api, id, "lista");
  const servida = await (await pedir(api, fotos.catalogo!)).arrayBuffer();
  const { data, info } = await sharp(servida).raw().toBuffer({ resolveWithObject: true });
  const pixel = (x: number, y: number) => [...data.subarray((y * info.width + x) * 3).subarray(0, 3)];
  return { ancho: info.width, alto: info.height, pixel };
}

type Catalogo = Awaited<ReturnType<typeof catalogar>>;

const seParecen = (a: number[], b: number[], margen: number) =>
  a.every((valor, i) => Math.abs(valor - b[i]!) <= margen);

/** Los bordes de lo que tiene un color de prenda (rojo mucho mayor que azul). */
function bordes({ ancho, alto, pixel }: Catalogo) {
  let [izquierda, arriba, derecha, abajo] = [ancho, alto, 0, 0];
  for (let y = 0; y < alto; y++)
    for (let x = 0; x < ancho; x++) {
      const [r, , b] = pixel(x, y);
      if (r! - b! < 50) continue;
      izquierda = Math.min(izquierda, x); derecha = Math.max(derecha, x + 1);
      arriba = Math.min(arriba, y); abajo = Math.max(abajo, y + 1);
    }
  return { izquierda, arriba, ancho: derecha - izquierda, alto: abajo - arriba };
}

test("prendas de distinta forma y lugar en la foto comparten lienzo, fondo y centro, sin deformarse", async () => {
  const casos: Array<[Buffer, number]> = [
    // Alta y arrinconada, en una foto horizontal: 1 de ancho por 2 de alto.
    [await sobreLaMesa(800, 600, { x: 20, y: 100, ancho: 200, alto: 400, color: "#a03030" }).png().toBuffer(), 0.5],
    // Ancha y pequeña, en una foto vertical: 3 de ancho por 1 de alto.
    [await sobreLaMesa(600, 800, { x: 250, y: 650, ancho: 300, alto: 100, color: "#a03030" }).png().toBuffer(), 3],
  ];
  for (const [foto, proporcion] of casos) {
    const catalogo = await catalogar(foto);
    expect([catalogo.ancho, catalogo.alto]).toEqual([1200, 1600]);
    for (const [x, y] of [[5, 5], [1194, 5], [5, 1594], [1194, 1594]] as const)
      expect(seParecen(catalogo.pixel(x, y), FONDO, 2)).toBe(true);

    const prenda = bordes(catalogo);
    expect(prenda.ancho / prenda.alto).toBeCloseTo(proporcion, 1);
    expect(Math.abs(prenda.izquierda + prenda.ancho / 2 - 600)).toBeLessThan(6);
    expect(Math.abs(prenda.arriba + prenda.alto / 2 - 800)).toBeLessThan(6);
    expect(Math.max(prenda.ancho / 1200, prenda.alto / 1600)).toBeGreaterThan(0.7);
  }
});

test("una mota suelta no aparece ni descuadra la prenda, pero un par de zapatos se conserva entero", async () => {
  const izquierdo = { x: 100, y: 300, ancho: 150, alto: 300, color: "#a03030" };
  const derecho = { ...izquierdo, x: 350 };
  const mota = { x: 5, y: 5, ancho: 6, alto: 6, color: "#a03030" };

  const { ancho, alto } = bordes(
    await catalogar(await sobreLaMesa(600, 800, izquierdo, derecho, mota).png().toBuffer()),
  );

  // El par ocupa 400 × 300; con la mota serían 495 × 595.
  expect(ancho / alto).toBeCloseTo(4 / 3, 1);
});

test("la prenda conserva su color y su estampado", async () => {
  const catalogo = await catalogar(
    await sobreLaMesa(600, 800,
      { x: 100, y: 200, ancho: 200, alto: 400, color: "#a03030" },
      { x: 300, y: 200, ancho: 200, alto: 400, color: "#286428" },
    ).png().toBuffer(),
  );
  expect(seParecen(catalogo.pixel(400, 800), [160, 48, 48], 20)).toBe(true);
  expect(seParecen(catalogo.pixel(800, 800), [40, 100, 40], 20)).toBe(true);
});

test("una prenda negra sigue siendo negra", async () => {
  const catalogo = await catalogar(
    await sobreLaMesa(600, 800, { x: 100, y: 200, ancho: 400, alto: 400, color: "#181818" }).png().toBuffer(),
  );
  expect(seParecen(catalogo.pixel(600, 800), [24, 24, 24], 6)).toBe(true);
});

test("la prenda proyecta una sombra suave hacia abajo", async () => {
  const catalogo = await catalogar(
    await sobreLaMesa(600, 800, { x: 200, y: 300, ancho: 200, alto: 200, color: "#a03030" }).png().toBuffer(),
  );
  const { arriba, alto } = bordes(catalogo);
  const [debajo] = catalogo.pixel(600, arriba + alto + 15);
  const [encima] = catalogo.pixel(600, arriba - 15);
  expect(debajo!).toBeLessThan(encima!);
  expect(debajo!).toBeGreaterThan(150);
});

test("aplica la orientación de la foto del celular antes de recortar", async () => {
  // Los píxeles están acostados; la marca 6 indica girarlos a la derecha para verla de pie.
  const catalogo = await catalogar(
    await sobreLaMesa(800, 600, { x: 200, y: 200, ancho: 400, alto: 200, color: "#a03030" })
      .withMetadata({ orientation: 6 }).jpeg().toBuffer(),
  );
  const { ancho, alto } = bordes(catalogo);
  expect(ancho / alto).toBeCloseTo(0.5, 1);
});

test("si no hay ninguna prenda en la foto, lo explica y conserva la original", async () => {
  const { api } = await levantarApi({ fotografo: crearFotografoLocal(recortadorDePrueba) });
  const foto = new Uint8Array(await sobreLaMesa(600, 800).png().toBuffer());
  const { id } = await (await subir(api, foto)).json();

  const prenda = await esperarEstado(api, id, "error");

  expect(prenda.error).toBe(
    "No encontramos una prenda en la foto. Prueba con otra sobre una superficie lisa que contraste.",
  );
  expect(new Uint8Array(await (await pedir(api, prenda.fotos.original)).arrayBuffer())).toEqual(foto);
});
