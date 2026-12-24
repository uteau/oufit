import {
  CAMPOS, EtiquetaNoAdmitida, fueraDeLaLista, VALORES,
  type Campo, type Etiquetas, type ValorDe,
} from "./etiquetas";

/**
 * Los valores buscados en cada campo. Una lista vacía no filtra.
 * También lo usa la interfaz: así filtra igual que la API, y al instante.
 */
export type Filtros = { [C in Campo]: ValorDe<C>[] };

const listaDe = (campo: Campo): readonly string[] => VALORES[campo];

/** Lee filtros como `tipo=abrigo&color=negro&color=gris`. Lo que no es un filtro se ignora. */
export const filtrosDe = (parametros: URLSearchParams) =>
  Object.fromEntries(
    CAMPOS.map((campo) => {
      const pedidos = parametros.getAll(campo);
      return [campo, listaDe(campo).filter((valor) => pedidos.includes(valor))];
    }),
  ) as Filtros;

/** Como `filtrosDe`, pero lanza `EtiquetaNoAdmitida` ante lo que no es un filtro. */
export function leerFiltros(parametros: URLSearchParams): Filtros {
  for (const [nombre, valor] of parametros) {
    const campo = CAMPOS.find((c) => c === nombre);
    if (!campo)
      throw new EtiquetaNoAdmitida("Solo se puede filtrar por tipo, color, estilo y temporadas.");
    if (!listaDe(campo).includes(valor)) throw fueraDeLaLista(campo);
  }
  return filtrosDe(parametros);
}

/** Varios valores del mismo campo suman resultados; campos distintos los restringen. */
export const coincide = (etiquetas: Etiquetas, filtros: Filtros) =>
  CAMPOS.every((campo) => {
    const buscados: readonly string[] = filtros[campo];
    const propios = [etiquetas[campo]?.valor ?? []].flat();
    return buscados.length === 0 || propios.some((valor) => buscados.includes(valor));
  });
