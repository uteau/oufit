import type { Sugerencias } from "./etiquetas";
import type { Foto } from "./foto";

/** Sugiere etiquetas a partir de una foto de catálogo. */
export interface Etiquetador {
  /**
   * Lo que devuelve sustituye a todas las sugerencias anteriores: un campo ausente queda vacío.
   * Si el dueño pidió completar, solo llena los campos vacíos.
   * Con null, o si falla, las anteriores se conservan. Las demás prendas esperan
   * su turno: debe responder en un tiempo acotado. El error queda en el registro: no debe llevar secretos.
   * Lanza `EtiquetadorAgotado` si no tiene sentido enviar más fotos por ahora.
   */
  sugerir(foto: Foto): Promise<Sugerencias | null>;
  /** Si nunca sugiere nada: no tiene sentido ofrecer que complete etiquetas. */
  readonly inactivo?: boolean;
}

/** Con las demás prendas fallaría igual: se alcanzó el límite de uso o la key no sirve. */
export class EtiquetadorAgotado extends Error {}

/** Para usar oufit sin IA: las etiquetas se ponen a mano. */
export const etiquetadorVacio: Etiquetador = {
  sugerir: async () => null,
  inactivo: true,
};
