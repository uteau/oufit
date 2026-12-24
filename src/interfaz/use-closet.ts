"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CAMPOS, conCambios, type CambiosDeEtiquetas, type Etiquetas } from "@/closet/etiquetas";
import {
  MENSAJE_PESO, PESO_MAXIMO, type ListaJson, type PorCompletarJson, type PrendaJson,
} from "@/api/contrato";
import { estadoDe, mensajeDe, pedirApi } from "./pedir-api";
import { cerrarPrenda, estaAbierta } from "./prenda-abierta";

const CADA_CUANTO_CONSULTAR = 1000;

const POR_COMPLETAR = "/api/etiquetas/por-completar";

/** Lo que puede cambiar qué prendas se pueden completar. */
const huellaDe = (prendas: PrendaJson[] | null) =>
  prendas
    ?.map(({ id, estado, etiquetando, etiquetas }) =>
      [id, estado, etiquetando, ...CAMPOS.filter((campo) => !etiquetas[campo])].join(),
    )
    .join(" ") ?? null;

export type UsoDelCloset = ReturnType<typeof useCloset>;

/** Un cambio puede depender de las etiquetas que la prenda tenga al guardarlo. */
export type Correccion = CambiosDeEtiquetas | ((actuales: Etiquetas) => CambiosDeEtiquetas);

/** Una foto nueva que se está subiendo, o la misma, que se vuelve a procesar. */
export type CambioDeFoto = "subiendo" | "reprocesando";

interface PeticionDeFoto {
  cambio: CambioDeFoto;
  ruta: string;
  init: RequestInit;
  /** Lo que encabeza el aviso si falla y el dueño ya no está en el detalle. */
  queFallo: string;
}

