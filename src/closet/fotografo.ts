import type { Foto } from "./foto";

/** Convierte una foto original en una foto de catálogo. */
export interface Fotografo {
  fotografiar(original: Foto): Promise<Foto>;
}

export const fotografoSinCambios: Fotografo = {
  fotografiar: async (original) => original,
};
