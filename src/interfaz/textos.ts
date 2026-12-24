import type { PrendaJson } from "@/api/contrato";
import { CAMPOS, CLASES, type Campo } from "@/closet/etiquetas";

/** Cómo se llama cada etiqueta en la pantalla. */
export const TITULOS: Record<Campo, string> = {
  tipo: "Tipo", clase: "Clase", color: "Color", estampado: "Estampado", estilo: "Estilo",
  temporadas: "Temporada",
};

export const BUSCANDO_SUGERENCIAS = "Buscando sugerencias…";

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

export const diaDeSubida = (prenda: PrendaJson) =>
  new Date(prenda.creadaEn).toLocaleDateString("es", { day: "numeric", month: "long" });

/** Color y temporadas, como pie de foto: "Negro · otoño, invierno". Vacío si no tiene ninguno. */
export const pieDe = ({ etiquetas: { color, temporadas } }: PrendaJson) =>
  conMayuscula([color?.valor, temporadas?.valor.join(", ")].filter(Boolean).join(" · "));

export const estaIncompleta = ({ etiquetas }: PrendaJson) =>
  CAMPOS.some((campo) => etiquetas[campo] === null);
