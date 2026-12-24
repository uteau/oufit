import type { Estado } from "@/closet/closet";
import type { Etiquetas } from "@/closet/etiquetas";

/** Lo que la API entrega a la interfaz. Del servidor solo toma tipos. */
export interface PrendaJson {
  id: string;
  creadaEn: string;
  estado: Estado;
  /** Mensaje para mostrar tal cual si el estado es `error`; si no, null. */
  error: string | null;
  fotos: { original: string; catalogo: string | null };
  /** Las mismas fotos, ligeras: para la cuadrícula y otros cuadros pequeños. */
  miniaturas: { original: string; catalogo: string | null };
  /** Si la IA aún puede sugerir etiquetas para esta foto. La prenda ya está `lista`. */
  etiquetando: boolean;
  etiquetas: Etiquetas;
}

export interface ListaJson {
  prendas: PrendaJson[];
}

/** Identificadores de prendas: las que se pueden completar o las que se pide completar. */
export interface PorCompletarJson {
  prendas: string[];
}

export interface ErrorJson {
  error: string;
}

const PESO_MAXIMO_MB = 20;
export const PESO_MAXIMO = PESO_MAXIMO_MB * 1024 * 1024;
export const MENSAJE_PESO = `La foto pesa demasiado. El máximo es ${PESO_MAXIMO_MB} MB.`;
