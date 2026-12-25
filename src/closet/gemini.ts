import sharp from "sharp";
import type { Foto } from "./foto";

/**
 * Los que aceptan imágenes y tienen plan gratuito, según https://aistudio.google.com/docs/pricing
 * (consultada el 2026-12-23). Con facturación activa en el proyecto de la key, Google los cobra:
 * eso no se puede saber desde aquí. Los alias "-latest" no sirven, porque cambian de modelo.
 */
export const MODELOS_GRATUITOS = [
  "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash",
];
const MODELO_POR_DEFECTO = "gemini-3.5-flash-lite";

/** Por qué no se puede usar Gemini: algo falta o sobra en `.env`. */
export type Impedimento = "sin_key" | "key_mal_copiada" | "modelo_no_admitido";

/** Quien pregunta decide si necesita más. */
const LIMITE_MS = 30_000;

export interface OpcionesDeGemini {
  key: string | undefined;
  /** Uno de los gratuitos. Si falta, el modelo por defecto. */
  modelo?: string | undefined;
  /** Las pruebas la cambian por un servidor local. */
  direccion?: string;
  limiteMs?: number;
}

/**
 * Su mensaje acaba en el registro. Nunca lleva la key ni el texto del error original,
 * que podría contenerla.
 */
export class FalloDeGemini extends Error {
  override name = "FalloDeGemini";
  /** `sinServicio`: por el límite de uso, la key o el saldo, así que otra petición fallaría igual. */
  constructor(mensaje: string, readonly sinServicio = false) {
    super(mensaje);
  }
}

export type Parte = { text: string } | { inlineData: { mimeType: string; data: string } };

export interface Gemini {
  /**
   * Una petición, sin reintentos: los fallidos también gastan el cupo gratuito.
   * Devuelve el JSON que escribió Gemini, sin comprobar que siga el esquema.
   * Lanza `FalloDeGemini`; `busca` dice qué faltó si respondió sin nada, como "etiquetas".
   */
  preguntar(partes: Parte[], esquema: object, busca: string): Promise<unknown>;
}

/**
 * La conexión que comparten las piezas de IA. Si algo impide usarla, dice qué y avisa en el
 * registro; `sinElla` es lo que deja de funcionar.
 */
export function conectarConGemini(
  opciones: OpcionesDeGemini, sinElla: string,
): Gemini | Impedimento {
  const key = opciones.key?.trim();
  if (!key) {
    console.warn(`${sinElla}: LLM_API_KEY está vacía.`);
    return "sin_key";
  }
  // Una cabecera con otros caracteres fallaría con un error que muestra la key.
  if (!/^[\x21-\x7e]+$/.test(key)) {
    console.warn(`${sinElla}: LLM_API_KEY tiene caracteres que no son de una key.`);
    return "key_mal_copiada";
  }
  const modelo = opciones.modelo?.trim() || MODELO_POR_DEFECTO;
  if (!MODELOS_GRATUITOS.includes(modelo)) {
    console.warn(
      `${sinElla}: LLM_MODELO debe ser uno de los gratuitos: ${MODELOS_GRATUITOS.join(", ")}.`,
    );
    return "modelo_no_admitido";
  }
  const { direccion = "https://generativelanguage.googleapis.com", limiteMs = LIMITE_MS } = opciones;

  return {
    async preguntar(partes, esquema, busca) {
      let respuesta: Response;
      let texto: string;
      try {
        respuesta = await fetch(`${direccion}/v1beta/models/${modelo}:generateContent`, {
          method: "POST",
          headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: partes }],
            generationConfig: {
              responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: esquema } },
            },
          }),
          // Una redirección se llevaría la key a otra dirección.
          redirect: "error",
          signal: AbortSignal.timeout(limiteMs),
        });
        texto = await respuesta.text();
      } catch (causa) {
        const lento = causa instanceof Error && causa.name === "TimeoutError";
        throw new FalloDeGemini(
          lento ? "Gemini tardó demasiado en responder." : "No se pudo conectar con Gemini.",
        );
      }
      const datos = leerJson(texto);
      if (!respuesta.ok) throw explicar(respuesta.status, datos);
      return leerRespuesta(datos, busca);
    },
  };
}

/** La foto como se envía: derecha, reducida y sin los datos del celular, como el lugar. */
export async function comoParte({ bytes }: Foto, ladoMaximo: number): Promise<Parte> {
  const jpeg = await sharp(bytes)
    .autoOrient()
    .resize(ladoMaximo, ladoMaximo, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85 })
    .toBuffer();
  return { inlineData: { mimeType: "image/jpeg", data: jpeg.toString("base64") } };
}

/** Para que Gemini no tenga que inventar. No está en las listas, así que el clóset lo descarta. */
export const NO_SE_SABE = "desconocido";

export const unoDe = (valores: readonly string[]) => ({
  type: "string", enum: [...valores, NO_SE_SABE],
});

export const noSeEntiende = () => new FalloDeGemini("La respuesta de Gemini no se entiende.");

function leerJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    return undefined;
  }
}

function explicar(estado: number, datos: unknown): FalloDeGemini {
  const error = (datos as { error?: { status?: unknown; details?: unknown } } | undefined)?.error;
  const detalles = Array.isArray(error?.details) ? (error.details as unknown[]) : [];
  const keyInvalida = detalles.some(
    (detalle) => (detalle as { reason?: unknown } | null)?.reason === "API_KEY_INVALID",
  );
  if (keyInvalida || estado === 401 || estado === 403)
    return new FalloDeGemini(
      `Gemini no aceptó la key (${estado}). Revisa LLM_API_KEY en el archivo .env de la computadora y reinicia oufit.`,
      true,
    );
  if (estado === 402)
    return new FalloDeGemini(
      "Gemini pide saldo (402): el proyecto de la key tiene facturación. Usa una key de un proyecto sin ella.",
      true,
    );
  if (estado === 429)
    return new FalloDeGemini(
      "Se alcanzó el límite de uso de Gemini (429). Prueba en unos minutos o, si sigue igual, mañana.",
      true,
    );
  // Solo un código como INVALID_ARGUMENT: el mensaje de Google podría traer datos de la cuenta.
  const codigo =
    typeof error?.status === "string" && /^[A-Z_]{1,40}$/.test(error.status) ? ` ${error.status}` : "";
  if (estado >= 500)
    return new FalloDeGemini(
      `Gemini no está disponible en este momento (${estado}${codigo}). Prueba más tarde.`,
    );
  return new FalloDeGemini(`Gemini respondió con un error: ${estado}${codigo}.`);
}

interface RespuestaDeGemini {
  candidates?: {
    finishReason?: string;
    content?: { parts?: { text?: string; thought?: boolean }[] };
  }[];
}

/** El JSON que escribió Gemini. */
function leerRespuesta(datos: unknown, busca: string): unknown {
  if (typeof datos !== "object" || datos === null) throw noSeEntiende();
  // Puede responder bien y no traer nada: por ejemplo, si bloqueó la foto.
  const candidata = (datos as RespuestaDeGemini).candidates?.[0];
  if (candidata?.finishReason !== "STOP") throw new FalloDeGemini(`Gemini respondió sin ${busca}.`);
  const texto = (candidata.content?.parts ?? [])
    .filter((parte) => !parte.thought)
    .map((parte) => parte.text ?? "")
    .join("");
  const escrito = leerJson(texto);
  if (typeof escrito !== "object" || escrito === null) throw noSeEntiende();
  return escrito;
}
