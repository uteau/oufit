import type { Foto } from "./foto";

export interface Sugerencias {
  tipo?: "superior" | "inferior" | "vestido" | "abrigo" | "calzado" | "accesorio";
  color?: string;
  estilo?: "casual" | "formal" | "deportivo" | "elegante";
  temporadas?: Array<"primavera" | "verano" | "otoño" | "invierno">;
}

/** Sugiere etiquetas a partir de una foto. Un campo ausente significa "sin sugerencia". */
export interface Etiquetador {
  sugerir(foto: Foto): Promise<Sugerencias>;
}

export const etiquetadorVacio: Etiquetador = {
  sugerir: async () => ({}),
};
