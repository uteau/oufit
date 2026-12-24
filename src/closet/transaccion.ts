import type { DatabaseSync } from "node:sqlite";

/** Hace todos los cambios o, si algo falla, ninguno. */
export function enTransaccion(db: DatabaseSync, cambiar: () => void): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    cambiar();
    db.exec("COMMIT");
  } catch (causa) {
    db.exec("ROLLBACK");
    throw causa;
  }
}
