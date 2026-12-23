import { join } from "node:path";
import { crearApi, type Api } from "@/api/api";
import { abrirCloset } from "@/closet/closet";
import { etiquetadorVacio } from "@/closet/etiquetador";
import { fotografoSinCambios } from "@/closet/fotografo";

/** v1 no tiene login: todas las prendas son de este dueño. */
const DUENO_UNICO = "dueno";

// En desarrollo Next.js recarga los módulos; guardarla en globalThis evita abrir el clóset dos veces.
const compartido = globalThis as typeof globalThis & { apiDeOufit?: Api };

/** La API de la app, con las piezas reales. Se abre con la primera petición. */
export function apiDeOufit(): Api {
  return (compartido.apiDeOufit ??= crearApi(
    abrirCloset({
      carpeta: process.env.OUFIT_DATOS || join(process.cwd(), "datos"),
      duenoId: DUENO_UNICO,
      fotografo: fotografoSinCambios,
      etiquetador: etiquetadorVacio,
    }),
  ));
}
