"use client";

import { useEffect, useRef, useState } from "react";
import { estaEnOufits, irAOufits, salirDeOufits } from "./secciones";
import type { UsoDeOufits } from "./use-oufits";

export type UsoDeDescarte = ReturnType<typeof useDescarte>;

interface Pregunta {
  /** El oufit sin guardar que se perdería. */
  id: string;
  /** Qué se hace después: ir al clóset, recrear esta inspo o, sin nada de eso, quedarse. */
  alSalir?: boolean;
  inspo?: File;
}

/**
 * Pregunta antes de perder el oufit sin guardar, también si se sale de la sección con "atrás" o si
 * lo sustituiría otra inspo.
 */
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
      // Se cerró el recorte: su inspo ya no se va a recrear.
      if (vigente.current?.inspo) poner(null);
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

  async function subir(inspo: File, descartar: string | null) {
    const porDescartar = await uso.recrear(inspo, descartar);
    if (porDescartar) poner({ id: porDescartar, inspo });
  }

  async function confirmar() {
    if (!pregunta) return;
    if (pregunta.inspo) {
      // Lo borra el servidor al recibir la inspo: si la subida falla, el oufit sigue ahí.
      poner(null);
      return subir(pregunta.inspo, pregunta.id);
    }
    setDescartando(true);
    const listo = await uso.descartar(pregunta.id);
    setDescartando(false);
    if (listo) descartado.current = pregunta.id;
    // Mientras se descartaba, el dueño pudo cerrar la pregunta y abrir otra cosa.
    if (vigente.current !== pregunta) return;
    poner(null);
    if (listo && pregunta.alSalir && estaEnOufits()) salirDeOufits();
  }

  /** En vez de perderlo, lo guarda, y sigue con la otra inspo. */
  async function guardarYRecrear() {
    if (!pregunta?.inspo) return;
    const guardado = await uso.guardar(pregunta.id);
    // Mientras se guardaba, el dueño pudo cerrar la pregunta: entonces no se envía la inspo.
    if (vigente.current !== pregunta) return;
    // Si no se pudo guardar, el motivo se ve en el recorte, que sigue abierto.
    poner(null);
    if (guardado) await subir(pregunta.inspo, null);
  }

  return {
    // Otro dispositivo pudo sustituirlo: la pregunta era por el que había.
    preguntando: pregunta !== null && pregunta.id === id,
    /** Si es porque otra inspo lo sustituiría. */
    porOtraInspo: pregunta?.inspo !== undefined,
    /** Aún se recrea o falló: no hay un oufit que guardar. */
    sePuedeGuardar: uso.oufits?.sinGuardar?.estado === "listo",
    ocupado: descartando || uso.guardando,
    preguntar: () => id && poner({ id }),
    confirmar,
    guardarYRecrear,
    cancelar: () => poner(null),
    /** Va al clóset, si no hay nada que perder. */
    salir: () => (id ? poner({ id, alSalir: true }) : salirDeOufits()),
    /** Recrea la inspo recortada, si no hay nada que perder. Al cancelar, el recorte sigue abierto. */
    recrear: (inspo: File) => (id ? poner({ id, inspo }) : void subir(inspo, null)),
  };
}
