"use client";

import { useCallback, useEffect, useState } from "react";
import type { OufitJson, OufitsJson } from "@/api/contrato";
import { estaElOufitAbierto } from "./oufit-abierto";
import { estadoDe, mensajeDe, pedirApi } from "./pedir-api";
import { useConfirmado, type Rechazo } from "./use-confirmado";
import { useConsultaPeriodica } from "./use-consulta-periodica";

export type UsoDeOufits = ReturnType<typeof useOufits>;

interface PeticionDeOufit {
  ruta: string;
  init: RequestInit;
  /** Lo que encabeza el aviso si falla y el dueño ya cerró el oufit. */
  queFallo: string;
  /** Si no basta con cambiar el oufit por como quedó. */
  aplicar?: (actuales: OufitsJson, nuevo: OufitJson) => OufitsJson;
}

/** Cómo terminó la subida de una inspo. `hay_otro`: un oufit sin guardar que nadie aceptó perder. */
type Subida =
  | { resultado: "aceptada" | "fallo" }
  | { resultado: "hay_otro"; id: string; mensaje: string };

/** El que no se ha guardado, si lo hay, y los guardados. */
export const todosLosOufits = ({ sinGuardar, guardados }: OufitsJson): OufitJson[] =>
  sinGuardar ? [sinGuardar, ...guardados] : guardados;

const OUFITS = {
  ruta: "/api/oufits",
  sin: (actuales: OufitsJson, id: string): OufitsJson => ({
    ...actuales,
    sinGuardar: actuales.sinGuardar?.id === id ? null : actuales.sinGuardar,
    guardados: actuales.guardados.filter((oufit) => oufit.id !== id),
  }),
};

/** Cambia ese oufit por como quedó, esté guardado o no. */
function conOufit(actuales: OufitsJson, nuevo: OufitJson): OufitsJson {
  const poner = (oufit: OufitJson) => (oufit.id === nuevo.id ? nuevo : oufit);
  return {
    ...actuales,
    sinGuardar: actuales.sinGuardar && poner(actuales.sinGuardar),
    guardados: actuales.guardados.map(poner),
  };
}

