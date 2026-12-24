import { useState } from "react";
import { cuantasPrendas } from "./textos";
import type { UsoDelCloset } from "./use-closet";

const cuantasFotos = (cuantas: number) => (cuantas === 1 ? "1 foto" : `${cuantas} fotos`);

const enfocar = (elemento: HTMLElement | null) => elemento?.focus();

type Paso =
  | { en: "reposo"; conFoco?: boolean; consultando?: boolean }
  /** Guarda las prendas anunciadas: se envían esas, aunque el clóset cambie mientras decide. */
  | { en: "pregunta"; ids: string[] }
  | { en: "aviso"; texto: string };

type Props = Pick<UsoDelCloset, "hayPorCompletar" | "consultarPorCompletar" | "completar">;

/** El botón que pide a la IA las etiquetas que faltan, y su confirmación. */
export function CompletarEtiquetas({ hayPorCompletar, consultarPorCompletar, completar }: Props) {
  const [paso, setPaso] = useState<Paso>({ en: "reposo" });

  async function preguntar() {
    setPaso({ en: "reposo", consultando: true });
    const ids = await consultarPorCompletar();
    if (!ids) return setPaso({ en: "reposo" });
    setPaso(
      ids.length > 0
        ? { en: "pregunta", ids }
        : { en: "aviso", texto: "Ya no quedan etiquetas por completar." },
    );
  }

  async function enviar(ids: string[]) {
    setPaso({ en: "aviso", texto: "Pidiendo las etiquetas…" });
    const pedidas = await completar(ids);
    if (!pedidas) return setPaso({ en: "reposo", conFoco: true });
    setPaso({
      en: "aviso",
      texto:
        pedidas.length > 0
          ? `Pedimos las etiquetas de ${cuantasPrendas(pedidas.length)}.`
          : "Ya no quedan etiquetas por completar.",
    });
  }

  if (paso.en === "pregunta") {
    const { ids } = paso;
    const una = ids.length === 1;
    return (
      <div className="completar" role="group" aria-labelledby="pregunta-completar">
        <p id="pregunta-completar">
          {una ? "Se enviará 1 foto" : `Se enviarán ${ids.length} fotos`} de tus prendas a Google.{" "}
          {una ? "Gasta" : "Cada una gasta"} una petición de tu cuota de Gemini.
        </p>
        <p>Solo se llenan los campos vacíos: las etiquetas que ya tienes no cambian.</p>
        <div className="acciones">
          {/* Tiene el foco: un doble toque o Enter no envía nada. */}
          <button
            type="button"
            className="boton"
            autoFocus
            onClick={() => setPaso({ en: "reposo", conFoco: true })}
          >
            Cancelar
          </button>
          <button type="button" className="boton principal" onClick={() => enviar(ids)}>
            Enviar {cuantasFotos(ids.length)}
          </button>
        </div>
      </div>
    );
  }

  const consultando = paso.en === "reposo" && paso.consultando;
  if (paso.en === "reposo" && !hayPorCompletar) return null;
  return (
    <div className="completar">
      {paso.en === "aviso" && (
        // Recibe el foco del botón que desapareció.
        <p role="status" tabIndex={-1} ref={enfocar}>
          {paso.texto}
        </p>
      )}
      {hayPorCompletar && (
        <button
          type="button"
          className="boton"
          autoFocus={paso.en === "reposo" && paso.conFoco}
          aria-disabled={consultando}
          onClick={consultando ? undefined : preguntar}
        >
          Completar etiquetas
        </button>
      )}
    </div>
  );
}
