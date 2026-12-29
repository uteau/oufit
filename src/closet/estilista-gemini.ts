import { CLASES, VALORES, type Sugerencias } from "./etiquetas";
import { estilistaVacio, FalloDelEstilista, type Estilista } from "./estilista";
import {
  comoParte, conectarConGemini, FalloDeGemini, noSeEntiende, NO_SE_SABE, unoDe,
  type OpcionesDeGemini,
} from "./gemini";

const LADO_DE_INSPO = 1024;
/** Más que al etiquetar: solo la espera quien subió la inspo. */
const LIMITE_MS = 60_000;

// El dueño aprobó oufits hechos con estas instrucciones y este esquema. Cambiarlos obliga a volver
// a probar con inspos reales: ver `docs/adr/0002-elegir-prendas-por-etiquetas.md`.
const DESCRIBIR = `Esta foto muestra un conjunto de ropa que quiero recrear. Enumera las prendas que lleva puestas la persona. Si hay varias personas, solo la que más destaca. Si no hay nadie, las prendas del conjunto.
- Incluye todas las visibles, también calzado y accesorios. Una entrada por prenda; un par de zapatos es una sola. No inventes las que no se ven.
- clase: elige la que corresponde al tipo:
${Object.entries(CLASES).map(([tipo, clases]) => `  - ${tipo}: ${clases.join(", ")}`).join("\n")}
  Una polera es una camiseta. Un polerón es una sudadera o un suéter. Un jockey es una gorra. Todo chaleco sin mangas es "superior", también el acolchado.
- color: el que más superficie ocupa en la prenda.
- estampado: el dibujo de la tela.
Si no puedes saber un dato, responde "${NO_SE_SABE}". Si no hay ropa, responde una lista vacía.`;

const RASGOS = {
  tipo: unoDe(VALORES.tipo),
  clase: unoDe(VALORES.clase),
  color: unoDe(VALORES.color),
  estampado: unoDe(VALORES.estampado),
};
const PIEZAS = {
  type: "object",
  properties: {
    piezas: {
      type: "array",
      items: { type: "object", properties: RASGOS, required: Object.keys(RASGOS) },
    },
  },
  required: ["piezas"],
};

/** Las piezas de la respuesta. Lanza si no las trae. */
function leerPiezas(datos: unknown): Sugerencias[] {
  const { piezas } = datos as { piezas?: unknown };
  if (!Array.isArray(piezas)) throw noSeEntiende();
  return piezas.filter((una) => typeof una === "object" && una !== null);
}

/** Una petición por inspo. Sin key, o con un modelo que no es gratuito, no está disponible. */
export function crearEstilistaDeGemini(opciones: OpcionesDeGemini): Estilista {
  const gemini = conectarConGemini(
    { limiteMs: LIMITE_MS, ...opciones },
    "No se pueden recrear inspos",
  );
  if (typeof gemini === "string") return { ...estilistaVacio, impedimento: gemini };

  return {
    impedimento: null,

    async describir(inspo) {
      const partes = [await comoParte(inspo, LADO_DE_INSPO), { text: DESCRIBIR }];
      try {
        return leerPiezas(await gemini.preguntar(partes, PIEZAS, "piezas"));
      } catch (causa) {
        if (!(causa instanceof FalloDeGemini)) throw causa;
        throw new FalloDelEstilista(causa.message, { cause: causa });
      }
    },
  };
}