/** Las prendas del clóset, al día mientras alguna se procesa o espera sugerencias. */
export function useCloset() {
  // Lo último que confirmó el servidor.
  const [confirmadas, setConfirmadas] = useState<PrendaJson[] | null>(null);
  // Lo mismo, para leerlo tras una espera: `confirmadas` sería la de antes de esperar.
  const ultimas = useRef<PrendaJson[] | null>(null);
  const [hayPorCompletar, setHayPorCompletar] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorDePrenda, setErrorDePrenda] = useState<{ id: string; mensaje: string } | null>(null);
  // Se muestran encima de lo confirmado, para que cada toque se vea al instante. En su orden:
  // un tipo elegido después de una clase la quita, y elegido antes, no.
  const [cambios, setCambios] = useState<Record<string, CambiosDeEtiquetas[]>>({});
  // Prendas con un cambio de foto pedido y aún sin respuesta.
  const [cambiosDeFoto, setCambiosDeFoto] = useState<Record<string, CambioDeFoto | undefined>>({});
  const guardado = useRef({ cola: Promise.resolve(), pendientes: 0 });
  // Prendas que el dueño está borrando desde aquí.
  const borrando = useRef(new Set<string>());
  // Sube con cada consulta o cambio, para descartar respuestas que ya quedaron viejas.
  const version = useRef(0);

  const mostrar = useCallback((prendas: PrendaJson[] | null) => {
    ultimas.current = prendas;
    setConfirmadas(prendas);
  }, []);

  const enLista = (id: string) => ultimas.current?.find((p) => p.id === id);

  function actualizar(cambiar: (prenda: PrendaJson) => PrendaJson) {
    version.current++;
    mostrar(ultimas.current?.map(cambiar) ?? null);
  }

  function quitar(id: string) {
    version.current++;
    mostrar(ultimas.current?.filter((p) => p.id !== id) ?? null);
  }

  const cargar = useCallback(async () => {
    const versionPedida = ++version.current;
    const lista = await pedirApi<ListaJson>("/api/prendas", { cache: "no-store" });
    if (versionPedida === version.current) mostrar(lista.prendas);
  }, [mostrar]);

  const abrir = useCallback(
    () => cargar().catch((causa) => setError(mensajeDe(causa))),
    [cargar],
  );

  useEffect(() => void abrir(), [abrir]);

  function reintentar() {
    setError(null);
    void abrir();
  }

  // Solo el servidor sabe si hay key y qué campos vació el dueño a propósito.
  const huella = huellaDe(confirmadas);
  useEffect(() => {
    if (huella === null) return;
    let activo = true;
    pedirApi<PorCompletarJson>(POR_COMPLETAR, { cache: "no-store" }).then(
      ({ prendas: ids }) => activo && setHayPorCompletar(ids.length > 0),
      // Es una ayuda opcional: sin respuesta, se queda como estaba.
      () => {},
    );
    return () => {
      activo = false;
    };
  }, [huella]);

  const prendas = confirmadas?.map((p) => ({
    ...p,
    etiquetas: (cambios[p.id] ?? []).reduce(conCambios, p.etiquetas),
  })) ?? null;

  const hayPendientes =
    prendas?.some((p) => p.estado === "procesando" || p.etiquetando) ?? false;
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

  /** Dice si la prenda nueva ya está en el clóset. */
  async function subir(foto: File): Promise<boolean> {
    if (foto.size > PESO_MAXIMO) {
      setError(MENSAJE_PESO);
      return false;
    }
    setError(null);
    setSubiendo(true);
    try {
      const cuerpo = new FormData();
      cuerpo.set("foto", foto);
      const nueva = await pedirApi<PrendaJson>("/api/prendas", { method: "POST", body: cuerpo });
      version.current++;
      mostrar([nueva, ...(ultimas.current ?? []).filter((p) => p.id !== nueva.id)]);
      return true;
    } catch (causa) {
      setError(mensajeDe(causa));
      return false;
    } finally {
      setSubiendo(false);
    }
  }

  /** El fallo se ve en el detalle de la prenda o, si el dueño ya salió de ahí, en el clóset. */
  function avisarDelFallo(id: string, queFallo: string, causa: unknown) {
    const mensaje = mensajeDe(causa);
    if (estaAbierta(id)) setErrorDePrenda({ id, mensaje });
    else setError(`${queFallo} ${mensaje}`);
  }

  function olvidarFallos() {
    setError(null);
    setErrorDePrenda(null);
  }

  /** Los cambios se guardan en el orden en que se hicieron. */
  function corregir(id: string, correccion: Correccion) {
    const prenda = prendas?.find((p) => p.id === id);
    if (!prenda) return;
    olvidarFallos();
    const nuevos = typeof correccion === "function" ? correccion(prenda.etiquetas) : correccion;
    setCambios((actuales) => ({ ...actuales, [id]: [...(actuales[id] ?? []), nuevos] }));
    const { current: guardando } = guardado;
    guardando.pendientes++;
    guardando.cola = guardando.cola.then(async () => {
      try {
        // Otro dispositivo pudo cambiarlas: se parte de lo que el servidor tiene ahora.
        const porGuardar =
          typeof correccion === "function"
            ? correccion((await pedirApi<PrendaJson>(`/api/prendas/${id}`)).etiquetas)
            : correccion;
        const guardada = await pedirApi<PrendaJson>(`/api/prendas/${id}/etiquetas`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(porGuardar),
        });
        // Solo lo corregido: mientras llegaba esta respuesta pudo cambiar el resto, y también
        // las sugerencias de la IA.
        actualizar((p) =>
          p.id === id ? { ...p, etiquetas: conCambios(p.etiquetas, porGuardar) } : p,
        );
        // Si otro dispositivo cambió el tipo antes, la clase que se ve aquí ya no existe.
        // No se copia de la respuesta, que también pudo quedar vieja: se vuelve a consultar.
        if (guardada.etiquetas.clase?.valor !== enLista(id)?.etiquetas.clase?.valor)
          await cargar().catch(() => {});
      } catch (causa) {
        // El tipo pudo cambiar en otra parte y la clase ya no sirve: se muestran las de ahora.
        if (estadoDe(causa) === 400) await cargar().catch(() => {});
        avisarDelFallo(id, "No pudimos guardar las etiquetas.", causa);
      }
      // Lo que no se pudo guardar vuelve a verse como lo tiene el servidor.
      if (--guardando.pendientes === 0) setCambios({});
    });
  }

  async function cambiarFoto(id: string, { cambio, ruta, init, queFallo }: PeticionDeFoto) {
    olvidarFallos();
    setCambiosDeFoto((actuales) => ({ ...actuales, [id]: cambio }));
    try {
      const cambiada = await pedirApi<PrendaJson>(`/api/prendas/${id}/${ruta}`, init);
      // Las etiquetas no: el dueño pudo corregirlas mientras llegaba esta respuesta.
      actualizar((p) => (p.id === id ? { ...cambiada, etiquetas: p.etiquetas } : p));
    } catch (causa) {
      const estado = estadoDe(causa);
      if (estado === 404) {
        // Si la está borrando el propio dueño, de quitarla se encarga `borrar`.
        if (borrando.current.has(id)) return;
        // Si seguía en la lista, se borró en otro dispositivo.
        if (enLista(id)) setError(mensajeDe(causa));
        quitar(id);
        if (estaAbierta(id)) cerrarPrenda();
        return;
      }
      // Otro dispositivo se adelantó: se muestra cómo está ahora.
      if (estado === 409) await cargar().catch(() => {});
      // Quien quería reprocesarla y ya la ve procesándose no necesita un aviso.
      const yaSeVe = cambio === "reprocesando" && enLista(id)?.estado === "procesando";
      if (estado !== 409 || !yaSeVe) avisarDelFallo(id, queFallo, causa);
    } finally {
      setCambiosDeFoto((actuales) => ({ ...actuales, [id]: undefined }));
    }
  }

  const reprocesar = (id: string) =>
    cambiarFoto(id, {
      cambio: "reprocesando",
      ruta: "procesamiento",
      init: { method: "POST" },
      queFallo: "No pudimos volver a procesar la prenda.",
    });

  function reemplazarFoto(id: string, foto: File) {
    olvidarFallos();
    if (foto.size > PESO_MAXIMO) return setErrorDePrenda({ id, mensaje: MENSAJE_PESO });
    const cuerpo = new FormData();
    cuerpo.set("foto", foto);
    void cambiarFoto(id, {
      cambio: "subiendo",
      ruta: "fotos/original",
      init: { method: "PUT", body: cuerpo },
      queFallo: "No pudimos cambiar la foto.",
    });
  }

  /** Qué prendas se pueden completar ahora, o null si no se pudo saber. */
  async function consultarPorCompletar(): Promise<string[] | null> {
    olvidarFallos();
    try {
      const { prendas: ids } = await pedirApi<PorCompletarJson>(POR_COMPLETAR, { cache: "no-store" });
      setHayPorCompletar(ids.length > 0);
      return ids;
    } catch (causa) {
      setError(mensajeDe(causa));
      return null;
    }
  }

  /** Devuelve las que quedaron pedidas, o null si no se pudo. */
  async function completar(ids: string[]): Promise<string[] | null> {
    olvidarFallos();
    try {
      const { prendas: pedidas } = await pedirApi<PorCompletarJson>(POR_COMPLETAR, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prendas: ids }),
      });
      actualizar((p) => (pedidas.includes(p.id) ? { ...p, etiquetando: true } : p));
      // Si alguna ya no se podía completar, el clóset cambió en otra parte.
      if (pedidas.length < ids.length) await cargar().catch(() => {});
      return pedidas;
    } catch (causa) {
      setError(mensajeDe(causa));
      return null;
    }
  }

  /**
   * Pone al día en cuántos oufits está: pudo cambiar en la otra sección o en otro dispositivo.
   * Dice si se puede seguir con el borrado.
   */
  async function contarOufits(id: string): Promise<boolean> {
    olvidarFallos();
    try {
      const { oufits } = await pedirApi<PrendaJson>(`/api/prendas/${id}`, { cache: "no-store" });
      actualizar((p) => (p.id === id ? { ...p, oufits } : p));
    } catch (causa) {
      // Si ya no existe, se sigue: de quitarla de la pantalla se encarga `borrar`.
      if (estadoDe(causa) !== 404) {
        avisarDelFallo(id, "No pudimos borrar la prenda.", causa);
        return false;
      }
    }
    return true;
  }

  /** Dice si la prenda ya no está. */
  async function borrar(id: string): Promise<boolean> {
    olvidarFallos();
    borrando.current.add(id);
    try {
      await pedirApi(`/api/prendas/${id}`, { method: "DELETE" });
    } catch (causa) {
      // Si ya no existe, no hay nada que borrar: se quita de la pantalla igual.
      if (estadoDe(causa) !== 404) {
        avisarDelFallo(id, "No pudimos borrar la prenda.", causa);
        return false;
      }
    } finally {
      borrando.current.delete(id);
    }
    quitar(id);
    return true;
  }

  return {
    prendas, subiendo, error, errorDePrenda, cambiosDeFoto, hayPorCompletar,
    consultarPorCompletar, completar, subir, reintentar, corregir, reprocesar, reemplazarFoto, contarOufits,
    borrar,
  };
}
