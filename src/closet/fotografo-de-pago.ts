import { FalloDelFotografo, type Fotografo } from "./fotografo";

/**
 * Punto de conexión para una API de imágenes de pago. En v1 está apagado y sin integrar.
 * Para integrarla, `fotografiar` debe enviar la original y devolver la foto que reciba.
 */
export const fotografoDePago: Fotografo = {
  async fotografiar() {
    throw new FalloDelFotografo("El Fotógrafo de pago todavía no está disponible en oufit.");
  },
};
