import { useState } from "react";
import type { PrendaJson } from "@/api/contrato";
import { numeroDe } from "./acomodar";

const GUARDADO = "oufit-collage";

/** Cómo quedó el collage la última vez que el dueño lo revolvió, y cuándo. */
interface Revuelta {
  semilla: number;
  desde: string;
}

/** Sin revolver, las prendas van de la más nueva a la más antigua. */
const SIN_REVOLVER: Revuelta = { semilla: 1, desde: "" };

function leer(): Revuelta {
  try {
    const { semilla, desde } = JSON.parse(localStorage.getItem(GUARDADO) ?? "null") ?? {};
    if (Number.isInteger(semilla) && typeof desde === "string") return { semilla, desde };
  } catch {
    // Sin permiso para guardar, o con algo que no se entiende: se empieza de nuevo.
  }
  return SIN_REVOLVER;
}

/**
 * El orden del collage: no cambia al recargar, solo al filtrar o cuando el dueño lo revuelve.
 * Las prendas que sube después de revolver van primero, para que las encuentre.
 */
export function useOrden(filtros: string) {
  const [revuelta, setRevuelta] = useState(leer);
  const { semilla, desde } = revuelta;

  function ordenar(prendas: PrendaJson[]): PrendaJson[] {
    if (!desde && !filtros) return prendas;
    const lugar = ({ id }: PrendaJson) => numeroDe(`${id} ${semilla} ${filtros}`);
    const nuevas = desde ? prendas.filter(({ creadaEn }) => creadaEn > desde) : [];
    return [
      ...nuevas,
      ...prendas.filter((p) => !nuevas.includes(p)).toSorted((una, otra) => lugar(una) - lugar(otra)),
    ];
  }

  /** `hasta` es cuándo se subió la prenda más nueva: el reloj del celular puede no ser el del servidor. */
  function revolver(hasta: string) {
    const nueva = { semilla: Math.floor(Math.random() * 2 ** 31), desde: hasta };
    setRevuelta(nueva);
    try {
      localStorage.setItem(GUARDADO, JSON.stringify(nueva));
    } catch {
      // Sin permiso para guardar, dura hasta recargar.
    }
  }

  return { semilla, ordenar, revolver };
}
