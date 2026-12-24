import { join } from "node:path";
import { crearApi, type Api } from "@/api/api";
import { abrirCloset } from "@/closet/closet";
import { etiquetadorVacio } from "@/closet/etiquetador";
import { crearBirefnet } from "@/closet/birefnet";
import type { Fotografo } from "@/closet/fotografo";
import { fotografoDePago } from "@/closet/fotografo-de-pago";
import { crearFotografoLocal } from "@/closet/fotografo-local";

/** v1 no tiene login: todas las prendas son de este dueño. */
const DUENO_UNICO = "dueno";

// En desarrollo Next.js recarga los módulos; guardarla en globalThis evita abrir el clóset dos veces.
const compartido = globalThis as typeof globalThis & { apiDeOufit?: Api };

function elegirFotografo(carpeta: string): Fotografo {
  switch (process.env.OUFIT_FOTOGRAFO) {
    case "pago":
      return fotografoDePago;
    // Para las pruebas de navegador: no descarga ni ejecuta el modelo.
    case "simulado":
      return { fotografiar: async (original) => original };
    default:
      return crearFotografoLocal(crearBirefnet(join(carpeta, "modelos")));
  }
}

function abrir(): Api {
  const carpeta = process.env.OUFIT_DATOS || join(process.cwd(), "datos");
  return crearApi(
    abrirCloset({
      carpeta,
      duenoId: DUENO_UNICO,
      fotografo: elegirFotografo(carpeta),
      etiquetador: etiquetadorVacio,
    }),
  );
}

/** La API de la app, con las piezas reales. Se abre con la primera petición. */
export function apiDeOufit(): Api {
  return (compartido.apiDeOufit ??= abrir());
}
