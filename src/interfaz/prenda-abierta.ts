"use client";

import { useSearchParams } from "next/navigation";
import { abrirEncima, cerrarEncima, direccionCon } from "./direccion";

const PARAMETRO = "prenda";

/** La dirección del detalle de una prenda. Conserva los demás parámetros de la actual. */
export const direccionDe = (id: string, actual: URLSearchParams) =>
  direccionCon(PARAMETRO, id, actual);

export const abrirPrenda = (id: string) => abrirEncima(PARAMETRO, id);

export const cerrarPrenda = () => cerrarEncima(PARAMETRO);

/** Para comprobarlo al terminar una espera, cuando el dueño ya pudo ir a otra parte. */
export const estaAbierta = (id: string) =>
  new URLSearchParams(window.location.search).get(PARAMETRO) === id;

/** El identificador de la prenda abierta, o null. */
export const usePrendaAbierta = () => useSearchParams().get(PARAMETRO);
