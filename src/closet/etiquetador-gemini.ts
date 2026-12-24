import sharp from "sharp";
import { etiquetadorVacio, type Etiquetador } from "./etiquetador";
import { CAMPOS, CLASES, VALORES, type Sugerencias } from "./etiquetas";
import type { Foto } from "./foto";

/**
 * Los que aceptan imágenes y tienen plan gratuito, según https://aistudio.google.com/docs/pricing
 * (consultada el 2026-12-23). Con facturación activa en el proyecto de la key, Google los cobra:
 * eso no se puede saber desde aquí. Los alias "-latest" no sirven, porque cambian de modelo.
 */
const MODELOS_GRATUITOS = [
  "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash",
];
const MODELO_POR_DEFECTO = "gemini-3.5-flash-lite";

const LADO_MAXIMO = 1024;
/** Mientras se espera a Gemini, las sugerencias de las demás prendas también esperan. */
const LIMITE_MS = 30_000;

/** Para que Gemini no tenga que inventar. No está en las listas, así que el clóset lo descarta. */
const NO_SE_SABE = "desconocido";

const INSTRUCCIONES = `Clasifica la prenda principal de la foto.
- tipo: "superior" es ropa del torso, como camisetas, camisas y suéteres; "inferior", pantalones, faldas y shorts; "vestido", vestidos y enterizos; "abrigo", chaquetas y abrigos; "calzado", cualquier zapato; "accesorio", lo demás. Todo chaleco, tejido o acolchado, es "superior", nunca "abrigo".
- clase: qué prenda es. Elige una de las que corresponden al tipo que respondiste:
${Object.entries(CLASES).map(([tipo, clases]) => `  - ${tipo}: ${clases.join(", ")}`).join("\n")}
  Una polera es una camiseta. Un polerón es una sudadera o un suéter. Una calza es un pantalón elástico y ceñido. Un enterizo es una sola pieza con piernas. Unos tacos son zapatos de tacón. Un jockey es una gorra con visera.
- color: el que más superficie ocupa en la prenda. No cuentes el fondo ni la sombra.
- estampado: el dibujo de la tela. "liso" si no tiene; "gráfico o logo", una imagen, un texto o una marca; "otro", cualquier dibujo que no esté en la lista.
- estilo: la ocasión para la que mejor sirve.
- temporadas: todas en las que se usaría con comodidad.
Si no puedes saber un dato, responde "${NO_SE_SABE}", o una lista vacía en temporadas.`;

const unoDe = (valores: readonly string[]) => ({ type: "string", enum: [...valores, NO_SE_SABE] });

const ESQUEMA = {
  type: "object",
  properties: {
    tipo: unoDe(VALORES.tipo),
    clase: unoDe(VALORES.clase),
    color: unoDe(VALORES.color),
    estampado: unoDe(VALORES.estampado),
    estilo: unoDe(VALORES.estilo),
    temporadas: { type: "array", items: { type: "string", enum: VALORES.temporadas } },
  },
  required: CAMPOS,
};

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
class FalloDeGemini extends Error {
  override name = "FalloDeGemini";
}

/** Sin key, o con un modelo que no es gratuito, no sugiere nada ni llama a Google. */
export function crearEtiquetadorDeGemini(opciones: OpcionesDeGemini): Etiquetador {
  const key = opciones.key?.trim();
  if (!key) {
    console.warn("Sin sugerencias de la IA: LLM_API_KEY está vacía. Las etiquetas se ponen a mano.");
    return etiquetadorVacio;
  }
  // Una cabecera con otros caracteres fallaría con un error que muestra la key.
  if (!/^[\x21-\x7e]+$/.test(key)) {
    console.warn("Sin sugerencias de la IA: LLM_API_KEY tiene caracteres que no son de una key.");
    return etiquetadorVacio;
  }
  const modelo = opciones.modelo?.trim() || MODELO_POR_DEFECTO;
  if (!MODELOS_GRATUITOS.includes(modelo)) {
    console.warn(
      `Sin sugerencias de la IA: LLM_MODELO debe ser uno de los gratuitos: ${MODELOS_GRATUITOS.join(", ")}.`,
    );
    return etiquetadorVacio;
  }
  const { direccion = "https://generativelanguage.googleapis.com", limiteMs = LIMITE_MS } = opciones;

  return {
    async sugerir(foto) {
      const cuerpo = JSON.stringify(await pregunta(foto));
      let respuesta: Response;
      let texto: string;
      try {
        respuesta = await fetch(`${direccion}/v1beta/models/${modelo}:generateContent`, {
          method: "POST",
          headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
          body: cuerpo,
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
      if (!respuesta.ok) throw new FalloDeGemini(explicar(respuesta.status, datos));
      return leerSugerencias(datos);
    },
  };
}

async function pregunta({ bytes }: Foto) {
  // Al convertirla se pierden los datos del celular, como el lugar donde se tomó.
  const jpeg = await sharp(bytes)
    .autoOrient()
    .resize(LADO_MAXIMO, LADO_MAXIMO, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85 })
    .toBuffer();
  return {
    contents: [
      {
        parts: [
          { inlineData: { mimeType: "image/jpeg", data: jpeg.toString("base64") } },
          { text: INSTRUCCIONES },
        ],
      },
    ],
    generationConfig: {
      responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: ESQUEMA } },
    },
  };
}

function leerJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    return undefined;
  }
}

function explicar(estado: number, datos: unknown): string {
  const error = (datos as { error?: { status?: unknown; details?: unknown } } | undefined)?.error;
  const detalles = Array.isArray(error?.details) ? (error.details as unknown[]) : [];
  const keyInvalida = detalles.some(
    (detalle) => (detalle as { reason?: unknown } | null)?.reason === "API_KEY_INVALID",
  );
  if (keyInvalida || estado === 401 || estado === 403)
    return `Gemini no aceptó la key (${estado}). Revisa LLM_API_KEY en .env.`;
  if (estado === 402)
    return "Gemini pide saldo (402): el proyecto de la key tiene facturación. Usa una key de un proyecto sin ella.";
  if (estado === 429) return "Se alcanzó el límite de uso de Gemini (429).";
  // Solo un código como INVALID_ARGUMENT: el mensaje de Google podría traer datos de la cuenta.
  const codigo =
    typeof error?.status === "string" && /^[A-Z_]{1,40}$/.test(error.status) ? ` ${error.status}` : "";
  return `Gemini respondió con un error: ${estado}${codigo}.`;
}

interface RespuestaDeGemini {
  candidates?: {
    finishReason?: string;
    content?: { parts?: { text?: string; thought?: boolean }[] };
  }[];
}

function leerSugerencias(datos: unknown): Sugerencias {
  const noSeEntiende = () => new FalloDeGemini("La respuesta de Gemini no se entiende.");
  if (typeof datos !== "object" || datos === null) throw noSeEntiende();
  // Puede responder bien y no traer etiquetas: por ejemplo, si bloqueó la foto.
  const candidata = (datos as RespuestaDeGemini).candidates?.[0];
  if (candidata?.finishReason !== "STOP")
    throw new FalloDeGemini("Gemini respondió sin etiquetas.");
  const texto = (candidata.content?.parts ?? [])
    .filter((parte) => !parte.thought)
    .map((parte) => parte.text ?? "")
    .join("");
  const sugerencias = leerJson(texto);
  if (typeof sugerencias !== "object" || sugerencias === null) throw noSeEntiende();
  return sugerencias;
}
