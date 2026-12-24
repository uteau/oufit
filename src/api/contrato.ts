import type { Estado } from "@/closet/closet";
import type { Vista } from "@/closet/estilista";
import type { Etiquetas } from "@/closet/etiquetas";
import type { EstadoDeOufit, MotivoDeHueco } from "@/closet/oufits";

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
  /** En cuántos oufits guardados está. */
  oufits: number;
}

export interface ListaJson {
  prendas: PrendaJson[];
}

/** Se nombra por su lugar en `OufitJson.piezas`. Una de las dos, `prenda` o `hueco`, siempre es null. */
export interface PiezaJson {
  /** Lo que se vio en la inspo. */
  vista: Vista;
  /** Lo mismo, para mostrar tal cual: "un blazer negro". */
  enLaInspo: string;
  prenda: PrendaJson | null;
  /** En qué se aparta la prenda de la inspo, para mostrar tal cual. Null si en nada. */
  diferencia: string | null;
  /** `texto` se muestra tal cual: dice qué falta o qué pasó. */
  hueco: { motivo: MotivoDeHueco; texto: string } | null;
}

/** Lo que se puede poner en una pieza, sin las prendas que ya están en otra del mismo oufit. */
export interface OpcionesJson {
  /** De la más parecida a la menos. */
  candidatas: PrendaJson[];
  /** Las demás del mismo tipo. */
  resto: PrendaJson[];
}

export interface OufitJson {
  id: string;
  creadoEn: string;
  estado: EstadoDeOufit;
  /** Mensaje para mostrar tal cual si el estado es `error`; si no, null. */
  error: string | null;
  /**
   * Si las prendas se eligieron por sus etiquetas, sin comparar las fotos: el motivo, para mostrar
   * tal cual. Null si se compararon, y mientras no esté `listo`.
   */
  sinComparar: string | null;
  guardado: boolean;
  inspo: string;
  /** La misma inspo, ligera: para la lista de guardados. */
  miniatura: string;
  /** Vacías hasta que esté `listo`. En el orden en que se muestran. */
  piezas: PiezaJson[];
  /** Si el dueño puso o quitó alguna prenda desde que se recreó. */
  cambiadoAMano: boolean;
  /** Cuántas prendas no participaron, y por qué. */
  fuera: { sinFoto: number; sinTipo: number };
}

export interface OufitsJson {
  /** Por qué no se puede recrear, para mostrar tal cual. Null si se puede; si no, solo ver lo que haya. */
  impedimento: { titulo: string; texto: string } | null;
  /** El último oufit recreado que aún no se guarda. */
  sinGuardar: OufitJson | null;
  /** Del más nuevo al más antiguo. */
  guardados: OufitJson[];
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
export const MENSAJE_FORMATO =
  "Ese archivo no es una foto que podamos usar. Prueba con una en JPG, PNG o WebP.";
