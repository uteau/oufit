import type { DatabaseSync } from "node:sqlite";
import {
  admiteVarios, aEtiqueta, CAMPOS, conSuTipo, sobraLaClase, VALORES,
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

/** Los campos que la IA puede llenar: sin valor, y que el dueño no vació a propósito. */
export function camposPorLlenar(json: string): Campo[] {
  const filas = JSON.parse(json) as FilaDeEtiqueta[];
  return CAMPOS.filter((campo) => !filas.some((fila) => fila.campo === campo));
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
 * Quien llama comprueba que la prenda sea del dueño. Él cambia solo los campos presentes,
 * y al fijar una clase fija también su tipo.
 * La IA sustituye todas sus sugerencias, y lo que el dueño ya fijó no lo toca. Con `soloLoVacio`,
 * tampoco toca sus sugerencias anteriores.
 * Una clase que no sea del tipo con que queda la prenda se quita, la haya puesto quien la haya puesto.
 */
export function fijarEtiquetas(
  db: DatabaseSync,
  prendaId: string,
  cambios: CambiosDeEtiquetas,
  origen: Origen,
  { soloLoVacio = false } = {},
): void {
  const quitar = db.prepare("DELETE FROM etiquetas WHERE prenda_id = ? AND campo = ?");
  const fijadaPorElDueno = db.prepare(
    "SELECT 1 FROM etiquetas WHERE prenda_id = ? AND campo = ? AND origen = 'dueno'",
  );
  const conValor = db.prepare("SELECT 1 FROM etiquetas WHERE prenda_id = ? AND campo = ?");
  const poner = db.prepare(
    "INSERT INTO etiquetas (prenda_id, campo, valor, origen) VALUES (?, ?, ?, ?)",
  );
  const leer = db.prepare(`SELECT ${COLUMNA_ETIQUETAS} FROM prendas WHERE id = ?`);
  const porFijar = origen === "dueno" ? conSuTipo(cambios) : cambios;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const campo of CAMPOS) {
      const valor = porFijar[campo];
      if (valor === undefined && origen === "dueno") continue;
      if (origen === "ia" && fijadaPorElDueno.get(prendaId, campo)) continue;
      if (soloLoVacio && conValor.get(prendaId, campo)) continue;
      quitar.run(prendaId, campo);
      const valores = new Set<string>([valor ?? []].flat());
      if (valores.size === 0 && origen === "dueno") valores.add(VACIADA);
      for (const uno of valores) poner.run(prendaId, campo, uno, origen);
    }
    const { etiquetas } = leer.get(prendaId) as { etiquetas: string };
    // Sin dejar constancia de que se vació: la IA puede volver a sugerirla.
    if (sobraLaClase(leerEtiquetas(etiquetas))) quitar.run(prendaId, "clase");
    db.exec("COMMIT");
  } catch (causa) {
    db.exec("ROLLBACK");
    throw causa;
  }
}
