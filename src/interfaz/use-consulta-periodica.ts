import { useEffect } from "react";

const CADA_CUANTO_CONSULTAR = 1000;

/** Repite `cargar` mientras `activa`. Cada consulta espera a la anterior, por si la red va lenta. */
export function useConsultaPeriodica(activa: boolean, cargar: () => Promise<unknown>) {
  useEffect(() => {
    if (!activa) return;
    let reloj: ReturnType<typeof setTimeout>;
    let sigue = true;
    const programar = () => {
      reloj = setTimeout(async () => {
        // Un corte breve del wifi no merece un aviso: se vuelve a consultar enseguida.
        await cargar().catch(() => {});
        if (sigue) programar();
      }, CADA_CUANTO_CONSULTAR);
    };
    programar();
    return () => {
      sigue = false;
      clearTimeout(reloj);
    };
  }, [activa, cargar]);
}
