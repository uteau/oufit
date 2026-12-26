"use client";

import { useEffect, useRef, useState } from "react";
import { MENSAJE_FORMATO, MENSAJE_PESO, PESO_MAXIMO } from "@/api/contrato";
import { abrirRecorte, cerrarRecorte, estaElRecorteAbierto, useRecorteAbierto } from "./recorte-abierto";
import type { UsoDeOufits } from "./use-oufits";

export type UsoDeRecreacion = ReturnType<typeof useRecreacion>;

/** Lo que pasa con el recorte abierto. De la subida informa `useOufits`. */
type Paso =
  | { en: "ajustando"; falloAlRecortar?: boolean }
  | { en: "recortando" }
  /** `porPerder` es el oufit sin guardar que la inspo sustituiría. */
  | { en: "preguntando"; inspo: File; porPerder: string };

/**
 * El recorrido para recrear una inspo, desde la foto elegida hasta que se acepta la subida: el
 * recorte, la pregunta por el oufit sin guardar y la subida. No puede vivir en la sección: Next.js
 * la quita de la pantalla antes de avisar del "atrás".
 */
export function useRecreacion(uso: UsoDeOufits, enOufits: boolean) {
  // Está en la dirección para que "atrás" lo cierre.
  const abierto = useRecorteAbierto();
  const [foto, setFoto] = useState<File | null>(null);
  const [paso, setPaso] = useState<Paso>({ en: "ajustando" });
  // El mismo, para compararlo tras una espera: si ya es otro, el dueño lo dejó.
  const vigente = useRef(paso);

  function pasarA(nuevo: Paso) {
    vigente.current = nuevo;
    setPaso(nuevo);
  }

  const volverAlRecorte = () => pasarA({ en: "ajustando" });

  useEffect(() => {
    function alCambiarDireccion() {
      if (!estaElRecorteAbierto()) volverAlRecorte();
    }
    window.addEventListener("popstate", alCambiarDireccion);
    return () => window.removeEventListener("popstate", alCambiarDireccion);
  }, []);

  // Al salir de la sección se olvida: volver "adelante" no abre un recorte viejo.
  if (!enOufits && foto) setFoto(null);

  // Al recargar, la foto se pierde y la dirección no.
  const sinFoto = abierto && !foto;
  useEffect(() => {
    if (sinFoto) cerrarRecorte();
  }, [sinFoto]);

  /** También sirve para cambiar la foto que se está recortando. */
  function elegir(nueva: File) {
    if (nueva.size > PESO_MAXIMO) return rechazar(MENSAJE_PESO);
    // Un fallo anterior no es de esta inspo.
    uso.olvidarFallos();
    volverAlRecorte();
    setFoto(nueva);
    if (!estaElRecorteAbierto()) abrirRecorte();
  }

  function cerrar() {
    volverAlRecorte();
    if (estaElRecorteAbierto()) cerrarRecorte();
  }

  /** El aviso está junto a los botones para elegir foto, debajo del recorte. */
  function rechazar(mensaje: string) {
    uso.avisar(mensaje);
    cerrar();
  }

  /** Recorta y envía la inspo, o pregunta antes si se perdería un oufit. */
  async function recrear(recortar: () => Promise<File>) {
    const recortando: Paso = { en: "recortando" };
    pasarA(recortando);
    let inspo: File;
    try {
      inspo = await recortar();
    } catch (causa) {
      console.error("No se pudo recortar la inspo", causa);
      if (vigente.current === recortando) pasarA({ en: "ajustando", falloAlRecortar: true });
      return;
    }
    if (vigente.current !== recortando) return;
    const porPerder = uso.idSinGuardar();
    if (porPerder) return pasarA({ en: "preguntando", inspo, porPerder });
    await subir(inspo, null);
  }

  async function subir(inspo: File, descartar: string | null) {
    volverAlRecorte();
    const subida = await uso.recrear(inspo, descartar);
    // Mientras se sube no se puede elegir otra foto: si hay un recorte abierto, es el de esta.
    if (subida.resultado === "aceptada") return cerrar();
    if (subida.resultado !== "hay_otro") return;
    if (estaElRecorteAbierto()) pasarA({ en: "preguntando", inspo, porPerder: subida.id });
    // Sin el recorte no hay inspo por la que preguntar.
    else uso.avisar(subida.mensaje);
  }

  async function descartarYRecrear() {
    // Lo borra el servidor al recibir la inspo: si la subida falla, el oufit sigue ahí.
    if (paso.en === "preguntando") await subir(paso.inspo, paso.porPerder);
  }

  async function guardarYRecrear() {
    if (paso.en !== "preguntando") return;
    const guardado = await uso.guardar(paso.porPerder);
    if (vigente.current !== paso) return;
    if (guardado) await subir(paso.inspo, null);
    // El motivo se ve en el recorte, que sigue abierto.
    else volverAlRecorte();
  }

  const sinGuardar = uso.oufits?.sinGuardar;
  return {
    /** La que se está recortando, o null. */
    foto: abierto ? foto : null,
    recortando: paso.en === "recortando",
    falloAlRecortar: paso.en === "ajustando" && paso.falloAlRecortar === true,
    // Otro dispositivo pudo sustituirlo: la pregunta era por el que había.
    preguntando: paso.en === "preguntando" && paso.porPerder === sinGuardar?.id,
    /** Aún se recrea o falló: no hay un oufit que guardar. */
    sePuedeGuardar: sinGuardar?.estado === "listo",
    elegir,
    rechazarFormato: () => rechazar(MENSAJE_FORMATO),
    cerrar,
    recrear,
    descartarYRecrear,
    guardarYRecrear,
    volverAlRecorte,
  };
}
