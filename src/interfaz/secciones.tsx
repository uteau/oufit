"use client";

import { useSearchParams } from "next/navigation";
import type { MouseEvent } from "react";
import { abrirEncima, cerrarEncima, direccionCon } from "./direccion";

const SECCION = "seccion";
const OUFITS = "oufits";

/** Si se está en la sección "Oufits". Si no, en el clóset, que queda justo detrás en el historial. */
export const useEnOufits = () => useSearchParams().get(SECCION) === OUFITS;

export function Secciones() {
  const parametros = useSearchParams();
  const enOufits = useEnOufits();
  const delCloset = new URLSearchParams(parametros);
  delCloset.delete(SECCION);

  function ir(evento: MouseEvent, aOufits: boolean) {
    // Deja que el navegador abra otra pestaña si así se lo piden.
    if (evento.ctrlKey || evento.metaKey || evento.shiftKey) return;
    evento.preventDefault();
    if (aOufits === enOufits) return;
    if (aOufits) abrirEncima(SECCION, OUFITS);
    else cerrarEncima(SECCION);
  }

  return (
    <nav className="secciones" aria-label="Secciones">
      <a
        href={`?${delCloset}`}
        aria-current={enOufits ? undefined : "page"}
        onClick={(evento) => ir(evento, false)}
      >
        Clóset
      </a>
      <a
        href={direccionCon(SECCION, OUFITS, parametros)}
        aria-current={enOufits ? "page" : undefined}
        onClick={(evento) => ir(evento, true)}
      >
        Oufits
      </a>
    </nav>
  );
}
