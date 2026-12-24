import sharp from "sharp";
import { FalloDelFotografo, type Fotografo } from "./fotografo";

/** Píxeles RGB de 8 bits, sin relleno entre filas. */
export interface Imagen {
  pixeles: Uint8Array;
  ancho: number;
  alto: number;
}

interface Zona {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Separa la prenda del fondo. */
export interface Recortador {
  /** Un valor por píxel: 0 es fondo y 255 es prenda. */
  recortar(imagen: Imagen): Promise<Uint8Array>;
}

const LIENZO = { ancho: 1200, alto: 1600 };
/** El mismo de `--fondo-foto` en la interfaz. */
const FONDO = "#f1f1ef";
/** Lo que la prenda puede ocupar del lienzo, en cada dirección. */
const OCUPACION = 0.8;
/** Trabajar a más resolución que esta no mejora una foto del tamaño del lienzo. */
const LADO_MAXIMO = 2400;
const SOMBRA = { desplazamiento: 18, difuminado: 16, opacidad: 0.24 };
/** Tope de la corrección de luz: aclara como mucho un 10 %. */
const GANANCIA_MAXIMA = 1.1;
const BRILLO_OBJETIVO = 240;
/** Por debajo de esta parte de la foto, lo encontrado es ruido y no una prenda. */
const AREA_MINIMA = 0.005;
/** Una pieza suelta se conserva si llega a esta parte de la mayor, como el otro zapato de un par. */
const PIEZA_MINIMA = 0.05;
/** Con menos opacidad que esta, un píxel es fondo. */
const OPACIDAD_MINIMA = 16;

/** Recorta y compone en esta máquina. Cada píxel de la prenda sale de la foto original. */
export function crearFotografoLocal(recortador: Recortador): Fotografo {
  return {
    async fotografiar(original) {
      const imagen = await abrir(original.bytes);
      const mascara = quitarMotas(imagen, await recortador.recortar(imagen));
      const zona = encuadrar(imagen, mascara);
      const ganancia = medirGanancia(imagen, mascara);
      const bytes = await componer(await recortarPrenda(imagen, mascara, zona, ganancia));
      return { bytes: new Uint8Array(bytes), formato: "jpeg" };
    },
  };
}

async function abrir(bytes: Uint8Array): Promise<Imagen> {
  const { data, info } = await sharp(bytes, { failOn: "truncated" })
    .autoOrient()
    .resize(LADO_MAXIMO, LADO_MAXIMO, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: FONDO })
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { pixeles: data, ancho: info.width, alto: info.height };
}

/** Borra las piezas sueltas pequeñas, que descuadrarían la prenda. */
function quitarMotas({ ancho, alto }: Imagen, mascara: Uint8Array): Uint8Array {
  const total = ancho * alto;
  const piezaDe = new Uint32Array(total); // 0 es fondo
  const areas = [0];
  const porVisitar = new Uint32Array(total);
  for (let inicio = 0; inicio < total; inicio++) {
    if (piezaDe[inicio] || mascara[inicio]! < OPACIDAD_MINIMA) continue;
    const pieza = areas.length;
    let pendientes = 0;
    let area = 0;
    const visitar = (i: number) => {
      if (piezaDe[i] || mascara[i]! < OPACIDAD_MINIMA) return;
      piezaDe[i] = pieza;
      porVisitar[pendientes++] = i;
    };
    visitar(inicio);
    while (pendientes > 0) {
      const i = porVisitar[--pendientes]!;
      const x = i % ancho;
      area++;
      if (x > 0) visitar(i - 1);
      if (x < ancho - 1) visitar(i + 1);
      if (i >= ancho) visitar(i - ancho);
      if (i < total - ancho) visitar(i + ancho);
    }
    areas.push(area);
  }
  const minima = areas.reduce((a, b) => Math.max(a, b)) * PIEZA_MINIMA;
  return mascara.map((valor, i) => (piezaDe[i] && areas[piezaDe[i]]! >= minima ? valor : 0));
}

