import { useCallback, useRef, useState } from "react";
import { estadoDe, pedirApi } from "./pedir-api";

/** Cómo se consulta la API y cómo se quita una prenda o un oufit de lo que devuelve. */
interface OpcionesConfirmado<T> {
  /** De dónde se consulta. */
  ruta: string;
  sin: (actual: T, id: string) => T;
}

/**
 * Por qué no se hizo un cambio:
 * - `desaparecio`: se borró en otro dispositivo, y ya no está en la pantalla.
 * - `borrado_aqui`: lo borró el dueño desde aquí, o lo está borrando. No hay nada que avisar.
 * - `fallo`: lo demás. Si respondió la API, ya se ve cómo está ahora.
 */
export interface Rechazo {
  motivo: "desaparecio" | "borrado_aqui" | "fallo";
  causa: unknown;
}

export type Resultado<R> = { rechazo: null; respuesta: R } | { rechazo: Rechazo };

/**
 * Lo último que confirmó el servidor. Descarta las respuestas viejas y, cuando la API rechaza un
 * cambio, deja la pantalla al día. Todo cambio pasa por `cambiar` o por `borrar`, que no lanzan.
 */
export function useConfirmado<T>({ ruta, sin }: OpcionesConfirmado<T>) {
  const [confirmado, setConfirmado] = useState<T | null>(null);
  // Lo mismo, para leerlo tras una espera: `confirmado` sería lo de antes de esperar.
  const ultimo = useRef<T | null>(null);
  // Sube con cada consulta o cambio, para descartar respuestas que ya quedaron viejas.
  const version = useRef(0);
  // Lo que el dueño borró desde aquí, o está borrando.
  const borradosAqui = useRef(new Set<string>());

  const mostrar = useCallback((nuevo: T | null) => {
    ultimo.current = nuevo;
    setConfirmado(nuevo);
  }, []);

  /** Devuelve lo que respondió el servidor, aunque ya no se muestre. Lanza si no se pudo consultar. */
  const cargar = useCallback(async () => {
    const versionPedida = ++version.current;
    const respuesta = await pedirApi<T>(ruta, { cache: "no-store" });
    if (versionPedida === version.current) mostrar(respuesta);
    return respuesta;
  }, [mostrar, ruta]);

  /** Vuelve a consultar. Si no se puede, se queda lo que había. */
  const ponerAlDia = () => cargar().catch(() => {});

  function actualizar(aplicar: (actual: T) => T) {
    version.current++;
    mostrar(ultimo.current && aplicar(ultimo.current));
  }

  /**
   * Hace la petición y aplica su respuesta a lo que haya en ese momento, que pudo cambiar mientras
   * llegaba. `id` es lo que se cambia, o null si aún no existe o son varias.
   */
  async function cambiar<R>(
    id: string | null,
    pedir: () => Promise<R>,
    aplicar: (actual: T, respuesta: R) => T,
  ): Promise<Resultado<R>> {
    let respuesta: R;
    try {
      respuesta = await pedir();
    } catch (causa) {
      return { rechazo: { causa, motivo: await atenderRechazo(id, causa) } };
    }
    // Sin nada que mostrar todavía, el cambio solo no basta: faltaría todo lo demás.
    if (ultimo.current === null) await ponerAlDia();
    else actualizar((actual) => aplicar(actual, respuesta));
    return { rechazo: null, respuesta };
  }

  async function atenderRechazo(id: string | null, causa: unknown): Promise<Rechazo["motivo"]> {
    const estado = estadoDe(causa);
    // Sin conexión no hay nada nuevo que mostrar.
    if (estado === null) return "fallo";
    if (id === null || estado !== 404) {
      await ponerAlDia();
      return "fallo";
    }
    // De quitarla se encarga `borrar`, que aún puede fallar.
    if (borradosAqui.current.has(id)) return "borrado_aqui";
    actualizar((actual) => sin(actual, id));
    await ponerAlDia();
    // Aunque una consulta ya lo hubiera quitado: el dueño no sabe que su cambio se perdió.
    return "desaparecio";
  }

  /** Lo borra y lo quita de la pantalla. Si ya no existía, también se da por borrado. */
  async function borrar(id: string, pedir: () => Promise<unknown>): Promise<Resultado<null>> {
    borradosAqui.current.add(id);
    let yaNoExistia = false;
    try {
      await pedir();
    } catch (causa) {
      if (estadoDe(causa) !== 404) {
        borradosAqui.current.delete(id);
        return { rechazo: { causa, motivo: await atenderRechazo(null, causa) } };
      }
      yaNoExistia = true;
    }
    actualizar((actual) => sin(actual, id));
    // Cambió algo en otro dispositivo. Quien borra no tiene que esperar a saberlo.
    if (yaNoExistia) void ponerAlDia();
    return { rechazo: null, respuesta: null };
  }

  return {
    confirmado,
    /** Lo último confirmado, para leerlo tras una espera. */
    ultimo: () => ultimo.current,
    cargar, ponerAlDia, actualizar, cambiar, borrar,
  };
}
