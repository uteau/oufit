import type { Vista } from "./estilista";
import {
  esDelTipo, soloAdmitidas, type Etiquetas, type Sugerencias, type ValorDe,
} from "./etiquetas";

type Clase = ValorDe<"clase">;

/**
 * Las que acordó el dueño: una puede ocupar el lugar de la otra, en los dos sentidos.
 * No se encadenan: blazer y cortavientos no son equivalentes.
 */
const EQUIVALENTES: readonly (readonly [Clase, Clase])[] = [
  ["jean", "pantalón"], ["zapatos", "botas"], ["chaqueta", "blazer"], ["chaqueta", "cortavientos"],
  ["abrigo", "impermeable"], ["camisa", "blusa"], ["polera", "polo"], ["polera", "top"],
];

const sonEquivalentes = (una: Clase, otra: Clase) =>
  una === otra || EQUIVALENTES.some((par) => par.includes(una) && par.includes(otra));

/** Las prendas principales primero. Así se muestran, y así se reparte una prenda elegida dos veces. */
const ORDEN: readonly ValorDe<"tipo">[] = [
  "abrigo", "superior", "vestido", "inferior", "calzado", "accesorio",
];

/** Las piezas que se pueden usar de una descripción, en su orden. Sin un tipo válido no hay pieza. */
export const leerVistas = (descritas: Sugerencias[]): Vista[] =>
  descritas
    .flatMap((descrita) => {
      const { tipo, clase, color = null, estampado = null } = soloAdmitidas(descrita);
      if (!tipo) return [];
      return [{ tipo, clase: clase && esDelTipo(clase, tipo) ? clase : null, color, estampado }];
    })
    .toSorted((una, otra) => ORDEN.indexOf(una.tipo) - ORDEN.indexOf(otra.tipo));

/** Si una prenda con esas etiquetas puede ocupar el lugar de la pieza. Sin clase, se le da el beneficio de la duda. */
export const puedeOcupar = ({ tipo, clase }: Vista, etiquetas: Etiquetas) =>
  etiquetas.tipo?.valor === tipo &&
  (!clase || !etiquetas.clase || sonEquivalentes(clase, etiquetas.clase.valor));

/**
 * Si coincide en clase, también con una equivalente, o en color. Es lo que se exige sin comparar
 * las fotos: solo cuenta lo que se sabe de las dos partes.
 */
export const seParece = (vista: Vista, etiquetas: Etiquetas) =>
  puedeOcupar(vista, etiquetas) &&
  ((vista.clase !== null && etiquetas.clase !== null) ||
    (vista.color !== null && etiquetas.color?.valor === vista.color));

/** Cada foto que se envía tarda y gasta cuota. */
const MAXIMO_DE_CANDIDATAS = 6;

/** Las prendas que más se parecen a la pieza por sus etiquetas, de más a menos. */
export function buscarCandidatas<P extends { etiquetas: Etiquetas }>(vista: Vista, prendas: P[]): P[] {
  const distancia = ({ etiquetas: { clase, color, estampado } }: P) => [
    // Las que no tienen clase van después de todas las que coinciden, aunque sean equivalentes.
    vista.clase !== null && !clase,
    vista.color !== null && color?.valor !== vista.color,
    vista.estampado !== null && estampado?.valor !== vista.estampado,
    vista.clase !== null && clase?.valor !== vista.clase,
  ];
  // Cada razón pesa más que todas las siguientes juntas.
  const puntos = (prenda: P) =>
    distancia(prenda).reduce((suma, difiere) => suma * 2 + Number(difiere), 0);
  return prendas
    .filter(({ etiquetas }) => puedeOcupar(vista, etiquetas))
    .toSorted((una, otra) => puntos(una) - puntos(otra))
    .slice(0, MAXIMO_DE_CANDIDATAS);
}
