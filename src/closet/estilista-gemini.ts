import { CLASES, VALORES, type Sugerencias } from "./etiquetas";
import { estilistaVacio, FalloDelEstilista, type Estilista, type Vista } from "./estilista";
import {
  comoParte, conectarConGemini, FalloDeGemini, noSeEntiende, NO_SE_SABE, unoDe,
  type OpcionesDeGemini, type Parte,
} from "./gemini";

const LADO_DE_INSPO = 1024;
/** Van muchas en la misma petición. */
const LADO_DE_PRENDA = 512;
/** Comparar envía varias fotos, y solo la espera quien subió la inspo. */
const LIMITE_MS = 60_000;

const NINGUNA = "ninguna";

// El dueño aprobó oufits hechos con estas instrucciones y estos esquemas: ver el ticket 01 de
// `.scratch/recrear-oufits/`. Cambiarlos obliga a volver a probar con inspos reales.
const DESCRIBIR = `Esta foto muestra un conjunto de ropa que quiero recrear. Enumera las prendas que lleva puestas la persona. Si hay varias personas, solo la que más destaca. Si no hay nadie, las prendas del conjunto.
- Incluye todas las visibles, también calzado y accesorios. Una entrada por prenda; un par de zapatos es una sola. No inventes las que no se ven.
- clase: elige la que corresponde al tipo:
${Object.entries(CLASES).map(([tipo, clases]) => `  - ${tipo}: ${clases.join(", ")}`).join("\n")}
  Una polera es una camiseta. Un polerón es una sudadera o un suéter. Un jockey es una gorra. Todo chaleco sin mangas es "superior", también el acolchado.
- color: el que más superficie ocupa en la prenda.
- estampado: el dibujo de la tela.
Si no puedes saber un dato, responde "${NO_SE_SABE}". Si no hay ropa, responde una lista vacía.`;

const COMPARAR = `La primera foto es un conjunto de ropa que quiero recrear con mis prendas. Después vienen fotos de mis prendas, cada una con su código, y la lista de piezas del conjunto con los códigos que puedes usar en cada una.
Para cada pieza, elige la prenda que mejor ocupa su lugar. Decide en este orden:
1. Clase y largo: tienen que coincidir. Un short nunca reemplaza un pantalón largo, ni una polera reemplaza una camisa. Sí se reemplazan entre sí prendas que se usan igual, como un jean y un pantalón largo, o unas botas y unos zapatos cerrados.
2. Color: entre las que cumplen lo anterior, la de color más parecido. Un color cercano sirve; una prenda de otra clase o largo no sirve aunque tenga el mismo color.
3. Corte y estampado: para desempatar. Una prenda con un gráfico grande no reemplaza una lisa.
- Si ninguna cumple, responde "${NINGUNA}". Es mejor dejar un hueco que proponer algo que cambia el conjunto.
- No uses la misma prenda en dos piezas.
- motivo: una frase corta, en español, que diga en qué se parece o por qué ninguna sirve.
Responde una elección por cada pieza.`;

const listaDe = (nombre: string, properties: Record<string, object>) => ({
  type: "object",
  properties: {
    [nombre]: { type: "array", items: { type: "object", properties, required: Object.keys(properties) } },
  },
  required: [nombre],
});

const PIEZAS = listaDe("piezas", {
  tipo: unoDe(VALORES.tipo),
  clase: unoDe(VALORES.clase),
  color: unoDe(VALORES.color),
  estampado: unoDe(VALORES.estampado),
});

const eleccionesEntre = (codigos: string[]) =>
  listaDe("elecciones", {
    pieza: { type: "integer" },
    // No se usa, pero va antes de elegir para que la elección siga a la explicación.
    motivo: { type: "string" },
    prenda: { type: "string", enum: [...codigos, NINGUNA] },
  });

/** Los objetos de la lista con ese nombre. Lanza si la respuesta no la trae. */
function leerLista(datos: unknown, nombre: string): Record<string, unknown>[] {
  const lista = (datos as Record<string, unknown>)[nombre];
  if (!Array.isArray(lista)) throw noSeEntiende();
  return lista.filter((uno) => typeof uno === "object" && uno !== null);
}

const rasgosDe = ({ tipo, clase, color, estampado }: Vista) =>
  [clase ?? tipo, color, estampado].filter(Boolean).join(", ");

/** Cada paso es una sola petición. Sin key, o con un modelo que no es gratuito, no está disponible. */
export function crearEstilistaDeGemini(opciones: OpcionesDeGemini): Estilista {
  const gemini = conectarConGemini(
    { limiteMs: LIMITE_MS, ...opciones },
    "No se pueden recrear inspos",
  );
  if (typeof gemini === "string") return { ...estilistaVacio, impedimento: gemini };

  const conexion = gemini;

  /** La lista con ese nombre en la respuesta. */
  async function preguntar(partes: Parte[], esquema: object, lista: string) {
    try {
      return leerLista(await conexion.preguntar(partes, esquema, lista), lista);
    } catch (causa) {
      if (!(causa instanceof FalloDeGemini)) throw causa;
      throw new FalloDelEstilista(causa.message, { cause: causa });
    }
  }

  return {
    impedimento: null,

    async describir(inspo) {
      const partes = [await comoParte(inspo, LADO_DE_INSPO), { text: DESCRIBIR }];
      return (await preguntar(partes, PIEZAS, "piezas")) as Sugerencias[];
    },

    async comparar({ inspo, piezas, fotos }) {
      const ids = [...new Set(piezas.flatMap(({ candidatas }) => candidatas))];
      // Un código corto se copia mejor que un identificador.
      const codigo = (id: string) => `P${ids.indexOf(id) + 1}`;
      const conCodigo = ids.map(async (id) => [
        { text: `Prenda ${codigo(id)}:` },
        await comoParte(fotos.get(id)!, LADO_DE_PRENDA),
      ]);
      const lista = piezas.map(
        ({ vista, candidatas }, i) =>
          `Pieza ${i + 1}: ${rasgosDe(vista)}. Puedes usar: ${candidatas.map(codigo).join(", ")}.`,
      );
      const partes = [
        { text: "Conjunto:" },
        await comoParte(inspo, LADO_DE_INSPO),
        ...(await Promise.all(conCodigo)).flat(),
        { text: `${COMPARAR}\n\n${lista.join("\n")}` },
      ];
      const elecciones = await preguntar(partes, eleccionesEntre(ids.map(codigo)), "elecciones");
      return elecciones.map(({ pieza, prenda }) => ({
        pieza: Number(pieza) - 1,
        prenda: ids.find((id) => codigo(id) === prenda) ?? null,
      }));
    },
  };
}
