import type { Campo } from "./etiquetas";
import type { Foto } from "./foto";

/** Lo que propone un Etiquetador. El clóset descarta lo que no esté en las listas. */
export type Sugerencias = { [C in Campo]?: unknown };

/** Sugiere etiquetas a partir de una foto de catálogo. */
export interface Etiquetador {
  /**
   * Lo que devuelve sustituye a todas las sugerencias anteriores: un campo ausente queda vacío.
   * Con null, o si falla, las anteriores se conservan. El clóset espera la respuesta:
   * debe llegar en un tiempo acotado. El error queda en el registro: no debe llevar secretos.
   */
  sugerir(foto: Foto): Promise<Sugerencias | null>;
}

/** Para usar oufit sin IA: las etiquetas se ponen a mano. */
export const etiquetadorVacio: Etiquetador = {
  sugerir: async () => null,
};
