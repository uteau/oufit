"use client";

import { useSearchParams } from "next/navigation";
import { abrirEncima, cerrarEncima } from "./direccion";

const PARAMETRO = "recorte";

export const abrirRecorte = () => abrirEncima(PARAMETRO, "inspo");

export const cerrarRecorte = () => cerrarEncima(PARAMETRO);

/** Para comprobarlo al terminar una espera, cuando el dueño ya pudo ir a otra parte. */
export const estaElRecorteAbierto = () =>
  new URLSearchParams(window.location.search).has(PARAMETRO);

export const useRecorteAbierto = () => useSearchParams().has(PARAMETRO);
