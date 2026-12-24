import type { DatabaseSync } from "node:sqlite";
import {
  admiteVarios, aEtiqueta, CAMPOS, VALORES,
  type Campo, type CambiosDeEtiquetas, type Etiquetas, type Origen,
} from "./etiquetas";

/** Ocupa el lugar del valor cuando el dueño deja un campo vacío, para que la IA no lo llene. */
const VACIADA = "";

interface FilaDeEtiqueta {
  campo: Campo;
  valor: string;
  origen: Origen;
}

/** Para un SELECT sobre `prendas`: sus etiquetas en JSON, como las espera `leerEtiquetas`. */
export const COLUMNA_ETIQUETAS = `(
    SELECT json_group_array(json_object('campo', campo, 'valor', valor, 'origen', origen))
    FROM etiquetas WHERE prenda_id = prendas.id
  ) AS etiquetas`;

export function leerEtiquetas(json: string): Etiquetas {
  const filas = JSON.parse(json) as FilaDeEtiqueta[];
  const etiquetas = CAMPOS.map((campo) => {
    const propias = filas.filter((fila) => fila.campo === campo);
    const valores = VALORES[campo].filter((valor) => propias.some((f) => f.valor === valor));
    if (valores.length === 0) return [campo, null];
    return [campo, aEtiqueta(admiteVarios(campo) ? valores : valores[0]!, propias[0]!.origen)];
  });
  return Object.fromEntries(etiquetas) as Etiquetas;
}

/** La tabla `prendas` ya debe existir. */
export function crearTablaDeEtiquetas(db: DatabaseSync): void {
  db.exec(`
    -- Una fila por valor: una prenda con dos temporadas tiene dos filas del mismo campo.
    CREATE TABLE IF NOT EXISTS etiquetas (
      prenda_id TEXT NOT NULL REFERENCES prendas (id) ON DELETE CASCADE,
      campo TEXT NOT NULL,
      valor TEXT NOT NULL,
      origen TEXT NOT NULL CHECK (origen IN ('dueno', 'ia')),
      PRIMARY KEY (prenda_id, campo, valor)
    ) STRICT;
  `);
}

/**
 * Quien llama comprueba que la prenda sea del dueño. Él cambia solo los campos presentes.
 * La IA sustituye todas sus sugerencias, y lo que el dueño ya fijó no lo toca.
 */
export function fijarEtiquetas(
  db: DatabaseSync,
  prendaId: string,
  cambios: CambiosDeEtiquetas,
  origen: Origen,
): void {
  const quitar = db.prepare("DELETE FROM etiquetas WHERE prenda_id = ? AND campo = ?");
  const fijadaPorElDueno = db.prepare(
    "SELECT 1 FROM etiquetas WHERE prenda_id = ? AND campo = ? AND origen = 'dueno'",
  );
  const poner = db.prepare(
    "INSERT INTO etiquetas (prenda_id, campo, valor, origen) VALUES (?, ?, ?, ?)",
  );
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const campo of CAMPOS) {
      const valor = cambios[campo];
      if (valor === undefined && origen === "dueno") continue;
      if (origen === "ia" && fijadaPorElDueno.get(prendaId, campo)) continue;
      quitar.run(prendaId, campo);
      const valores = new Set<string>([valor ?? []].flat());
      if (valores.size === 0 && origen === "dueno") valores.add(VACIADA);
      for (const uno of valores) poner.run(prendaId, campo, uno, origen);
    }
    db.exec("COMMIT");
  } catch (causa) {
    db.exec("ROLLBACK");
    throw causa;
  }
}
