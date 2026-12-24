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

export interface Comparacion {
  inspo: Foto;
  /** Con los identificadores de las prendas que se ofrecen para cada pieza, al menos una. */
  piezas: { vista: Vista; candidatas: string[] }[];
  /** La foto de catálogo de cada prenda ofrecida, por su identificador. */
  fotos: Map<string, Foto>;
}

/** `pieza` es su posición en `Comparacion.piezas`; `prenda`, una de sus candidatas o null. */
export interface Eleccion {
  pieza: number;
  prenda: string | null;
}

/**
 * Elige prendas para recrear una inspo. Sus respuestas no son de fiar: el clóset descarta lo que
 * no esté en las listas o no se haya ofrecido. Debe responder en un tiempo acotado, y lanza
 * `FalloDelEstilista` cuando puede explicarle el problema al dueño. Sus errores no llevan secretos.
 */
export interface Estilista {
  /** Por qué no puede recrear, o null si puede. */
  impedimento: Impedimento | null;
  /** Las piezas que se ven en la inspo. */
  describir(inspo: Foto): Promise<Sugerencias[]>;
  comparar(comparacion: Comparacion): Promise<Eleccion[]>;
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
  comparar: noDisponible,
};