/** El rectángulo que ocupa la prenda. */
function encuadrar({ ancho, alto }: Imagen, mascara: Uint8Array): Zona {
  let [izquierda, arriba, derecha, abajo, area] = [ancho, alto, 0, 0, 0];
  for (let y = 0; y < alto; y++)
    for (let x = 0; x < ancho; x++) {
      if (mascara[y * ancho + x]! < 128) continue;
      area++;
      if (x < izquierda) izquierda = x;
      if (x >= derecha) derecha = x + 1;
      if (y < arriba) arriba = y;
      abajo = y + 1;
    }
  if (area < ancho * alto * AREA_MINIMA)
    throw new FalloDelFotografo(
      "No encontramos una prenda en la foto. Prueba con otra sobre una superficie lisa que contraste.",
    );
  return { left: izquierda, top: arriba, width: derecha - izquierda, height: abajo - arriba };
}

/**
 * Cuánto aclarar la prenda para que sus zonas más claras se acerquen al objetivo.
 * Es la misma ganancia para los tres canales, así que no cambia el tono.
 */
function medirGanancia({ pixeles }: Imagen, mascara: Uint8Array): number {
  const histograma = new Uint32Array(256);
  let total = 0;
  for (let i = 0; i < mascara.length; i++) {
    if (mascara[i]! < 250) continue;
    histograma[Math.max(pixeles[i * 3]!, pixeles[i * 3 + 1]!, pixeles[i * 3 + 2]!)]!++;
    total++;
  }
  let brillo = 255;
  for (let vistos = histograma[255]!; brillo > 1 && vistos < total * 0.01; )
    vistos += histograma[--brillo]!;
  return Math.min(GANANCIA_MAXIMA, Math.max(1, BRILLO_OBJETIVO / brillo));
}

/** La prenda sola, con transparencia, a su tamaño final. */
function recortarPrenda(
  { pixeles, ancho, alto }: Imagen,
  mascara: Uint8Array,
  zona: Zona,
  ganancia: number,
): Promise<Buffer> {
  const rgba = Buffer.alloc(ancho * alto * 4);
  for (let i = 0; i < mascara.length; i++) {
    for (let c = 0; c < 3; c++) rgba[i * 4 + c] = Math.min(255, pixeles[i * 3 + c]! * ganancia);
    rgba[i * 4 + 3] = mascara[i]!;
  }
  return sharp(rgba, { raw: { width: ancho, height: alto, channels: 4 } })
    .extract(zona)
    .resize(LIENZO.ancho * OCUPACION, LIENZO.alto * OCUPACION, { fit: "inside" })
    .png({ compressionLevel: 1 })
    .toBuffer();
}

async function componer(prenda: Buffer): Promise<Buffer> {
  const { width, height } = await sharp(prenda).metadata();
  const left = Math.round((LIENZO.ancho - width) / 2);
  const top = Math.round((LIENZO.alto - height) / 2);

  const { data: silueta, info } = await sharp(prenda)
    .extractChannel("alpha")
    .extend({
      left,
      right: LIENZO.ancho - width - left,
      top: top + SOMBRA.desplazamiento,
      bottom: LIENZO.alto - height - top - SOMBRA.desplazamiento,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .blur(SOMBRA.difuminado)
    .raw()
    .toBuffer({ resolveWithObject: true });
  // Negro con la transparencia de la silueta difuminada.
  const sombra = Buffer.alloc(LIENZO.ancho * LIENZO.alto * 4);
  for (let i = 0; i < LIENZO.ancho * LIENZO.alto; i++)
    sombra[i * 4 + 3] = silueta[i * info.channels]! * SOMBRA.opacidad;

  const lienzo = { width: LIENZO.ancho, height: LIENZO.alto };
  return sharp({ create: { ...lienzo, channels: 3, background: FONDO } })
    .composite([{ input: sombra, raw: { ...lienzo, channels: 4 } }, { input: prenda, left, top }])
    .jpeg({ quality: 90, chromaSubsampling: "4:4:4" })
    .toBuffer();
}
