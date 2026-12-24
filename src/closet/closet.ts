import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Etiquetador } from "./etiquetador";
import {
  CAMPOS, VALORES, type Campo, type CambiosDeEtiquetas, type Etiquetas, type Origen,
} from "./etiquetas";
import { reconocerFoto, type Foto, type FormatoDeFoto } from "./foto";
import { FalloDelFotografo, type Fotografo } from "./fotografo";

export type Estado = "procesando" | "lista" | "error";
export type CualFoto = "original" | "catalogo";

export interface Prenda {
  id: string;
  creadaEn: string;
  estado: Estado;
  tieneCatalogo: boolean;
  /** Qué falló, en español. Solo existe en el estado `error`. */
  error: string | null;
  etiquetas: Etiquetas;
}

export interface OpcionesCloset {
  /** Carpeta donde viven la base de datos y las fotos. */
  carpeta: string;
  duenoId: string;
  fotografo: Fotografo;
  etiquetador: Etiquetador;
}

/** Única vía de acceso a las prendas de un dueño y a sus fotos. */
export interface Closet {
  /**
   * Guarda la prenda y vuelve enseguida; el procesamiento sigue en segundo plano.
   * Lanza `FotoNoAdmitida` si los bytes no son una foto admitida.
   */
  agregar(bytes: Uint8Array<ArrayBuffer>): Promise<Prenda>;
  /** De la más reciente a la más antigua. */
  listar(): Prenda[];
  consultar(id: string): Prenda | null;
  foto(id: string, cual: CualFoto): Promise<Foto | null>;
  /** Fija etiquetas en nombre del dueño. Devuelve null si la prenda no existe. */
  corregir(id: string, cambios: CambiosDeEtiquetas): Prenda | null;
  /** Elimina la prenda y todas sus fotos, aunque se esté procesando. Dice si existía. */
  borrar(id: string): Promise<boolean>;
  /** No espera al procesamiento en curso: se retoma en la próxima apertura. */
  cerrar(): void;
}

interface Fila {
  id: string;
  creada_en: string;
  estado: Estado;
  foto_original: string;
  foto_catalogo: string | null;
  error: string | null;
  /** Cuántas veces se empezó a procesar. */
  intentos: number;
  /** Lista JSON de `FilaDeEtiqueta`. */
  etiquetas: string;
}

interface FilaDeEtiqueta {
  campo: Campo;
  valor: string;
  origen: Origen;
}

const PRENDAS = `
  SELECT prendas.*, (
    SELECT json_group_array(json_object('campo', campo, 'valor', valor, 'origen', origen))
    FROM etiquetas WHERE prenda_id = prendas.id
  ) AS etiquetas
  FROM prendas`;

const FALLO_SIN_EXPLICAR =
  "No pudimos preparar la foto de catálogo. Tu foto original está guardada.";
/** Si la app se cierra tantas veces con la misma foto a medias, esa foto es la causa probable. */
const INTENTOS_MAXIMOS = 3;
const DEMASIADOS_INTENTOS =
  "oufit se cerró varias veces mientras preparaba esta foto. Puede que a la computadora le falte memoria. Tu foto original está guardada.";

function aEtiquetas(json: string): Etiquetas {
  const filas = JSON.parse(json) as FilaDeEtiqueta[];
  const etiquetas = CAMPOS.map((campo) => {
    const propias = filas.filter((fila) => fila.campo === campo);
    if (propias.length === 0) return [campo, null];
    const valores = VALORES[campo].filter((valor) => propias.some((f) => f.valor === valor));
    const valor = campo === "temporadas" ? valores : valores[0];
    return [campo, { valor, origen: propias[0]!.origen }];
  });
  return Object.fromEntries(etiquetas) as Etiquetas;
}

const aPrenda = (fila: Fila): Prenda => ({
  id: fila.id,
  creadaEn: fila.creada_en,
  estado: fila.estado,
  tieneCatalogo: fila.foto_catalogo !== null,
  error: fila.estado === "error" ? (fila.error ?? FALLO_SIN_EXPLICAR) : null,
  etiquetas: aEtiquetas(fila.etiquetas),
});

