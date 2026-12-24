"use client";

import { useLayoutEffect, useRef, type MouseEvent } from "react";
import { CAMPOS } from "@/closet/etiquetas";
import type { Filtros } from "@/closet/filtros";
import { alternarFiltro, quitarFiltros, type Filtro } from "./filtros-activos";
import { Opciones } from "./opciones";
import { conMayuscula, cuantasPrendas } from "./textos";

const TITULOS = { tipo: "Tipo", color: "Color", estilo: "Estilo", temporadas: "Temporada" };

/** Los filtros puestos: un toque quita cada uno. */
export function FiltrosActivos({ activos }: { activos: Filtro[] }) {
  if (activos.length === 0) return null;
  return (
    <div className="filtros-activos" role="group" aria-label="Filtros activos">
      <button type="button" className="quitar-filtros" onClick={quitarFiltros}>
        Quitar todos
      </button>
      {activos.map((filtro) => (
        <button
          key={`${filtro.campo} ${filtro.valor}`}
          type="button"
          className="opcion activa"
          aria-label={`Quitar el filtro ${conMayuscula(filtro.valor)}`}
          onClick={() => alternarFiltro(filtro)}
        >
          {conMayuscula(filtro.valor)}
          <span aria-hidden="true">×</span>
        </button>
      ))}
    </div>
  );
}

interface PropsHoja {
  filtros: Filtros;
  hayActivos: boolean;
  /** Cuántas prendas coinciden con lo elegido hasta ahora. */
  coincidencias: number;
  alCerrar: () => void;
}

/** Sube desde abajo, al alcance del pulgar. Cada toque filtra al instante. */
export function HojaDeFiltros({ filtros, hayActivos, coincidencias, alCerrar }: PropsHoja) {
  const dialogo = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const abierto = dialogo.current!;
    abierto.showModal();
    // Cerrarlo antes de quitarlo devuelve el foco al botón "Filtrar".
    return () => abierto.close();
  }, []);

  // El contenido cubre toda la hoja: un toque en el propio diálogo cayó fuera de ella.
  function alTocar(evento: MouseEvent) {
    if (evento.target === dialogo.current) alCerrar();
  }

  return (
    <dialog
      ref={dialogo}
      className="hoja"
      aria-label="Filtrar"
      onClose={alCerrar}
      onClick={alTocar}
    >
      <div className="contenido-hoja etiquetas">
        {CAMPOS.map((campo) => (
          <Opciones
            key={campo}
            campo={campo}
            titulo={TITULOS[campo]}
            varios
            elegidos={filtros[campo]}
            alElegir={(valor) => alternarFiltro({ campo, valor })}
          />
        ))}
      </div>
      <footer className="barra">
        <div className="acciones">
          <button type="button" className="boton" disabled={!hayActivos} onClick={quitarFiltros}>
            Quitar todos
          </button>
          <button type="button" className="boton principal" onClick={alCerrar}>
            Ver {cuantasPrendas(coincidencias)}
          </button>
        </div>
      </footer>
    </dialog>
  );
}
