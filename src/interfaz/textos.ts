import type { OufitJson, PrendaJson } from "@/api/contrato";
import { CAMPOS, CLASES, type Campo } from "@/closet/etiquetas";

/** Cómo se llama cada etiqueta en la pantalla. */
export const TITULOS: Record<Campo, string> = {
  tipo: "Tipo", clase: "Clase", color: "Color", estampado: "Estampado", estilo: "Estilo",
  temporadas: "Temporada",
};

export const BUSCANDO_SUGERENCIAS = "Buscando sugerencias…";

export const BUSCANDO_EN_TU_CLOSET = "Buscando en tu clóset…";

export const conMayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

/** Un filtro se ve sin su título al lado: "Abrigo" puede ser tipo o clase, y "Otro" no dice nada. */
export function nombreDeFiltro(campo: Campo, valor: string): string {
  const ambiguo = valor === "otro" || (campo === "clase" && valor in CLASES);
  return ambiguo ? `${TITULOS[campo]}: ${valor}` : conMayuscula(valor);
}

export const cuantasPrendas = (cuantas: number) =>
  cuantas === 1 ? "1 prenda" : `${cuantas} prendas`;

/** Cómo se llama una prenda según su tipo; "Prenda" si aún no lo tiene. */
export function nombreDe({ etiquetas }: PrendaJson): string {
  const tipo = etiquetas.tipo?.valor;
  if (!tipo) return "Prenda";
  return tipo === "superior" || tipo === "inferior" ? `Prenda ${tipo}` : conMayuscula(tipo);
}

/** Con su clase, si la tiene: distingue las prendas de un mismo tipo. */
export const nombreConClase = (prenda: PrendaJson) =>
  prenda.etiquetas.clase ? conMayuscula(prenda.etiquetas.clase.valor) : nombreDe(prenda);

/** Lo que el dueño debe saber antes de borrar una prenda. */
export function preguntaAlBorrar({ oufits }: PrendaJson): string {
  const enOufits =
    oufits === 0
      ? ""
      : oufits === 1
        ? " Está en 1 oufit guardado, que quedará con un hueco."
        : ` Está en ${oufits} oufits guardados, que quedarán con un hueco.`;
  return `¿Borrar esta prenda y todas sus fotos?${enOufits} No se puede deshacer.`;
}

export const diaDe = (fecha: string) =>
  new Date(fecha).toLocaleDateString("es", { day: "numeric", month: "long" });

export const diaDeSubida = (prenda: PrendaJson) => diaDe(prenda.creadaEn);

/** "3 de 4 piezas": cuántas tienen prenda y cuántas se vieron en la inspo. */
export const cuantasPiezas = ({ piezas }: OufitJson) =>
  `${piezas.filter(({ prenda }) => prenda).length} de ${piezas.length} ${piezas.length === 1 ? "pieza" : "piezas"}`;

/** Color y temporadas, como pie de foto: "Negro · otoño, invierno". Vacío si no tiene ninguno. */
export const pieDe = ({ etiquetas: { color, temporadas } }: PrendaJson) =>
  conMayuscula([color?.valor, temporadas?.valor.join(", ")].filter(Boolean).join(" · "));

export const estaIncompleta = ({ etiquetas }: PrendaJson) =>
  CAMPOS.some((campo) => etiquetas[campo] === null);
