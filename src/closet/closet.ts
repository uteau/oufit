import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Etiquetador } from "./etiquetador";
import { reconocerFoto, type Foto, type FormatoDeFoto } from "./foto";
import type { Fotografo } from "./fotografo";

export type Estado = "procesando" | "lista" | "error";
export type CualFoto = "original" | "catalogo";

export interface Prenda {
  id: string;
  creadaEn: string;
  estado: Estado;
  tieneCatalogo: boolean;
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
  /** No espera al procesamiento en curso: se retoma en la próxima apertura. */
  cerrar(): void;
}

interface Fila {
  id: string;
  creada_en: string;
  estado: Estado;
  foto_original: string;
  foto_catalogo: string | null;
}

const aPrenda = (fila: Fila): Prenda => ({
  id: fila.id,
  creadaEn: fila.creada_en,
  estado: fila.estado,
  tieneCatalogo: fila.foto_catalogo !== null,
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
      foto_catalogo TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS prendas_por_dueno ON prendas (dueno_id, creada_en);
  `);
  let cerrado = false;

  const buscar = (id: string) =>
    db.prepare("SELECT * FROM prendas WHERE id = ? AND dueno_id = ?").get(id, duenoId) as
      | Fila
      | undefined;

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

  async function procesar(id: string, archivoOriginal: string): Promise<void> {
    let estado: Estado = "lista";
    let catalogo: string | null = null;
    try {
      const original = await leerFoto(archivoOriginal);
      catalogo = await guardarFoto(id, "catalogo", await fotografo.fotografiar(original));
      // Las etiquetas son opcionales: si el Etiquetador falla, la prenda termina igual.
      // Las sugerencias todavía no se guardan; eso llega con los tickets 03 y 05.
      await etiquetador
        .sugerir(original)
        .catch((causa) => console.error(`No se pudo etiquetar la prenda ${id}`, causa));
    } catch (causa) {
      console.error(`No se pudo procesar la prenda ${id}`, causa);
      estado = "error";
    }
    if (cerrado) return;
    db.prepare(
      "UPDATE prendas SET estado = ?, foto_catalogo = ? WHERE id = ? AND dueno_id = ?",
    ).run(estado, catalogo, id, duenoId);
  }

  // Las fotos se procesan de una en una. Lo que quede a medias al cerrar se retoma al abrir.
  let cola = Promise.resolve();
  function encolar(id: string, archivoOriginal: string): void {
    cola = cola
      .then(() => (cerrado ? undefined : procesar(id, archivoOriginal)))
      .catch((causa) => console.error(`No se pudo guardar el estado de la prenda ${id}`, causa));
  }

  const pendientes = db
    .prepare("SELECT * FROM prendas WHERE dueno_id = ? AND estado = 'procesando' ORDER BY creada_en")
    .all(duenoId) as unknown as Fila[];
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
        .prepare("SELECT * FROM prendas WHERE dueno_id = ? ORDER BY creada_en DESC, rowid DESC")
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

    cerrar() {
      cerrado = true;
      db.close();
    },
  };
}
