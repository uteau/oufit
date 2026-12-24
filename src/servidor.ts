import { join } from "node:path";
import { crearApi, type Api } from "@/api/api";
import { abrirCloset } from "@/closet/closet";
import { etiquetadorVacio } from "@/closet/etiquetador";
import { crearBirefnet } from "@/closet/birefnet";
import { fotografoDePago } from "@/closet/fotografo-de-pago";
import { crearFotografoLocal } from "@/closet/fotografo-local";

/** v1 no tiene login: todas las prendas son de este dueño. */
const DUENO_UNICO = "dueno";

// En desarrollo Next.js recarga los módulos; guardarla en globalThis evita abrir el clóset dos veces.
const compartido = globalThis as typeof globalThis & { apiDeOufit?: Api };

function abrir(): Api {
  const carpeta = process.env.OUFIT_DATOS || join(process.cwd(), "datos");
  const fotografo =
    process.env.OUFIT_FOTOGRAFO === "pago"
      ? fotografoDePago
      : crearFotografoLocal(crearBirefnet(join(carpeta, "modelos")));
  return crearApi(
    abrirCloset({ carpeta, duenoId: DUENO_UNICO, fotografo, etiquetador: etiquetadorVacio }),
  );
}

/** La API de la app, con las piezas reales. Se abre con la primera petición. */
export function apiDeOufit(): Api {
  return (compartido.apiDeOufit ??= abrir());
}
