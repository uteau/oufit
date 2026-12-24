import { join } from "node:path";
import { crearApi, type Api } from "@/api/api";
import { abrirCloset } from "@/closet/closet";
import { FalloDelEstilista, type Estilista } from "@/closet/estilista";
import { crearEstilistaDeGemini } from "@/closet/estilista-gemini";
import type { Etiquetador } from "@/closet/etiquetador";
import { crearEtiquetadorDeGemini } from "@/closet/etiquetador-gemini";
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

function elegirEtiquetador(): Etiquetador {
  // Para las pruebas de navegador: no llaman a Google. El lento deja ver la espera.
  const simulado = process.env.OUFIT_ETIQUETADOR;
  if (simulado === "simulado" || simulado === "simulado-lento")
    return {
      async sugerir() {
        if (simulado === "simulado-lento") await new Promise((r) => setTimeout(r, 4000));
        return {
          tipo: "abrigo", clase: "chaqueta", color: "negro", estampado: "liso",
          estilo: "formal", temporadas: ["otoño", "invierno"],
        };
      },
    };
  return crearEtiquetadorDeGemini({
    key: process.env.LLM_API_KEY,
    modelo: process.env.LLM_MODELO,
  });
}

function elegirEstilista(): Estilista {
  // Para las pruebas de navegador: no llama a Google, y tarda para que se vea la espera. El
  // inestable falla la primera vez que hace cada cosa.
  const simulado = process.env.OUFIT_ESTILISTA;
  if (simulado === "simulado" || simulado === "simulado-inestable") {
    const hechas = new Set<string>();
    const fallarUnaVez = (cual: string, mensaje: string) => {
      if (simulado !== "simulado-inestable" || hechas.has(cual)) return;
      hechas.add(cual);
      throw new FalloDelEstilista(mensaje);
    };
    return {
      impedimento: null,
      async describir() {
        await new Promise((r) => setTimeout(r, 1500));
        fallarUnaVez("describir", "Se alcanzó el límite de uso de Gemini (429).");
        return [
          { tipo: "accesorio", clase: "jockey", color: "negro", estampado: "liso" },
          { tipo: "abrigo", clase: "blazer", color: "negro", estampado: "liso" },
        ];
      },
      async comparar({ piezas }) {
        fallarUnaVez("comparar", "Gemini no está disponible en este momento (503). Prueba más tarde.");
        return piezas.map(({ candidatas }, pieza) => ({ pieza, prenda: candidatas[0]! }));
      },
    };
  }
  return crearEstilistaDeGemini({
    key: process.env.LLM_API_KEY,
    modelo: process.env.LLM_MODELO,
  });
}

function abrir(): Api {
  const carpeta = process.env.OUFIT_DATOS || join(process.cwd(), "datos");
  return crearApi(
    abrirCloset({
      carpeta,
      duenoId: DUENO_UNICO,
      fotografo: elegirFotografo(carpeta),
      etiquetador: elegirEtiquetador(),
      estilista: elegirEstilista(),
    }),
  );
}

/** La API de la app, con las piezas reales. Se abre con la primera petición. */
export function apiDeOufit(): Api {
  return (compartido.apiDeOufit ??= abrir());
}
