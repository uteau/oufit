"use client";

import { useEffect, useRef, useState } from "react";
import { estaEnOufits, irAOufits, salirDeOufits } from "./secciones";
import type { UsoDeOufits } from "./use-oufits";

export type UsoDeDescarte = ReturnType<typeof useDescarte>;

interface Pregunta {
  /** El oufit sin guardar que se perdería. */
  id: string;
  /** Si después se va al clóset. */
  alSalir?: boolean;
}

/** Pregunta antes de perder el oufit sin guardar, también si se sale de la sección con "atrás". */
export function useDescarte(uso: UsoDeOufits, enOufits: boolean) {
  const [pregunta, setPregunta] = useState<Pregunta | null>(null);
  // La misma, para compararla tras una espera: `pregunta` sería la de antes de esperar.
  const vigente = useRef<Pregunta | null>(null);
  const [descartando, setDescartando] = useState(false);
  // El que ya se descartó desde aquí: al salir después, no hay nada que preguntar.
  const descartado = useRef<string | null>(null);
  const id = uso.oufits?.sinGuardar?.id ?? null;

  function poner(nueva: Pregunta | null) {
    vigente.current = nueva;
    setPregunta(nueva);
  }

  // Si se está en la sección con ese oufit. Al volver atrás, Next.js puede quitarla de la pantalla
  // antes de avisar aquí: por eso se recuerda, y la escucha no depende de `enOufits`.
  const dentro = useRef(false);
  useEffect(() => {
    if (enOufits) dentro.current = true;
  }, [enOufits]);

  useEffect(() => {
    if (!id) return;
    function alCambiarDireccion() {
      const estaba = dentro.current;
      dentro.current = estaEnOufits();
      if (!estaba || dentro.current || descartado.current === id) return;
      // "Atrás" no se puede impedir: se vuelve a la sección en el mismo momento y se pregunta ahí.
      irAOufits();
      dentro.current = true;
      poner({ id: id!, alSalir: true });
    }
    window.addEventListener("popstate", alCambiarDireccion);
    return () => window.removeEventListener("popstate", alCambiarDireccion);
  }, [id]);

  async function confirmar() {
    if (!pregunta) return;
    setDescartando(true);
    const listo = await uso.descartar(pregunta.id);
    setDescartando(false);
    if (listo) descartado.current = pregunta.id;
    // Mientras se descartaba, el dueño pudo cerrar la pregunta y abrir otra cosa.
    if (vigente.current !== pregunta) return;
    poner(null);
    if (listo && pregunta.alSalir && estaEnOufits()) salirDeOufits();
  }

  return {
    // Otro dispositivo pudo sustituirlo: la pregunta era por el que había.
    preguntando: pregunta !== null && pregunta.id === id,
    descartando,
    preguntar: () => id && poner({ id }),
    confirmar,
    cancelar: () => poner(null),
    /** Va al clóset, si no hay nada que perder. */
    salir: () => (id ? poner({ id, alSalir: true }) : salirDeOufits()),
  };
}
