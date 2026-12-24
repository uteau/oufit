"use client";

import { useSearchParams } from "next/navigation";
import { abrirEncima, cerrarEncima } from "./direccion";

const PARAMETRO = "pieza";

// Lleva el oufit: si otro lo sustituye, la hoja no debe abrirse sobre una pieza que no es la suya.
const valorDe = (oufit: string, posicion: number) => `${oufit}.${posicion}`;

export const abrirPieza = (oufit: string, posicion: number) =>
  abrirEncima(PARAMETRO, valorDe(oufit, posicion));

export const cerrarPieza = () => cerrarEncima(PARAMETRO);

/** Para comprobarlo al terminar una espera, cuando el dueño ya pudo ir a otra parte. */
export const estaLaPiezaAbierta = (oufit: string, posicion: number) =>
  new URLSearchParams(window.location.search).get(PARAMETRO) === valorDe(oufit, posicion);

/** De qué oufit es la pieza que se está cambiando y su lugar en él, o null. */
export function usePiezaAbierta(): { oufit: string; posicion: number } | null {
  const [oufit, posicion] = useSearchParams().get(PARAMETRO)?.split(".") ?? [];
  return oufit && posicion ? { oufit, posicion: Number(posicion) } : null;
}
