import type { Sugerencias } from "./etiquetas";
import type { Foto } from "./foto";

/** Sugiere etiquetas a partir de una foto de catálogo. */
export interface Etiquetador {
  /**
   * Lo que devuelve sustituye a todas las sugerencias anteriores: un campo ausente queda vacío.
   * Con null, o si falla, las anteriores se conservan. Las demás prendas esperan
   * su turno: debe responder en un tiempo acotado. El error queda en el registro: no debe llevar secretos.
   */
  sugerir(foto: Foto): Promise<Sugerencias | null>;
}

/** Para usar oufit sin IA: las etiquetas se ponen a mano. */
export const etiquetadorVacio: Etiquetador = {
  sugerir: async () => null,
};
