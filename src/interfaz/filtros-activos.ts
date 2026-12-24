"use client";

import { useSearchParams } from "next/navigation";
import { CAMPOS, type Campo } from "@/closet/etiquetas";
import { filtrosDe } from "@/closet/filtros";

export interface Filtro {
  campo: Campo;
  valor: string;
}

// Los filtros viven en la dirección, como la prenda abierta: siguen ahí al recargar o al volver
// del detalle. No añaden pasos al historial, para que "atrás" no los deshaga uno a uno.
function cambiarDireccion(cambiar: (parametros: URLSearchParams) => void): void {
  const { pathname, search } = window.location;
  const parametros = new URLSearchParams(search);
  cambiar(parametros);
  window.history.replaceState(null, "", parametros.size ? `?${parametros}` : pathname);
}

/** Pone el filtro o, si ya estaba, lo quita. */
export const alternarFiltro = ({ campo, valor }: Filtro) =>
  cambiarDireccion((parametros) => {
    if (parametros.has(campo, valor)) parametros.delete(campo, valor);
    else parametros.append(campo, valor);
  });

export const quitarFiltros = () =>
  cambiarDireccion((parametros) => CAMPOS.forEach((campo) => parametros.delete(campo)));

/** Los filtros por campo y, en `activos`, uno por uno. */
export function useFiltros() {
  const filtros = filtrosDe(useSearchParams());
  const activos: Filtro[] = CAMPOS.flatMap((campo) =>
    filtros[campo].map((valor) => ({ campo, valor })),
  );
  return { filtros, activos };
}
