/** La parte de la foto que se conserva: dónde está cada borde, de 0 a 1 desde la esquina de arriba a la izquierda. */
export interface Marco {
  izquierda: number;
  arriba: number;
  derecha: number;
  abajo: number;
}

export type Lado = keyof Marco;

export interface Medidas {
  ancho: number;
  alto: number;
}

export const FOTO_ENTERA: Marco = { izquierda: 0, arriba: 0, derecha: 1, abajo: 1 };

/** Con menos, no se distingue la ropa. Una foto más pequeña que esto se usa entera. */
const MINIMO_EN_PIXELES = 256;
/** En una foto enorme, además, el marco quedaría demasiado pequeño para tocarlo. */
const MINIMO_EN_FRACCION = 0.15;

const minimoDe = (pixeles: number) =>
  Math.min(1, Math.max(MINIMO_EN_FRACCION, MINIMO_EN_PIXELES / pixeles));

const entre = (minimo: number, valor: number, maximo: number) =>
  Math.min(maximo, Math.max(minimo, valor));

/** Mueve esos lados, o el marco entero si no se da ninguno, sin salirse de la foto. */
export function mover(
  marco: Marco, lados: readonly Lado[], x: number, y: number, { ancho, alto }: Medidas,
): Marco {
  const { izquierda, arriba, derecha, abajo } = marco;
  if (lados.length === 0) {
    const enX = entre(-izquierda, x, 1 - derecha);
    const enY = entre(-arriba, y, 1 - abajo);
    return {
      izquierda: izquierda + enX, derecha: derecha + enX, arriba: arriba + enY, abajo: abajo + enY,
    };
  }
  const [minimoX, minimoY] = [minimoDe(ancho), minimoDe(alto)];
  const nuevo = { ...marco };
  if (lados.includes("izquierda")) nuevo.izquierda = entre(0, izquierda + x, derecha - minimoX);
  if (lados.includes("derecha")) nuevo.derecha = entre(izquierda + minimoX, derecha + x, 1);
  if (lados.includes("arriba")) nuevo.arriba = entre(0, arriba + y, abajo - minimoY);
  if (lados.includes("abajo")) nuevo.abajo = entre(arriba + minimoY, abajo + y, 1);
  return nuevo;
}

/** De sobra para verla en pantalla; Gemini recibe menos. Un celular no puede con un lienzo de 48 MP. */
const LADO_MAXIMO = 2048;

/**
 * Lo que hay dentro del marco, en una foto nueva. Se dibuja la imagen que se ve en pantalla, así que
 * sale igual de derecha y no hereda ningún dato del archivo.
 */
export async function recortar(imagen: HTMLImageElement, marco: Marco): Promise<File> {
  const { naturalWidth, naturalHeight } = imagen;
  const x = Math.round(marco.izquierda * naturalWidth);
  const y = Math.round(marco.arriba * naturalHeight);
  const ancho = Math.round(marco.derecha * naturalWidth) - x;
  const alto = Math.round(marco.abajo * naturalHeight) - y;
  const escala = Math.min(1, LADO_MAXIMO / Math.max(ancho, alto));

  const lienzo = document.createElement("canvas");
  lienzo.width = Math.max(1, Math.round(ancho * escala));
  lienzo.height = Math.max(1, Math.round(alto * escala));
  const pincel = lienzo.getContext("2d");
  if (!pincel) throw new Error("El navegador no dio un lienzo");
  // El JPG no guarda transparencias: sin fondo, saldrían negras.
  pincel.fillStyle = "#ffffff";
  pincel.fillRect(0, 0, lienzo.width, lienzo.height);
  pincel.imageSmoothingQuality = "high";
  pincel.drawImage(imagen, x, y, ancho, alto, 0, 0, lienzo.width, lienzo.height);

  // `toBlob` espera a que el navegador esté desocupado, y Chrome a veces tarda así casi 7 segundos.
  const direccion = lienzo.toDataURL("image/jpeg", 0.9);
  if (!direccion.startsWith("data:image/jpeg")) throw new Error("El navegador no pudo crear el recorte");
  const recorte = await (await fetch(direccion)).blob();
  return new File([recorte], "inspo.jpg", { type: recorte.type });
}
