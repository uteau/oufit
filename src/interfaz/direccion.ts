import type { MouseEvent } from "react";

// Lo que se abre encima del clóset vive en la dirección: así "atrás" lo cierra en cualquier celular.

/** La dirección actual, u otra, con un parámetro cambiado. */
export function direccionCon(parametro: string, valor: string, actual: string | URLSearchParams) {
  const parametros = new URLSearchParams(actual);
  parametros.set(parametro, valor);
  return `?${parametros}`;
}

/** Si el toque en un enlace pide abrirlo en otra pestaña o ventana: eso lo hace el navegador. */
export const pideOtraPestana = ({ ctrlKey, metaKey, shiftKey }: MouseEvent) =>
  ctrlKey || metaKey || shiftKey;

/** Cambia los parámetros sin añadir un paso al historial. */
export function cambiarDireccion(cambiar: (parametros: URLSearchParams) => void): void {
  const { pathname, search } = window.location;
  const parametros = new URLSearchParams(search);
  cambiar(parametros);
  // El objeto debe ser nuevo cada vez: Next.js lo modifica, y si lo recibe de nuevo no se entera
  // del cambio de dirección.
  const estado = { desdeElCloset: Boolean(window.history.state?.desdeElCloset) };
  window.history.replaceState(estado, "", parametros.size ? `?${parametros}` : pathname);
}

/** Abre algo encima del clóset. */
export function abrirEncima(parametro: string, valor: string): void {
  // La marca dice que el clóset está justo detrás en el historial.
  const estado = { desdeElCloset: true };
  window.history.pushState(estado, "", direccionCon(parametro, valor, window.location.search));
}

/** La dirección que se está dejando atrás. */
let volviendoDe: string | null = null;

export function cerrarEncima(parametro: string): void {
  if (!window.history.state?.desdeElCloset)
    return cambiarDireccion((parametros) => parametros.delete(parametro));
  // El navegador tarda en volver: un segundo toque retrocedería otra vez y saldría de la app.
  // Si la dirección ya cambió, lo que se cierra es otra cosa, que estaba debajo.
  const actual = window.location.search;
  if (volviendoDe === actual) return;
  volviendoDe = actual;
  const alVolver = () => {
    if (volviendoDe === actual) volviendoDe = null;
  };
  window.addEventListener("popstate", alVolver, { once: true });
  window.history.back();
}
