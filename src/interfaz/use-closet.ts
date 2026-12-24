"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { conCambios, type CambiosDeEtiquetas, type Etiquetas } from "@/closet/etiquetas";
import {
  MENSAJE_PESO, PESO_MAXIMO, type ErrorJson, type ListaJson, type PrendaJson,
} from "@/api/contrato";
import { cerrarPrenda, estaAbierta } from "./prenda-abierta";

const SIN_CONEXION =
  "No pudimos conectar con oufit. Revisa que la computadora esté encendida y en el mismo wifi.";
const FALLO_DEL_SERVIDOR = "Algo falló en oufit. Inténtalo de nuevo.";
const CADA_CUANTO_CONSULTAR = 1000;

/** La API respondió con un error; su mensaje se puede mostrar tal cual. */
class ErrorDeApi extends Error {
  constructor(mensaje: string, readonly estado: number) {
    super(mensaje);
  }
}

async function pedirApi<T>(ruta: string, init?: RequestInit): Promise<T> {
  const respuesta = await fetch(ruta, init);
  if (respuesta.status === 204) return undefined as T;
  if (respuesta.ok) return (await respuesta.json()) as T;
  const cuerpo = (await respuesta.json().catch(() => null)) as ErrorJson | null;
  throw new ErrorDeApi(cuerpo?.error ?? FALLO_DEL_SERVIDOR, respuesta.status);
}

const mensajeDe = (causa: unknown) => (causa instanceof ErrorDeApi ? causa.message : SIN_CONEXION);

export type UsoDelCloset = ReturnType<typeof useCloset>;

/** Un cambio puede depender de las etiquetas que la prenda tenga al guardarlo. */
export type Correccion = CambiosDeEtiquetas | ((actuales: Etiquetas) => CambiosDeEtiquetas);

/** Una foto nueva que se está subiendo, o la misma, que se vuelve a procesar. */
export type CambioDeFoto = "subiendo" | "reprocesando";

/** La foto que representa a la prenda: la original, mientras no haya otra mejor. */
export const fotoDe = ({ fotos }: PrendaJson) => fotos.catalogo ?? fotos.original;

/** Las prendas del clóset, al día mientras alguna se procesa. */
export function useCloset() {
  // Lo último que confirmó el servidor.
  const [confirmadas, setConfirmadas] = useState<PrendaJson[] | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorDePrenda, setErrorDePrenda] = useState<{ id: string; mensaje: string } | null>(null);
  // Se muestran encima de lo confirmado, para que cada toque se vea al instante.
  const [cambios, setCambios] = useState<Record<string, CambiosDeEtiquetas>>({});
  // Prendas con un cambio de foto pedido y aún sin respuesta.
  const [cambiosDeFoto, setCambiosDeFoto] = useState<Record<string, CambioDeFoto | undefined>>({});
  const guardado = useRef({ cola: Promise.resolve(), pendientes: 0 });
  // Sube con cada consulta o prenda nueva, para descartar respuestas que ya quedaron viejas.
  const version = useRef(0);

  const cargar = useCallback(async () => {
    const versionPedida = ++version.current;
    const lista = await pedirApi<ListaJson>("/api/prendas", { cache: "no-store" });
    if (versionPedida === version.current) setConfirmadas(lista.prendas);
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

  const prendas = confirmadas?.map((p) => ({
    ...p,
    etiquetas: conCambios(p.etiquetas, cambios[p.id] ?? {}),
  })) ?? null;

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
      setConfirmadas((actuales) => [nueva, ...(actuales ?? []).filter((p) => p.id !== nueva.id)]);
    } catch (causa) {
      setError(mensajeDe(causa));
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
    setCambios((actuales) => ({ ...actuales, [id]: { ...actuales[id], ...nuevos } }));
    const { current: guardando } = guardado;
    guardando.pendientes++;
    guardando.cola = guardando.cola.then(async () => {
      try {
        // Otro dispositivo pudo cambiarlas: se parte de lo que el servidor tiene ahora.
        const porGuardar =
          typeof correccion === "function"
            ? correccion((await pedirApi<PrendaJson>(`/api/prendas/${id}`)).etiquetas)
            : correccion;
        const corregida = await pedirApi<PrendaJson>(`/api/prendas/${id}/etiquetas`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(porGuardar),
        });
        version.current++;
        // Solo las etiquetas: el resto pudo cambiar mientras llegaba esta respuesta.
        setConfirmadas((actuales) => actuales?.map((p) => (p.id === id ? { ...p, etiquetas: corregida.etiquetas } : p)) ?? null);
      } catch (causa) {
        avisarDelFallo(id, "No pudimos guardar las etiquetas.", causa);
      }
      // Lo que no se pudo guardar vuelve a verse como lo tiene el servidor.
      if (--guardando.pendientes === 0) setCambios({});
    });
  }

  async function cambiarFoto(id: string, cambio: CambioDeFoto, ruta: string, init: RequestInit) {
    olvidarFallos();
    setCambiosDeFoto((actuales) => ({ ...actuales, [id]: cambio }));
    try {
      const cambiada = await pedirApi<PrendaJson>(`/api/prendas/${id}/${ruta}`, init);
      version.current++;
      setConfirmadas((actuales) => actuales?.map((p) => (p.id === id ? cambiada : p)) ?? null);
    } catch (causa) {
      const estado = causa instanceof ErrorDeApi ? causa.estado : null;
      if (estado === 404) {
        // Se borró en otro dispositivo.
        version.current++;
        setConfirmadas((actuales) => actuales?.filter((p) => p.id !== id) ?? null);
        setError(mensajeDe(causa));
        if (estaAbierta(id)) cerrarPrenda();
        return;
      }
      // Otro dispositivo ya la está procesando: se muestra así.
      if (estado === 409) await cargar().catch(() => {});
      if (estado !== 409 || cambio === "subiendo")
        avisarDelFallo(
          id,
          cambio === "subiendo" ? "No pudimos cambiar la foto." : "No pudimos volver a procesar la prenda.",
          causa,
        );
    } finally {
      setCambiosDeFoto((actuales) => ({ ...actuales, [id]: undefined }));
    }
  }

  const reprocesar = (id: string) =>
    cambiarFoto(id, "reprocesando", "procesamiento", { method: "POST" });

  function reemplazarFoto(id: string, foto: File) {
    olvidarFallos();
    if (foto.size > PESO_MAXIMO) return setErrorDePrenda({ id, mensaje: MENSAJE_PESO });
    const cuerpo = new FormData();
    cuerpo.set("foto", foto);
    void cambiarFoto(id, "subiendo", "fotos/original", { method: "PUT", body: cuerpo });
  }

  /** Dice si la prenda ya no está. */
  async function borrar(id: string): Promise<boolean> {
    olvidarFallos();
    try {
      await pedirApi(`/api/prendas/${id}`, { method: "DELETE" });
    } catch (causa) {
      // Si ya no existe, no hay nada que borrar: se quita de la pantalla igual.
      if (!(causa instanceof ErrorDeApi && causa.estado === 404)) {
        avisarDelFallo(id, "No pudimos borrar la prenda.", causa);
        return false;
      }
    }
    version.current++;
    setConfirmadas((actuales) => actuales?.filter((p) => p.id !== id) ?? null);
    return true;
  }

  return {
    prendas, subiendo, error, errorDePrenda, cambiosDeFoto,
    subir, reintentar, corregir, reprocesar, reemplazarFoto, borrar,
  };
}