export function abrirCloset({ carpeta, duenoId, fotografo, etiquetador }: OpcionesCloset): Closet {
  const carpetaFotos = join(carpeta, "fotos");
  mkdirSync(carpetaFotos, { recursive: true });
  const db = new DatabaseSync(join(carpeta, "oufit.db"), { timeout: 5000 });
  db.exec(`
    CREATE TABLE IF NOT EXISTS prendas (
      id TEXT PRIMARY KEY,
      dueno_id TEXT NOT NULL,
      creada_en TEXT NOT NULL,
      estado TEXT NOT NULL CHECK (estado IN ('procesando', 'lista', 'error')),
      foto_original TEXT NOT NULL,
      foto_catalogo TEXT,
      error TEXT,
      intentos INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE INDEX IF NOT EXISTS prendas_por_dueno ON prendas (dueno_id, creada_en);
    -- Una fila por valor: una prenda con dos temporadas tiene dos filas del mismo campo.
    CREATE TABLE IF NOT EXISTS etiquetas (
      prenda_id TEXT NOT NULL REFERENCES prendas (id) ON DELETE CASCADE,
      campo TEXT NOT NULL,
      valor TEXT NOT NULL,
      origen TEXT NOT NULL CHECK (origen IN ('dueno', 'ia')),
      PRIMARY KEY (prenda_id, campo, valor)
    ) STRICT;
  `);
  // Los clósets del ticket 01 se crearon sin estas columnas.
  const columnas = db.prepare("PRAGMA table_info(prendas)").all();
  for (const [nombre, tipo] of [["error", "TEXT"], ["intentos", "INTEGER NOT NULL DEFAULT 0"]])
    if (!columnas.some(({ name }) => name === nombre))
      db.exec(`ALTER TABLE prendas ADD COLUMN ${nombre} ${tipo}`);
  let cerrado = false;

  const buscar = (id: string) =>
    db.prepare(`${PRENDAS} WHERE id = ? AND dueno_id = ?`).get(id, duenoId) as
      | Fila
      | undefined;

  /** La prenda debe ser de este dueño. Lo que él ya fijó, la IA no lo cambia. */
  function fijar(id: string, cambios: CambiosDeEtiquetas, origen: Origen): void {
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
        if (valor === undefined) continue;
        if (origen === "ia" && fijadaPorElDueno.get(id, campo)) continue;
        quitar.run(id, campo);
        for (const uno of new Set([valor].flat())) poner.run(id, campo, uno, origen);
      }
      db.exec("COMMIT");
    } catch (causa) {
      db.exec("ROLLBACK");
      throw causa;
    }
  }

  async function guardarFoto(id: string, cual: CualFoto, foto: Foto): Promise<string> {
    const archivo = join(id, `${cual}.${foto.formato}`);
    await mkdir(join(carpetaFotos, id), { recursive: true });
    await writeFile(join(carpetaFotos, archivo), foto.bytes);
    return archivo;
  }

  async function leerFoto(archivo: string): Promise<Foto> {
    return {
      bytes: new Uint8Array(await readFile(join(carpetaFotos, archivo))),
      formato: extname(archivo).slice(1) as FormatoDeFoto,
    };
  }

  // Borrar puede coincidir con el procesamiento, que escribe en la misma carpeta.
  const borrando = new Set<string>();
  let escritura: Promise<unknown> = Promise.resolve();
  /** Si ya no tiene sentido seguir procesando la prenda. */
  const abandonada = (id: string) => cerrado || borrando.has(id) || !buscar(id);

  async function procesar(id: string, archivoOriginal: string): Promise<void> {
    if (abandonada(id)) return;
    // Se anota antes de empezar: si falta memoria, el sistema cierra la app sin avisar.
    db.prepare("UPDATE prendas SET intentos = intentos + 1 WHERE id = ? AND dueno_id = ?").run(
      id,
      duenoId,
    );
    let estado: Estado = "lista";
    let catalogo: string | null = null;
    let error: string | null = null;
    try {
      const original = await leerFoto(archivoOriginal);
      const foto = await fotografo.fotografiar(original);
      // Entre esta comprobación y el inicio de la escritura no debe haber ninguna espera:
      // así `borrar` siempre ve la escritura en curso, o esta ya no empieza.
      if (abandonada(id)) return;
      const guardado = guardarFoto(id, "catalogo", foto);
      escritura = guardado.catch(() => {});
      catalogo = await guardado;
      if (abandonada(id)) return;
      // Las etiquetas son opcionales: si el Etiquetador falla, la prenda termina igual.
      try {
        const sugerencias = await etiquetador.sugerir(original);
        if (!abandonada(id)) fijar(id, sugerencias, "ia");
      } catch (causa) {
        console.error(`No se pudo etiquetar la prenda ${id}`, causa);
      }
    } catch (causa) {
      if (abandonada(id)) return;
      console.error(`No se pudo procesar la prenda ${id}`, causa);
      estado = "error";
      if (causa instanceof FalloDelFotografo) error = causa.message;
    }
    if (cerrado) return;
    db.prepare(
      "UPDATE prendas SET estado = ?, foto_catalogo = ?, error = ? WHERE id = ? AND dueno_id = ?",
    ).run(estado, catalogo, error, id, duenoId);
  }

  // Las fotos se procesan de una en una. Lo que quede a medias al cerrar se retoma al abrir.
  let cola = Promise.resolve();
  function encolar(id: string, archivoOriginal: string): void {
    cola = cola
      .then(() => (cerrado ? undefined : procesar(id, archivoOriginal)))
      .catch((causa) => console.error(`No se pudo guardar el estado de la prenda ${id}`, causa));
  }

  db.prepare(
    "UPDATE prendas SET estado = 'error', error = ? WHERE dueno_id = ? AND estado = 'procesando' AND intentos >= ?",
  ).run(DEMASIADOS_INTENTOS, duenoId, INTENTOS_MAXIMOS);
  const pendientes = db
    .prepare("SELECT id, foto_original FROM prendas WHERE dueno_id = ? AND estado = 'procesando' ORDER BY creada_en")
    .all(duenoId) as unknown as Pick<Fila, "id" | "foto_original">[];
  for (const { id, foto_original } of pendientes) encolar(id, foto_original);

  return {
    async agregar(bytes) {
      const original = await reconocerFoto(bytes);
      const id = randomUUID();
      const archivo = await guardarFoto(id, "original", original);
      try {
        db.prepare(
          "INSERT INTO prendas (id, dueno_id, creada_en, estado, foto_original) VALUES (?, ?, ?, 'procesando', ?)",
        ).run(id, duenoId, new Date().toISOString(), archivo);
      } catch (causa) {
        await rm(join(carpetaFotos, id), { recursive: true, force: true });
        throw causa;
      }
      const creada = aPrenda(buscar(id)!);
      encolar(id, archivo);
      return creada;
    },

    listar() {
      const filas = db
        .prepare(`${PRENDAS} WHERE dueno_id = ? ORDER BY creada_en DESC, rowid DESC`)
        .all(duenoId) as unknown as Fila[];
      return filas.map(aPrenda);
    },

    consultar(id) {
      const fila = buscar(id);
      return fila ? aPrenda(fila) : null;
    },

    async foto(id, cual) {
      const fila = buscar(id);
      const archivo = cual === "original" ? fila?.foto_original : fila?.foto_catalogo;
      return archivo ? leerFoto(archivo) : null;
    },

    corregir(id, cambios) {
      if (!buscar(id)) return null;
      fijar(id, cambios, "dueno");
      return aPrenda(buscar(id)!);
    },

    async borrar(id) {
      if (!buscar(id)) return false;
      borrando.add(id);
      try {
        await escritura;
        // Primero los archivos: si algo falla, la prenda sigue ahí y se puede volver a borrar.
        await rm(join(carpetaFotos, id), { recursive: true, force: true });
        db.prepare("DELETE FROM prendas WHERE id = ? AND dueno_id = ?").run(id, duenoId);
      } finally {
        borrando.delete(id);
      }
      return true;
    },

    cerrar() {
      cerrado = true;
      db.close();
    },
  };
}
