import { EtiquetadorAgotado, etiquetadorVacio, type Etiquetador } from "./etiquetador";
import { CAMPOS, CLASES, VALORES, type Sugerencias } from "./etiquetas";
import {
  comoParte, conectarConGemini, FalloDeGemini, NO_SE_SABE, unoDe, type OpcionesDeGemini,
} from "./gemini";

const LADO_MAXIMO = 1024;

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

/** Sin key, o con un modelo que no es gratuito, no sugiere nada ni llama a Google. */
export function crearEtiquetadorDeGemini(opciones: OpcionesDeGemini): Etiquetador {
  const gemini = conectarConGemini(opciones, "Sin sugerencias de la IA");
  if (typeof gemini === "string") return etiquetadorVacio;
  return {
    async sugerir(foto) {
      const partes = [await comoParte(foto, LADO_MAXIMO), { text: INSTRUCCIONES }];
      try {
        return (await gemini.preguntar(partes, ESQUEMA, "etiquetas")) as Sugerencias;
      } catch (causa) {
        if (!(causa instanceof FalloDeGemini && causa.sinServicio)) throw causa;
        throw new EtiquetadorAgotado(causa.message, { cause: causa });
      }
    },
  };
}
