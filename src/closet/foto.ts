import sharp from "sharp";

/** Formatos admitidos, con el tipo con que se sirven. La clave es también la extensión en disco. */
export const TIPOS_DE_FOTO = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
} as const;

export type FormatoDeFoto = keyof typeof TIPOS_DE_FOTO;

export interface Foto {
  bytes: Uint8Array<ArrayBuffer>;
  formato: FormatoDeFoto;
}

export class FotoNoAdmitida extends Error {}

/** Comprueba, abriendo la imagen de verdad, que los bytes son una foto admitida y completa. */
export async function reconocerFoto(bytes: Uint8Array<ArrayBuffer>): Promise<Foto> {
  try {
    // "truncated" tolera las rarezas de algunas cámaras, pero no un archivo cortado.
    const imagen = sharp(bytes, { failOn: "truncated" });
    const { format } = await imagen.metadata();
    if (format in TIPOS_DE_FOTO) {
      await imagen.resize(64).toBuffer();
      return { bytes, formato: format as FormatoDeFoto };
    }
  } catch (causa) {
    throw new FotoNoAdmitida("La imagen no se puede abrir", { cause: causa });
  }
  throw new FotoNoAdmitida("Formato no admitido");
}
