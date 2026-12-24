"use client";

import { useSearchParams } from "next/navigation";
import { CAMPOS, esDelTipo, type Campo } from "@/closet/etiquetas";
import { filtrosDe, type Filtros } from "@/closet/filtros";
import { abrirEncima, cambiarDireccion, cerrarEncima } from "./direccion";

export interface Filtro {
  campo: Campo;
  valor: string;
}

// Los filtros viven en la dirección, como la prenda abierta: siguen ahí al recargar o al volver
// del detalle. No añaden pasos al historial, para que "atrás" no los deshaga uno a uno.

/** Pone el filtro o, si ya estaba, lo quita. Con un tipo se van también sus clases. */
export const alternarFiltro = ({ campo, valor }: Filtro) =>
  cambiarDireccion((parametros) => {
    if (parametros.has(campo, valor)) parametros.delete(campo, valor);
    else parametros.append(campo, valor);
    const { tipo, clase } = filtrosDe(parametros);
    for (const claseElegida of clase)
      if (!tipo.some((tipoElegido) => esDelTipo(claseElegida, tipoElegido)))
        parametros.delete("clase", claseElegida);
  });

/** Deja puestos solo estos filtros. */
export const ponerFiltros = (filtros: Partial<Filtros>) =>
  cambiarDireccion((parametros) => {
    for (const campo of CAMPOS) {
      parametros.delete(campo);
      for (const valor of filtros[campo] ?? []) parametros.append(campo, valor);
    }
  });

export const quitarFiltros = () => ponerFiltros({});

/** Los filtros que hay en la dirección ahora mismo, para comparar antes y después de una espera. */
export const filtrosPuestos = () =>
  JSON.stringify(filtrosDe(new URLSearchParams(window.location.search)));

/** Los filtros por campo y, en `activos`, uno por uno. */
export function useFiltros() {
  const filtros = filtrosDe(useSearchParams());
  const activos: Filtro[] = CAMPOS.flatMap((campo) =>
    filtros[campo].map((valor) => ({ campo, valor })),
  );
  return { filtros, activos };
}

const HOJA = "hoja";
const DE_FILTROS = "filtros";

export const abrirHojaDeFiltros = () => abrirEncima(HOJA, DE_FILTROS);
export const cerrarHojaDeFiltros = () => cerrarEncima(HOJA);
export const useHojaDeFiltros = () => useSearchParams().get(HOJA) === DE_FILTROS;
