import type { Foto } from "./foto";

/** Convierte una foto original en una foto de catálogo. */
export interface Fotografo {
  /** Lanza `FalloDelFotografo` cuando puede explicarle el problema al dueño. */
  fotografiar(original: Foto): Promise<Foto>;
}

/** Su mensaje está en español y se le muestra al dueño tal cual. */
export class FalloDelFotografo extends Error {}
