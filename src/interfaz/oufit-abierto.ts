"use client";

import { useSearchParams } from "next/navigation";
import { abrirEncima, cerrarEncima, direccionCon } from "./direccion";

const PARAMETRO = "oufit";

/** La dirección de un oufit guardado. Conserva los demás parámetros de la actual. */
export const direccionDeOufit = (id: string, actual: URLSearchParams) =>
  direccionCon(PARAMETRO, id, actual);

export const abrirOufit = (id: string) => abrirEncima(PARAMETRO, id);

export const cerrarOufit = () => cerrarEncima(PARAMETRO);

/** Para comprobarlo al terminar una espera, cuando el dueño ya pudo ir a otra parte. */
export const estaElOufitAbierto = (id: string) =>
  new URLSearchParams(window.location.search).get(PARAMETRO) === id;

/** El identificador del oufit guardado que está abierto, o null. */
export const useOufitAbierto = () => useSearchParams().get(PARAMETRO);