/** Los oufits, al día mientras `activa`: al entrar en la sección y mientras se recrea una inspo. */
export function useOufits(activa: boolean) {
  const { confirmado: oufits, ultimo, cargar, actualizar, cambiar, borrar: quitar } =
    useConfirmado<OufitsJson>(OUFITS);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Se ve junto al oufit: guardarlo, cambiarlo, descartarlo o borrarlo falló.
  const [errorDeOufit, setErrorDeOufit] = useState<{ id: string; mensaje: string } | null>(null);
  // Si se está guardando el oufit o un cambio de sus prendas. De uno en uno: cada respuesta trae el
  // oufit entero, y una que llegara tarde desharía en la pantalla el cambio siguiente.
  const [guardando, setGuardando] = useState(false);
  // Solo se ve mientras no haya nada que mostrar.
  const [errorAlAbrir, setErrorAlAbrir] = useState<string | null>(null);

  const abrir = useCallback(
    () => cargar().catch((causa) => setErrorAlAbrir(mensajeDe(causa))),
    [cargar],
  );

  // Desde la última vez pudieron cambiar las prendas, o recrearse otra inspo desde otro dispositivo.
  useEffect(() => {
    if (activa) void abrir();
  }, [activa, abrir]);

  /** El del oufit sin guardar, si lo hay, para leerlo tras una espera. */
  const idSinGuardar = () => ultimo()?.sinGuardar?.id ?? null;

  const recreando = activa && oufits?.sinGuardar?.estado === "recreando";
  useConsultaPeriodica(recreando, cargar);

  /**
   * Sube la inspo recortada. `descartar` es el oufit sin guardar que el dueño acepta perder. Si hay
   * otro, quizá de otro dispositivo, no se borra: dice cuál, y no avisa. Si falla, sí avisa.
   */
  async function recrear(inspo: File, descartar: string | null): Promise<Subida> {
    olvidarFallos();
    setSubiendo(true);
    const cuerpo = new FormData();
    cuerpo.set("foto", inspo);
    const { rechazo } = await cambiar(
      null,
      () =>
        pedirApi<OufitJson>(`/api/oufits${descartar ? `?descartar=${descartar}` : ""}`, {
          method: "POST",
          body: cuerpo,
        }),
      (actuales, nuevo) => ({ ...actuales, sinGuardar: nuevo }),
    );
    setSubiendo(false);
    if (!rechazo) return { resultado: "aceptada" };
    const mensaje = mensajeDe(rechazo.causa);
    const id = idSinGuardar();
    if (estadoDe(rechazo.causa) === 409 && id) return { resultado: "hay_otro", id, mensaje };
    setError(mensaje);
    return { resultado: "fallo" };
  }

  function olvidarFallos() {
    setError(null);
    setErrorDeOufit(null);
  }

  /** Guarda el oufit o un cambio en él. Dice si se pudo. */
  async function cambiarOufit(
    id: string,
    { ruta, init, queFallo, aplicar = conOufit }: PeticionDeOufit,
  ): Promise<boolean> {
    olvidarFallos();
    setGuardando(true);
    const { rechazo } = await cambiar(
      id,
      () => pedirApi<OufitJson>(`/api/oufits/${id}/${ruta}`, init),
      aplicar,
    );
    if (rechazo) avisarDelFallo(id, queFallo, rechazo);
    setGuardando(false);
    return rechazo === null;
  }

  const guardar = (id: string) =>
    cambiarOufit(id, {
      ruta: "guardado",
      init: { method: "PUT" },
      queFallo: "No pudimos guardar el oufit.",
      aplicar: (actuales, guardado) => {
        const otros = OUFITS.sin(actuales, id);
        return { ...otros, guardados: [guardado, ...otros.guardados] };
      },
    });

  /** El fallo se ve junto al oufit o, si el dueño ya lo cerró, en la sección. */
  function avisarDelFallo(id: string, queFallo: string, { motivo, causa }: Rechazo) {
    if (motivo === "borrado_aqui") return;
    const mensaje = mensajeDe(causa);
    if (motivo === "desaparecio") setError(mensaje);
    else if (estaElOufitAbierto(id) || idSinGuardar() === id)
      setErrorDeOufit({ id, mensaje });
    else setError(`${queFallo} ${mensaje}`);
  }

  /** Vuelve a leer la inspo que falló. */
  const recrearDeNuevo = (id: string) =>
    cambiarOufit(id, {
      ruta: "reintento",
      init: { method: "POST" },
      queFallo: "No pudimos reintentar el oufit.",
    });

  /** Pone una prenda en una pieza o, con null, la quita. Dice si se pudo. */
  const cambiarPieza = (id: string, posicion: number, prenda: string | null) =>
    cambiarOufit(id, {
      ruta: `piezas/${posicion}`,
      init: {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prenda }),
      },
      queFallo: "No pudimos cambiar el oufit.",
    });

  /** Dice si ya no hay nada sin guardar que perder. */
  async function descartar(id: string): Promise<boolean> {
    olvidarFallos();
    const { rechazo } = await quitar(id, () =>
      pedirApi(`/api/oufits/${id}?solo=sin-guardar`, { method: "DELETE" }),
    );
    if (!rechazo) return true;
    if (estadoDe(rechazo.causa) !== 409) {
      avisarDelFallo(id, "No pudimos descartar el oufit.", rechazo);
      return false;
    }
    // Otro dispositivo lo guardó. Si no se pudo consultar de nuevo, aquí aún figura sin guardar.
    if (idSinGuardar() === id) actualizar((actuales) => OUFITS.sin(actuales, id));
    return true;
  }

  /** Borra uno guardado. Dice si ya no está. */
  async function borrar(id: string): Promise<boolean> {
    olvidarFallos();
    const { rechazo } = await quitar(id, () => pedirApi(`/api/oufits/${id}`, { method: "DELETE" }));
    if (rechazo) avisarDelFallo(id, "No pudimos borrar el oufit.", rechazo);
    return rechazo === null;
  }

  function reintentar() {
    setErrorAlAbrir(null);
    void abrir();
  }

  return {
    oufits, subiendo, guardando, error, errorDeOufit, errorAlAbrir,
    idSinGuardar, avisar: setError, olvidarFallos, reintentar, recrear, recrearDeNuevo, guardar, cambiarPieza,
    descartar, borrar,
  };
}
