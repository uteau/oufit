"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { OufitJson, OufitsJson } from "@/api/contrato";
import { estaElOufitAbierto } from "./oufit-abierto";
import { estadoDe, mensajeDe, pedirApi } from "./pedir-api";

const CADA_CUANTO_CONSULTAR = 1000;

export type UsoDeOufits = ReturnType<typeof useOufits>;

/** Los oufits, al día mientras `activa`: al entrar en la sección y mientras se recrea una inspo. */
export function useOufits(activa: boolean) {
  const [oufits, setOufits] = useState<OufitsJson | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Se ve junto al oufit: guardarlo, descartarlo o borrarlo falló.
  const [errorDeOufit, setErrorDeOufit] = useState<{ id: string; mensaje: string } | null>(null);
  const [guardando, setGuardando] = useState(false);
  // Solo se ve mientras no haya nada que mostrar.
  const [errorAlAbrir, setErrorAlAbrir] = useState<string | null>(null);
  // Sube con cada consulta o cambio, para descartar respuestas que ya quedaron viejas.
  const version = useRef(0);

  function actualizar(cambiar: (actuales: OufitsJson) => OufitsJson) {
    version.current++;
    setOufits((actuales) => actuales && cambiar(actuales));
  }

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
    setError(null);
    setSubiendo(true);
    try {
      const cuerpo = new FormData();
      cuerpo.set("foto", inspo);
      const nuevo = await pedirApi<OufitJson>("/api/oufits", { method: "POST", body: cuerpo });
      actualizar((actuales) => ({ ...actuales, sinGuardar: nuevo }));
    } catch (causa) {
      setError(mensajeDe(causa));
    } finally {
      setSubiendo(false);
    }
  }

  function olvidarFallos() {
    setError(null);
    setErrorDeOufit(null);
  }

  const sinEl = (id: string) => (actuales: OufitsJson) => ({
    ...actuales,
    sinGuardar: actuales.sinGuardar?.id === id ? null : actuales.sinGuardar,
    guardados: actuales.guardados.filter((oufit) => oufit.id !== id),
  });

  async function guardar(id: string) {
    olvidarFallos();
    setGuardando(true);
    try {
      const guardado = await pedirApi<OufitJson>(`/api/oufits/${id}/guardado`, { method: "PUT" });
      actualizar((actuales) => {
        const otros = sinEl(id)(actuales);
        return { ...otros, guardados: [guardado, ...otros.guardados] };
      });
    } catch (causa) {
      // Se descartó o se sustituyó en otro dispositivo: deja de verse aquí también.
      if (estadoDe(causa) === 404) {
        actualizar(sinEl(id));
        setError(mensajeDe(causa));
        await cargar().catch(() => {});
      } else setErrorDeOufit({ id, mensaje: mensajeDe(causa) });
    } finally {
      setGuardando(false);
    }
  }

  /** Dice si ya no hay nada sin guardar que perder. */
  async function descartar(id: string): Promise<boolean> {
    olvidarFallos();
    try {
      await pedirApi(`/api/oufits/${id}?solo=sin-guardar`, { method: "DELETE" });
    } catch (causa) {
      const estado = estadoDe(causa);
      if (estado !== 404 && estado !== 409) {
        setErrorDeOufit({ id, mensaje: mensajeDe(causa) });
        return false;
      }
      // Otro dispositivo se adelantó: lo borró o, con un 409, lo guardó, y ahora está en la lista.
      actualizar(sinEl(id));
      void cargar().catch(() => {});
      return true;
    }
    actualizar(sinEl(id));
    return true;
  }

  /** Borra uno guardado. Dice si ya no está. */
  async function borrar(id: string): Promise<boolean> {
    olvidarFallos();
    try {
      await pedirApi(`/api/oufits/${id}`, { method: "DELETE" });
    } catch (causa) {
      if (estadoDe(causa) !== 404) {
        const mensaje = mensajeDe(causa);
        if (estaElOufitAbierto(id)) setErrorDeOufit({ id, mensaje });
        else setError(`No pudimos borrar el oufit. ${mensaje}`);
        return false;
      }
    }
    actualizar(sinEl(id));
    return true;
  }

  function reintentar() {
    setErrorAlAbrir(null);
    void abrir();
  }

  return {
    oufits, subiendo, guardando, error, errorDeOufit, errorAlAbrir,
    avisar: setError, reintentar, recrear, guardar, descartar, borrar,
  };
}
