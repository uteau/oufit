"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { OufitJson, OufitsJson } from "@/api/contrato";
import { estaElOufitAbierto } from "./oufit-abierto";
import { estadoDe, mensajeDe, pedirApi } from "./pedir-api";
import { cerrarRecorte, estaElRecorteAbierto } from "./recorte-abierto";
import { useConsultaPeriodica } from "./use-consulta-periodica";

export type UsoDeOufits = ReturnType<typeof useOufits>;

/** El que no se ha guardado, si lo hay, y los guardados. */
export const todosLosOufits = ({ sinGuardar, guardados }: OufitsJson): OufitJson[] =>
  sinGuardar ? [sinGuardar, ...guardados] : guardados;

/** Los oufits, al día mientras `activa`: al entrar en la sección y mientras se recrea una inspo. */
export function useOufits(activa: boolean) {
  const [oufits, setOufits] = useState<OufitsJson | null>(null);
  // Lo mismo, para leerlo tras una espera: `oufits` serían los de antes de esperar.
  const ultimos = useRef<OufitsJson | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Se ve junto al oufit: guardarlo, cambiarlo, descartarlo o borrarlo falló.
  const [errorDeOufit, setErrorDeOufit] = useState<{ id: string; mensaje: string } | null>(null);
  // Si se está guardando el oufit o un cambio de sus prendas. De uno en uno: cada respuesta trae el
  // oufit entero, y una que llegara tarde desharía en la pantalla el cambio siguiente.
  const [guardando, setGuardando] = useState(false);
  // Solo se ve mientras no haya nada que mostrar.
  const [errorAlAbrir, setErrorAlAbrir] = useState<string | null>(null);
  // Sube con cada consulta o cambio, para descartar respuestas que ya quedaron viejas.
  const version = useRef(0);

  const mostrar = useCallback((nuevos: OufitsJson | null) => {
    ultimos.current = nuevos;
    setOufits(nuevos);
  }, []);

  function actualizar(cambiar: (actuales: OufitsJson) => OufitsJson) {
    version.current++;
    mostrar(ultimos.current && cambiar(ultimos.current));
  }

  const cargar = useCallback(async () => {
    const versionPedida = ++version.current;
    const lista = await pedirApi<OufitsJson>("/api/oufits", { cache: "no-store" });
    if (versionPedida === version.current) mostrar(lista);
  }, [mostrar]);

  const abrir = useCallback(
    () => cargar().catch((causa) => setErrorAlAbrir(mensajeDe(causa))),
    [cargar],
  );

  // Desde la última vez pudieron cambiar las prendas, o recrearse otra inspo desde otro dispositivo.
  useEffect(() => {
    if (activa) void abrir();
  }, [activa, abrir]);

  // También uno guardado: se puede reintentar si no se compararon las fotos.
  const recreando =
    activa && oufits !== null && todosLosOufits(oufits).some(({ estado }) => estado === "recreando");
  useConsultaPeriodica(recreando, cargar);

  /**
   * Sube la inspo recortada y cierra el recorte. `descartar` es el oufit sin guardar que el dueño
   * acepta perder. Si hay otro, quizá de otro dispositivo, no se borra: devuelve su identificador
   * para preguntar. Si falla, el recorte sigue abierto, con el aviso.
   */
  async function recrear(inspo: File, descartar: string | null): Promise<string | null> {
    olvidarFallos();
    setSubiendo(true);
    try {
      const cuerpo = new FormData();
      cuerpo.set("foto", inspo);
      const nuevo = await pedirApi<OufitJson>(
        `/api/oufits${descartar ? `?descartar=${descartar}` : ""}`,
        { method: "POST", body: cuerpo },
      );
      actualizar((actuales) => ({ ...actuales, sinGuardar: nuevo }));
      if (estaElRecorteAbierto()) cerrarRecorte();
    } catch (causa) {
      if (estadoDe(causa) === 409) {
        await cargar().catch(() => {});
        const hay = ultimos.current?.sinGuardar;
        // Si el dueño ya cerró el recorte, no hay inspo por la que preguntar.
        if (hay && estaElRecorteAbierto()) return hay.id;
      }
      setError(mensajeDe(causa));
    } finally {
      setSubiendo(false);
    }
    return null;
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

  /** Dice si se pudo. */
  async function guardar(id: string): Promise<boolean> {
    olvidarFallos();
    setGuardando(true);
    try {
      const guardado = await pedirApi<OufitJson>(`/api/oufits/${id}/guardado`, { method: "PUT" });
      actualizar((actuales) => {
        const otros = sinEl(id)(actuales);
        return { ...otros, guardados: [guardado, ...otros.guardados] };
      });
      return true;
    } catch (causa) {
      await mostrarFallo(id, "No pudimos guardar el oufit.", causa);
      return false;
    } finally {
      setGuardando(false);
    }
  }

  /** Cambia ese oufit por como quedó, esté guardado o no. */
  function actualizarOufit(nuevo: OufitJson) {
    const poner = (oufit: OufitJson) => (oufit.id === nuevo.id ? nuevo : oufit);
    actualizar((actuales) => ({
      ...actuales,
      sinGuardar: actuales.sinGuardar && poner(actuales.sinGuardar),
      guardados: actuales.guardados.map(poner),
    }));
  }

  /** El fallo se ve junto al oufit o, si el dueño ya lo cerró, en la sección. */
  function avisarDelFallo(id: string, queFallo: string, causa: unknown) {
    const mensaje = mensajeDe(causa);
    if (estaElOufitAbierto(id) || ultimos.current?.sinGuardar?.id === id)
      setErrorDeOufit({ id, mensaje });
    else setError(`${queFallo} ${mensaje}`);
  }

  /** Enseña por qué no se pudo cambiar el oufit y, si respondió la API, cómo está ahora. */
  async function mostrarFallo(id: string, queFallo: string, causa: unknown) {
    if (estadoDe(causa) === 404) {
      // Se borró o se sustituyó en otro dispositivo: deja de verse aquí también.
      actualizar(sinEl(id));
      setError(mensajeDe(causa));
    } else avisarDelFallo(id, queFallo, causa);
    // La rechazó porque algo cambió en otra parte.
    if (estadoDe(causa) !== null) await cargar().catch(() => {});
  }

  /** Repite lo que falló. `sustituir` acepta perder las prendas elegidas a mano. */
  async function recrearDeNuevo(id: string, sustituir: boolean) {
    olvidarFallos();
    setGuardando(true);
    try {
      actualizarOufit(
        await pedirApi<OufitJson>(
          `/api/oufits/${id}/reintento${sustituir ? "?sustituir=cambios" : ""}`,
          { method: "POST" },
        ),
      );
    } catch (causa) {
      await mostrarFallo(id, "No pudimos reintentar el oufit.", causa);
    } finally {
      setGuardando(false);
    }
  }

  /** Pone una prenda en una pieza o, con null, la quita. Dice si se pudo. */
  async function cambiarPieza(id: string, posicion: number, prenda: string | null): Promise<boolean> {
    olvidarFallos();
    setGuardando(true);
    try {
      const cambiado = await pedirApi<OufitJson>(`/api/oufits/${id}/piezas/${posicion}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prenda }),
      });
      actualizarOufit(cambiado);
      return true;
    } catch (causa) {
      await mostrarFallo(id, "No pudimos cambiar el oufit.", causa);
      return false;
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
        avisarDelFallo(id, "No pudimos descartar el oufit.", causa);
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
        avisarDelFallo(id, "No pudimos borrar el oufit.", causa);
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
    avisar: setError, olvidarFallos, reintentar, recrear, recrearDeNuevo, guardar, cambiarPieza,
    descartar, borrar,
  };
}
