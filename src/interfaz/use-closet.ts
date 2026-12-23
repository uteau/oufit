"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  MENSAJE_PESO, PESO_MAXIMO, type ErrorJson, type ListaJson, type PrendaJson,
} from "@/api/contrato";

const SIN_CONEXION =
  "No pudimos conectar con oufit. Revisa que la computadora esté encendida y en el mismo wifi.";
const CADA_CUANTO_CONSULTAR = 1000;

/** Las prendas del clóset, al día mientras alguna se procesa. */
export function useCloset() {
  const [prendas, setPrendas] = useState<PrendaJson[] | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Sube con cada consulta o prenda nueva, para descartar respuestas que ya quedaron viejas.
  const version = useRef(0);

  const cargar = useCallback(async () => {
    const versionPedida = ++version.current;
    const respuesta = await fetch("/api/prendas", { cache: "no-store" });
    if (!respuesta.ok) throw new Error(`La API respondió ${respuesta.status}`);
    const lista = (await respuesta.json()) as ListaJson;
    if (versionPedida === version.current) setPrendas(lista.prendas);
  }, []);

  const reintentar = useCallback(() => {
    setError(null);
    cargar().catch(() => setError(SIN_CONEXION));
  }, [cargar]);

  useEffect(reintentar, [reintentar]);

  const hayPendientes = prendas?.some((p) => p.estado === "procesando") ?? false;
  useEffect(() => {
    if (!hayPendientes) return;
    // Un corte breve del wifi no merece un aviso: se vuelve a consultar enseguida.
    // Cada consulta espera a la anterior, para no amontonarlas si la red va lenta.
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
  }, [hayPendientes, cargar]);

  async function subir(foto: File) {
    if (foto.size > PESO_MAXIMO) return setError(MENSAJE_PESO);
    setError(null);
    setSubiendo(true);
    try {
      const cuerpo = new FormData();
      cuerpo.set("foto", foto);
      const respuesta = await fetch("/api/prendas", { method: "POST", body: cuerpo });
      if (!respuesta.ok) return setError(((await respuesta.json()) as ErrorJson).error);
      const nueva = (await respuesta.json()) as PrendaJson;
      version.current++;
      setPrendas((actuales) => [nueva, ...(actuales ?? []).filter((p) => p.id !== nueva.id)]);
    } catch {
      setError(SIN_CONEXION);
    } finally {
      setSubiendo(false);
    }
  }

  return { prendas, subiendo, error, subir, reintentar };
}
