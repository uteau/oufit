import type { ErrorJson } from "@/api/contrato";

const SIN_CONEXION =
  "No pudimos conectar con oufit. Revisa que la computadora esté encendida y en el mismo wifi.";
const FALLO_DEL_SERVIDOR = "Algo falló en oufit. Inténtalo de nuevo.";

/** La API respondió con un error; su mensaje se puede mostrar tal cual. */
class ErrorDeApi extends Error {
  constructor(mensaje: string, readonly estado: number) {
    super(mensaje);
  }
}

export async function pedirApi<T>(ruta: string, init?: RequestInit): Promise<T> {
  const respuesta = await fetch(ruta, init);
  if (respuesta.status === 204) return undefined as T;
  if (respuesta.ok) return (await respuesta.json()) as T;
  const cuerpo = (await respuesta.json().catch(() => null)) as ErrorJson | null;
  throw new ErrorDeApi(cuerpo?.error ?? FALLO_DEL_SERVIDOR, respuesta.status);
}

/** Qué decirle al dueño cuando `pedirApi` falla. */
export const mensajeDe = (causa: unknown) =>
  causa instanceof ErrorDeApi ? causa.message : SIN_CONEXION;

/** El código HTTP con que respondió la API, o null si no llegó a responder. */
export const estadoDe = (causa: unknown) => (causa instanceof ErrorDeApi ? causa.estado : null);
