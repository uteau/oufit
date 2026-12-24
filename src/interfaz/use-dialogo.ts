import { useLayoutEffect, useRef, type SyntheticEvent } from "react";

/** Para comprobarlo al terminar una espera, cuando el dueño ya pudo abrir algo. */
export const hayDialogoAbierto = () => document.querySelector("dialog[open]") !== null;

/** Un diálogo que está abierto mientras exista. `cerrar` cambia la dirección, y eso lo quita. */
export function useDialogo(cerrar: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const abierto = ref.current!;
    abierto.showModal();
    // Cerrarlo antes de quitarlo devuelve el foco a donde estaba.
    return () => abierto.close();
  }, []);

  return {
    ref,
    // Escape o el gesto "atrás": se va cuando cambia la dirección, no antes.
    // Si se ocultara ya, un toque inmediato lo dejaría abierto pero invisible.
    onCancel(evento: SyntheticEvent) {
      evento.preventDefault();
      cerrar();
    },
    // Algunos navegadores lo cierran sin dejar cancelar.
    onClose() {
      if (ref.current && !ref.current.open) cerrar();
    },
  };
}
