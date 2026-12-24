"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CambiosDeEtiquetas } from "@/closet/etiquetas";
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
  if (respuesta.status === 204) return undefined as T;
  if (respuesta.ok) return (await respuesta.json()) as T;
  const cuerpo = (await respuesta.json().catch(() => null)) as ErrorJson | null;
  throw new ErrorDeApi(cuerpo?.error ?? FALLO_DEL_SERVIDOR);
}

const mensajeDe = (causa: unknown) => (causa instanceof ErrorDeApi ? causa.message : SIN_CONEXION);

export type UsoDelCloset = ReturnType<typeof useCloset>;

/** Cómo se verá la prenda cuando se guarden los cambios que el dueño acaba de hacer. */
function conCambios(prenda: PrendaJson, cambios: CambiosDeEtiquetas | undefined): PrendaJson {
  if (!cambios) return prenda;
  const fijadas = Object.entries(cambios).map(([campo, valor]) => [
    campo,
    valor.length > 0 ? { valor, origen: "dueno" } : null,
  ]);
  return { ...prenda, etiquetas: { ...prenda.etiquetas, ...Object.fromEntries(fijadas) } };
}

/** Las prendas del clóset, al día mientras alguna se procesa. */
export function useCloset() {
  // Lo último que confirmó el servidor.
  const [confirmadas, setPrendas] = useState<PrendaJson[] | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorDePrenda, setErrorDePrenda] = useState<{ id: string; mensaje: string } | null>(null);
  // Se muestran encima de lo confirmado, para que cada toque se vea al instante.
  const [cambios, setCambios] = useState<Record<string, CambiosDeEtiquetas>>({});
  const guardado = useRef({ cola: Promise.resolve(), pendientes: 0 });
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

  const prendas = confirmadas?.map((p) => conCambios(p, cambios[p.id])) ?? null;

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

  /** Los cambios se guardan en el orden en que se hicieron. */
  function corregir(id: string, nuevos: CambiosDeEtiquetas) {
    setErrorDePrenda(null);
    setCambios((actuales) => ({ ...actuales, [id]: { ...actuales[id], ...nuevos } }));
    const { current: guardando } = guardado;
    guardando.pendientes++;
    guardando.cola = guardando.cola.then(async () => {
      try {
        const corregida = await pedirApi<PrendaJson>(`/api/prendas/${id}/etiquetas`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(nuevos),
        });
        version.current++;
        setPrendas((actuales) => actuales?.map((p) => (p.id === id ? corregida : p)) ?? null);
      } catch (causa) {
        setErrorDePrenda({ id, mensaje: mensajeDe(causa) });
      }
      // Lo que no se pudo guardar vuelve a verse como lo tiene el servidor.
      if (--guardando.pendientes === 0) setCambios({});
    });
  }

  /** Dice si la prenda se borró. */
  async function borrar(id: string): Promise<boolean> {
    setErrorDePrenda(null);
    try {
      await pedirApi(`/api/prendas/${id}`, { method: "DELETE" });
    } catch (causa) {
      setErrorDePrenda({ id, mensaje: mensajeDe(causa) });
      return false;
    }
    version.current++;
    setPrendas((actuales) => actuales?.filter((p) => p.id !== id) ?? null);
    return true;
  }

  return { prendas, subiendo, error, errorDePrenda, subir, reintentar, corregir, borrar };
}
