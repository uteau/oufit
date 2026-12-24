"use client";

import { useSearchParams } from "next/navigation";

// La prenda abierta vive en la dirección: así el botón "atrás" del celular cierra el detalle.
const PARAMETRO = "prenda";
export const direccionDe = (id: string) => `?${new URLSearchParams({ [PARAMETRO]: id })}`;

export function abrirPrenda(id: string): void {
  const parametros = new URLSearchParams(window.location.search);
  parametros.set(PARAMETRO, id);
  // La marca dice que el clóset está justo detrás en el historial. El objeto debe ser nuevo cada
  // vez: Next.js lo modifica, y si lo recibe de nuevo no se entera del cambio de dirección.
  window.history.pushState({ desdeElCloset: true }, "", `?${parametros}`);
}

export function cerrarPrenda(): void {
  if (window.history.state?.desdeElCloset) return window.history.back();
  const { pathname, search } = window.location;
  const parametros = new URLSearchParams(search);
  parametros.delete(PARAMETRO);
  window.history.replaceState(null, "", parametros.size ? `?${parametros}` : pathname);
}

/** Para comprobarlo al terminar una espera, cuando el dueño ya pudo ir a otra parte. */
export const estaAbierta = (id: string) =>
  new URLSearchParams(window.location.search).get(PARAMETRO) === id;

/** El identificador de la prenda abierta, o null. */
export const usePrendaAbierta = () => useSearchParams().get(PARAMETRO);
