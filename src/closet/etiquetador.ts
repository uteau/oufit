import type { CambiosDeEtiquetas } from "./etiquetas";
import type { Foto } from "./foto";

/** Sugiere etiquetas a partir de una foto. Un campo ausente significa "sin sugerencia". */
export interface Etiquetador {
  sugerir(foto: Foto): Promise<CambiosDeEtiquetas>;
}

export const etiquetadorVacio: Etiquetador = {
  sugerir: async () => ({}),
};
