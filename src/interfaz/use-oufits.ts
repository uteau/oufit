"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MENSAJE_PESO, PESO_MAXIMO, type OufitJson, type OufitsJson } from "@/api/contrato";
import { mensajeDe, pedirApi } from "./pedir-api";

const CADA_CUANTO_CONSULTAR = 1000;

export type UsoDeOufits = ReturnType<typeof useOufits>;

/** Los oufits, al día mientras `activa`: al entrar en la sección y mientras se recrea una inspo. */
export function useOufits(activa: boolean) {
  const [oufits, setOufits] = useState<OufitsJson | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Solo se ve mientras no haya nada que mostrar.
  const [errorAlAbrir, setErrorAlAbrir] = useState<string | null>(null);
  // Sube con cada consulta o cambio, para descartar respuestas que ya quedaron viejas.
  const version = useRef(0);

  const cargar = useCallback(async () => {
    const versionPedida = ++version.current;
    const lista = await pedirApi<OufitsJson>("/api/oufits", { cache: "no-store" });
    if (versionPedida === version.current) setOufits(lista);
  }, []);

  const abrir = useCallback(
    () => cargar().catch((causa) => setErrorAlAbrir(mensajeDe(causa))),
    [cargar],
  );

  // Desde la última vez pudieron cambiar las prendas, o recrearse otra inspo desde otro dispositivo.
  useEffect(() => {
    if (activa) void abrir();
  }, [activa, abrir]);

  const recreando = activa && oufits?.sinGuardar?.estado === "recreando";
  useEffect(() => {
    if (!recreando) return;
    // Un corte breve del wifi no merece un aviso: cada consulta espera a la anterior y se repite.
    let reloj: ReturnType<typeof setTimeout>;
    let activo = true;
    const programar = () => {
      reloj = setTimeout(async () => {
        await cargar().catch(() => {});
        if (activo) programar();
      }, CADA_CUANTO_CONSULTAR);
    };
    programar();
    return () => {
      activo = false;
      clearTimeout(reloj);
    };
  }, [recreando, cargar]);

  async function recrear(inspo: File) {
    if (inspo.size > PESO_MAXIMO) return setError(MENSAJE_PESO);
    setError(null);
    setSubiendo(true);
    try {
      const cuerpo = new FormData();
      cuerpo.set("foto", inspo);
      const nuevo = await pedirApi<OufitJson>("/api/oufits", { method: "POST", body: cuerpo });
      version.current++;
      setOufits((actuales) => ({ sePuedeRecrear: true, ...actuales, sinGuardar: nuevo }));
    } catch (causa) {
      setError(mensajeDe(causa));
    } finally {
      setSubiendo(false);
    }
  }

  function reintentar() {
    setErrorAlAbrir(null);
    void abrir();
  }

  return { oufits, subiendo, error, errorAlAbrir, reintentar, recrear };
}
