import type { Vista } from "./estilista";
import type { Etiquetas, ValorDe } from "./etiquetas";

/** Lo que falta se dice con su artículo y su género: "un blazer negro", "unas botas negras". */
type Genero = "un" | "una" | "unos" | "unas";

const GENERO_DE_CLASE: Record<ValorDe<"clase">, Genero> = {
  polera: "una", camisa: "una", blusa: "una", polo: "un", chaleco: "un", polerón: "un", top: "un",
  jean: "un", pantalón: "un", short: "un", falda: "una", calza: "una",
  vestido: "un", enterizo: "un",
  chaqueta: "una", blazer: "un", abrigo: "un", impermeable: "un", cortavientos: "un",
  zapatillas: "unas", zapatos: "unos", botas: "unas", sandalias: "unas", tacos: "unos",
  bolso: "un", cinturón: "un", jockey: "un", sombrero: "un", bufanda: "una", gafas: "unas",
  joyería: "una",
};

/** Cuando no se distingue la clase. */
const SIN_CLASE: Record<ValorDe<"tipo">, [Genero, string]> = {
  superior: ["una", "una prenda superior"],
  inferior: ["una", "una prenda inferior"],
  vestido: ["un", "un vestido"],
  abrigo: ["un", "un abrigo"],
  calzado: ["un", "calzado"],
  accesorio: ["un", "un accesorio"],
};

const enPlural = (genero: Genero) => genero.endsWith("s");

/** Los colores que no terminan en "o", en plural. Los que vienen de una cosa no cambian. */
const EN_PLURAL: { [C in ValorDe<"color">]?: string } = {
  gris: "grises", beige: "beige", marrón: "marrones", rosa: "rosa", naranja: "naranja",
  verde: "verdes", azul: "azules",
};

function colorEn(color: ValorDe<"color">, genero: Genero): string {
  if (color in EN_PLURAL) return enPlural(genero) ? EN_PLURAL[color]! : color;
  const concordado = genero.startsWith("una") ? color.replace(/o$/, "a") : color;
  return enPlural(genero) ? `${concordado}s` : concordado;
}

const CON_ESTAMPADO: Record<ValorDe<"estampado">, string | null> = {
  // Lo normal no se dice.
  liso: null,
  rayas: "de rayas", cuadros: "de cuadros", flores: "de flores",
  "gráfico o logo": "con gráfico o logo", otro: "con estampado",
};

/** Una pieza como se vio en la inspo: "un blazer negro". */
export const describirVista = (vista: Vista) => redactar(vista).texto;

/** Qué falta en un hueco: "Te falta un blazer negro". */
export function loQueFalta(vista: Vista): string {
  const { genero, texto } = redactar(vista);
  return `${enPlural(genero) ? "Te faltan" : "Te falta"} ${texto}`;
}

function redactar({ tipo, clase, color, estampado }: Vista): { genero: Genero; texto: string } {
  const [genero, nombre] = clase
    ? [GENERO_DE_CLASE[clase], clase === "joyería" ? clase : `${GENERO_DE_CLASE[clase]} ${clase}`]
    : SIN_CLASE[tipo];
  const rasgos = [nombre, color && colorEn(color, genero), estampado && CON_ESTAMPADO[estampado]];
  return { genero, texto: rasgos.filter(Boolean).join(" ") };
}

const enVezDe = <V extends string>(
  visto: V | null, propio: V | undefined, decir: (valor: V) => string = String,
) => (visto && propio && visto !== propio ? [`${decir(propio)} en vez de ${decir(visto)}`] : []);

/**
 * En qué se aparta una prenda de lo que se vio en la inspo: "chaqueta en vez de blazer".
 * Solo compara lo que se sabe de las dos. Null si no hay diferencias.
 */
export function diferenciaCon(vista: Vista, { clase, color, estampado }: Etiquetas): string | null {
  const diferencias = [
    ...enVezDe(vista.clase, clase?.valor),
    ...enVezDe(vista.color, color?.valor),
    ...enVezDe(vista.estampado, estampado?.valor, (e) => (e === "otro" ? "otro estampado" : e)),
  ];
  return diferencias.join(", ") || null;
}
