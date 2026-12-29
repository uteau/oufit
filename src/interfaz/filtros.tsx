"use client";

import { useEffect, useRef, type MouseEvent } from "react";
import { CAMPOS, CLASES, VALORES, type Campo } from "@/closet/etiquetas";
import type { Filtros } from "@/closet/filtros";
import {
  alternarFiltro, cerrarHojaDeFiltros, ponerFiltros, quitarFiltros, type Filtro,
} from "./filtros-activos";
import { Opciones } from "./opciones";
import { cuantasPrendas, nombreDeFiltro } from "./textos";
import { useDialogo } from "./use-dialogo";

interface PropsFiltrosActivos {
  activos: Filtro[];
  /** El botón tocado desaparece: quien los muestra decide a dónde va el foco. */
  alQuitar: () => void;
}

/** Los filtros puestos: un toque quita cada uno. */
export function FiltrosActivos({ activos, alQuitar }: PropsFiltrosActivos) {
  if (activos.length === 0) return null;
  return (
    <div className="filtros-activos" role="group" aria-label="Filtros activos">
      <button
        type="button"
        className="quitar-filtros"
        onClick={() => {
          quitarFiltros();
          alQuitar();
        }}
      >
        Quitar todos
      </button>
      {activos.map((filtro) => (
        <button
          key={`${filtro.campo} ${filtro.valor}`}
          type="button"
          className="opcion activa"
          aria-label={`Quitar el filtro ${nombreDeFiltro(filtro.campo, filtro.valor)}`}
          onClick={() => {
            alternarFiltro(filtro);
            alQuitar();
          }}
        >
          {nombreDeFiltro(filtro.campo, filtro.valor)}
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
}

/** Las clases son muchas: solo se ofrecen las de los tipos elegidos. */
const valoresOfrecidos = (campo: Campo, { tipo }: Filtros) =>
  campo === "clase" ? tipo.flatMap((elegido) => [...CLASES[elegido]]) : VALORES[campo];

/** Sube desde abajo, al alcance del pulgar. Cada toque filtra al instante. */
export function HojaDeFiltros({ filtros, hayActivos, coincidencias }: PropsHoja) {
  const dialogo = useDialogo(cerrarHojaDeFiltros);

  // Al cerrar se vuelve a la dirección de antes de abrirla, que no tiene lo elegido aquí.
  // Se repone al quitar la hoja y no en "popstate": Next.js la quita antes de que se atienda.
  const elegidos = useRef(filtros);
  useEffect(() => {
    elegidos.current = filtros;
  }, [filtros]);
  useEffect(() => () => ponerFiltros(elegidos.current), []);

  // El contenido cubre toda la hoja: un toque en el propio diálogo cayó fuera de ella.
  function alTocar(evento: MouseEvent) {
    if (evento.target === evento.currentTarget) cerrarHojaDeFiltros();
  }

  return (
    <dialog
      {...dialogo}
      className="hoja de-filtros"
      aria-labelledby="titulo-hoja"
      onClick={alTocar}
    >
      <div className="contenido-hoja etiquetas">
        <h2 id="titulo-hoja">Filtrar</h2>
        {CAMPOS.filter((campo) => valoresOfrecidos(campo, filtros).length > 0).map((campo) => (
          <Opciones
            key={campo}
            campo={campo}
            valores={valoresOfrecidos(campo, filtros)}
            varios
            elegidos={filtros[campo]}
            alElegir={(valor) => alternarFiltro({ campo, valor })}
          />
        ))}
      </div>
      <footer className="barra">
        <div className="acciones">
          {/* Con "disabled" perdería el foco al pulsarlo con el teclado. */}
          <button
            type="button"
            className="boton"
            aria-disabled={!hayActivos}
            onClick={hayActivos ? quitarFiltros : undefined}
          >
            Quitar todos
          </button>
          <button type="button" className="boton principal" onClick={cerrarHojaDeFiltros}>
            Ver {cuantasPrendas(coincidencias)}
          </button>
        </div>
      </footer>
    </dialog>
  );
}
