import type { Sugerencias, ValorDe } from "./etiquetas";
import type { Foto } from "./foto";
import type { Impedimento } from "./gemini";

/** Lo que se ve de una pieza en la inspo. Lo que no se distingue es null. */
export interface Vista {
  tipo: ValorDe<"tipo">;
  /** Siempre de su tipo. */
  clase: ValorDe<"clase"> | null;
  color: ValorDe<"color"> | null;
  estampado: ValorDe<"estampado"> | null;
}

/**
 * Mira una inspo y dice qué piezas lleva. Sus respuestas no son de fiar: el clóset descarta lo que
 * no esté en las listas. Debe responder en un tiempo acotado, y lanza
 * `FalloDelEstilista` cuando puede explicarle el problema al dueño. Sus errores no llevan secretos.
 */
export interface Estilista {
  /** Por qué no puede recrear, o null si puede. */
  impedimento: Impedimento | null;
  /** Las piezas que se ven en la inspo. */
  describir(inspo: Foto): Promise<Sugerencias[]>;
}

/** Su mensaje está en español y se le muestra al dueño tal cual. */
export class FalloDelEstilista extends Error {}

const noDisponible = async () => {
  throw new FalloDelEstilista("Recrear una inspo necesita una key de Gemini.");
};

/** Para usar oufit sin IA: no se puede recrear, y lo demás funciona igual. */
export const estilistaVacio: Estilista = {
  impedimento: "sin_key",
  describir: noDisponible,
};
