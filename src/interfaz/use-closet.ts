"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  MENSAJE_PESO, PESO_MAXIMO, type ErrorJson, type ListaJson, type PrendaJson,
} from "@/api/contrato";

const SIN_CONEXION =
  "No pudimos conectar con oufit. Revisa que la computadora esté encendida y en el mismo wifi.";
const FALLO_DEL_SERVIDOR = "Algo falló en oufit. Inténtalo de nuevo.";
const CADA_CUANTO_CONSULTAR = 1000;

/** La API respondió con un error; su mensaje se puede mostrar tal cual. */
class ErrorDeApi extends Error {}

async function pedirApi<T>(ruta: string, init?: RequestInit): Promise<T> {
  const respuesta = await fetch(ruta, init);
  if (respuesta.ok) return (await respuesta.json()) as T;
  const cuerpo = (await respuesta.json().catch(() => null)) as ErrorJson | null;
  throw new ErrorDeApi(cuerpo?.error ?? FALLO_DEL_SERVIDOR);
}

const mensajeDe = (causa: unknown) => (causa instanceof ErrorDeApi ? causa.message : SIN_CONEXION);

/** Las prendas del clóset, al día mientras alguna se procesa. */
export function useCloset() {
  const [prendas, setPrendas] = useState<PrendaJson[] | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Sube con cada consulta o prenda nueva, para descartar respuestas que ya quedaron viejas.
  const version = useRef(0);

  const cargar = useCallback(async () => {
    const versionPedida = ++version.current;
    const lista = await pedirApi<ListaJson>("/api/prendas", { cache: "no-store" });
    if (versionPedida === version.current) setPrendas(lista.prendas);
  }, []);

  const abrir = useCallback(
    () => cargar().catch((causa) => setError(mensajeDe(causa))),
    [cargar],
  );

  useEffect(() => void abrir(), [abrir]);

  function reintentar() {
    setError(null);
    void abrir();
  }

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
      const nueva = await pedirApi<PrendaJson>("/api/prendas", { method: "POST", body: cuerpo });
      version.current++;
      setPrendas((actuales) => [nueva, ...(actuales ?? []).filter((p) => p.id !== nueva.id)]);
    } catch (causa) {
      setError(mensajeDe(causa));
    } finally {
      setSubiendo(false);
    }
  }

  return { prendas, subiendo, error, subir, reintentar };
}
