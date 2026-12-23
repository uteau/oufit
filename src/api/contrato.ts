/** Lo que la API entrega a la interfaz. Sin dependencias del servidor. */
export interface PrendaJson {
  id: string;
  creadaEn: string;
  estado: "procesando" | "lista" | "error";
  fotos: { original: string; catalogo: string | null };
}

export interface ListaJson {
  prendas: PrendaJson[];
}

export interface ErrorJson {
  error: string;
}

const PESO_MAXIMO_MB = 20;
export const PESO_MAXIMO = PESO_MAXIMO_MB * 1024 * 1024;
export const MENSAJE_PESO = `La foto pesa demasiado. El máximo es ${PESO_MAXIMO_MB} MB.`;
