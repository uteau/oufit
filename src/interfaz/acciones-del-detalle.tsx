import { useState } from "react";

interface PropsAccionesDelDetalle {
  pregunta: string;
  volver: string;
  alVolver: () => void;
  /** Lo que haya que averiguar para la pregunta. Dice si se pudo: si no, no se pregunta. */
  antesDePreguntar?: () => Promise<boolean>;
  /** Dice si ya no está. Cerrar el detalle le toca a él. */
  alBorrar: () => Promise<boolean>;
}

/** Volver o borrar lo que se está viendo, con una pregunta antes de borrarlo. */
export function AccionesDelDetalle({
  pregunta, volver, alVolver, antesDePreguntar, alBorrar,
}: PropsAccionesDelDetalle) {
  const [paso, setPaso] = useState<"nada" | "averiguando" | "confirmar" | "borrando" | "sin borrar">("nada");

  async function preguntar() {
    if (antesDePreguntar) {
      setPaso("averiguando");
      if (!(await antesDePreguntar())) return setPaso("nada");
    }
    setPaso("confirmar");
  }

  if (paso === "nada" || paso === "averiguando" || paso === "sin borrar")
    return (
      <div className="acciones">
        <button
          type="button"
          className="boton"
          // Vuelve a estar donde estaba el botón que se tocó para no borrar.
          autoFocus={paso === "sin borrar"}
          aria-disabled={paso === "averiguando"}
          onClick={paso === "averiguando" ? undefined : () => void preguntar()}
        >
          Borrar
        </button>
        <button type="button" className="boton principal" onClick={alVolver}>
          {volver}
        </button>
      </div>
    );

  async function borrar() {
    setPaso("borrando");
    if (!(await alBorrar())) setPaso("sin borrar");
  }

  return (
    <div role="group" aria-labelledby="pregunta-borrar">
      <p id="pregunta-borrar" className="pregunta">
        {pregunta}
      </p>
      <div className="acciones">
        {/* Tiene el foco y ocupa el lugar de "Borrar": un doble toque o Enter no borra nada. */}
        <button
          type="button"
          className="boton"
          autoFocus
          disabled={paso === "borrando"}
          onClick={() => setPaso("sin borrar")}
        >
          Cancelar
        </button>
        <button
          type="button"
          className="boton peligro"
          disabled={paso === "borrando"}
          onClick={borrar}
        >
          Sí, borrar
        </button>
      </div>
    </div>
  );
}
