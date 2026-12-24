import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, extname, join, parse } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Estilista } from "./estilista";
import { EtiquetadorAgotado, type Etiquetador } from "./etiquetador";
import { comprobarClase, soloAdmitidas, type CambiosDeEtiquetas, type Etiquetas } from "./etiquetas";
import {
  camposPorLlenar, COLUMNA_ETIQUETAS, crearTablaDeEtiquetas, fijarEtiquetas, leerEtiquetas,
} from "./etiquetas-guardadas";
import { coincide, type Filtros } from "./filtros";
import { reconocerFoto, type Foto, type FormatoDeFoto } from "./foto";
import { FalloDelFotografo, type Fotografo } from "./fotografo";
import { COLUMNA_OUFITS, crearOufits, type Oufits } from "./oufits";

export type Estado = "procesando" | "lista" | "error";
export type CualFoto = "original" | "catalogo";

export interface Prenda {
  id: string;
  creadaEn: string;
  estado: Estado;
  /** Cambian cuando cambia la foto. La de catálogo es null si aún no existe. */
  versiones: { original: string; catalogo: string | null };
  /** Qué falló, en español. Solo existe en el estado `error`. */
  error: string | null;
  /** Si faltan las sugerencias del Etiquetador. Se piden cuando la prenda ya está `lista`. */
  etiquetando: boolean;
  etiquetas: Etiquetas;
  /** En cuántos oufits guardados está. */
  oufits: number;
}

/** La prenda ya se está procesando: hay que esperar a que termine para cambiar sus fotos. */
export class PrendaOcupada extends Error {}

export interface OpcionesCloset {
  /** Carpeta donde viven la base de datos y las fotos. */
  carpeta: string;
  duenoId: string;
  fotografo: Fotografo;
  etiquetador: Etiquetador;
  estilista: Estilista;
}

/** Única vía de acceso a las prendas y los oufits de un dueño, y a sus fotos. */
export interface Closet {
  /**
   * Guarda la prenda y vuelve enseguida; el procesamiento sigue en segundo plano.
   * Lanza `FotoNoAdmitida` si los bytes no son una foto admitida.
   */
  agregar(bytes: Uint8Array<ArrayBuffer>): Promise<Prenda>;
  /** De la más reciente a la más antigua. Sin filtros, todas. */
  listar(filtros?: Filtros): Prenda[];
  consultar(id: string): Prenda | null;
  foto(id: string, cual: CualFoto): Promise<Foto | null>;
  /**
   * Fija etiquetas en nombre del dueño. Devuelve null si la prenda no existe.
   * Lanza `EtiquetaNoAdmitida` si la clase no es del tipo de la prenda.
   */
  corregir(id: string, cambios: CambiosDeEtiquetas): Prenda | null;
  /**
   * Repite la foto de catálogo a partir de la original; la anterior se ve hasta que haya otra.
   * Devuelve null si la prenda no existe. Lanza `PrendaOcupada` si ya se está procesando.
   */
  reprocesar(id: string): Prenda | null;
  /**
   * Cambia la foto original y rehace la de catálogo. Las fotos anteriores se borran.
   * Falla como `reprocesar`, y lanza `FotoNoAdmitida` como `agregar`.
   */
  reemplazarFoto(id: string, bytes: Uint8Array<ArrayBuffer>): Promise<Prenda | null>;
  /** Las prendas con campos vacíos que la IA puede llenar. Ninguna si no hay IA. */
  porCompletar(): string[];
  /**
   * Pide a la IA, en segundo plano, solo los campos vacíos de esas prendas.
   * Devuelve las que quedaron pedidas: omite las que ya no se pueden completar.
   */
  completar(ids: string[]): string[];
  /** Elimina la prenda y todas sus fotos, aunque se esté procesando. Dice si existía. */
  borrar(id: string): Promise<boolean>;
  /** No espera al procesamiento en curso: se retoma en la próxima apertura. */
  cerrar(): void;
  oufits: Oufits;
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
  /** Si falta preguntarle al Etiquetador por la foto de catálogo actual, y para qué. */
  por_etiquetar: 0 | typeof SUSTITUIR | typeof COMPLETAR;
  /** JSON de `COLUMNA_ETIQUETAS`. */
  etiquetas: string;
  oufits: number;
}

/** Lo que se hace con la respuesta del Etiquetador: cambiar las sugerencias o llenar lo vacío. */
const SUSTITUIR = 1;
const COMPLETAR = 2;

const PRENDAS = `SELECT prendas.*, ${COLUMNA_ETIQUETAS}, ${COLUMNA_OUFITS} FROM prendas`;

const VOLVER_A_PROCESAR =
  "UPDATE prendas SET estado = 'procesando', error = NULL, intentos = 0, por_etiquetar = 0";

const FALLO_SIN_EXPLICAR =
  "No pudimos preparar la foto de catálogo. Tu foto original está guardada.";
/** Si la app se cierra tantas veces con la misma foto a medias, esa foto es la causa probable. */
const INTENTOS_MAXIMOS = 3;
const DEMASIADOS_INTENTOS =
  "oufit se cerró varias veces mientras preparaba esta foto. Puede que a la computadora le falte memoria. Tu foto original está guardada.";

/** Cada foto se guarda con un nombre nuevo. Las prendas antiguas usan el nombre sin versión. */
const versionDe = (archivo: string) => parse(archivo).name.split("-")[1] ?? "";

const aPrenda = (fila: Fila): Prenda => ({
  id: fila.id,
  creadaEn: fila.creada_en,
  estado: fila.estado,
  versiones: {
    original: versionDe(fila.foto_original),
    catalogo: fila.foto_catalogo && versionDe(fila.foto_catalogo),
  },
  error: fila.estado === "error" ? (fila.error ?? FALLO_SIN_EXPLICAR) : null,
  etiquetando: fila.por_etiquetar !== 0,
  etiquetas: leerEtiquetas(fila.etiquetas),
  oufits: fila.oufits,
});

export function abrirCloset({
  carpeta, duenoId, fotografo, etiquetador, estilista,
}: OpcionesCloset): Closet {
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
      intentos INTEGER NOT NULL DEFAULT 0,
      por_etiquetar INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE INDEX IF NOT EXISTS prendas_por_dueno ON prendas (dueno_id, creada_en);
  `);
  crearTablaDeEtiquetas(db);
  // Los clósets antiguos se crearon sin estas columnas. Sus prendas no quedan por etiquetar:
  // no se envía a la IA nada que el dueño no haya pedido.
  const columnas = db.prepare("PRAGMA table_info(prendas)").all();
  for (const [nombre, tipo] of [
    ["error", "TEXT"],
    ["intentos", "INTEGER NOT NULL DEFAULT 0"],
    ["por_etiquetar", "INTEGER NOT NULL DEFAULT 0"],
  ])
    if (!columnas.some(({ name }) => name === nombre))
      db.exec(`ALTER TABLE prendas ADD COLUMN ${nombre} ${tipo}`);
  let cerrado = false;

  const buscar = (id: string) =>
    db.prepare(`${PRENDAS} WHERE id = ? AND dueno_id = ?`).get(id, duenoId) as
      | Fila
      | undefined;

  // Borrar puede coincidir con una escritura en la misma carpeta: `eliminar` espera a que terminen.
  let escrituras: Promise<unknown> = Promise.resolve();
  function guardarFoto(id: string, cual: CualFoto, foto: Foto): Promise<string> {
    const escribir = async () => {
      const archivo = join(id, `${cual}-${randomUUID().slice(0, 8)}.${foto.formato}`);
      await mkdir(join(carpetaFotos, id), { recursive: true });
      await writeFile(join(carpetaFotos, archivo), foto.bytes);
      return archivo;
    };
    const guardado = escribir();
    escrituras = Promise.allSettled([escrituras, guardado]);
    return guardado;
  }

  async function leerFoto(archivo: string): Promise<Foto> {
    return {
      bytes: new Uint8Array(await readFile(join(carpetaFotos, archivo))),
      formato: extname(archivo).slice(1) as FormatoDeFoto,
    };
  }

  /** Borra las fotos que la prenda dejó de usar. Si falla, se reintenta al volver a procesarla. */
  async function quitarFotosViejas(id: string): Promise<void> {
    const fila = buscar(id);
    if (!fila) return;
    const enUso = [fila.foto_original, fila.foto_catalogo ?? ""].map((archivo) => basename(archivo));
    try {
      for (const archivo of await readdir(join(carpetaFotos, id)))
        if (/^(original|catalogo)[-.]/.test(archivo) && !enUso.includes(archivo))
          await rm(join(carpetaFotos, id, archivo), { force: true });
    } catch (causa) {
      console.error(`No se pudieron quitar las fotos viejas de la prenda ${id}`, causa);
    }
  }

  const borrando = new Map<string, Promise<void>>();
  /** Prendas cuya foto original se está cambiando. Aún no están en `procesando`. */
  const reemplazando = new Set<string>();
  /** Si ya no tiene sentido seguir procesando la prenda. */
  const abandonada = (id: string) => cerrado || borrando.has(id) || !buscar(id);

  async function procesar(id: string): Promise<void> {
    const fila = cerrado ? undefined : buscar(id);
    if (!fila || abandonada(id)) return;
    // Se anota antes de empezar: si falta memoria, el sistema cierra la app sin avisar.
    db.prepare("UPDATE prendas SET intentos = intentos + 1 WHERE id = ? AND dueno_id = ?").run(
      id,
      duenoId,
    );
    let estado: Estado = "lista";
    let error: string | null = null;
    try {
      const original = await leerFoto(fila.foto_original);
      const foto = await fotografo.fotografiar(original);
      // Entre esta comprobación y el inicio de la escritura no debe haber ninguna espera:
      // así `borrar` siempre ve la escritura en curso, o esta ya no empieza.
      if (abandonada(id)) return;
      const catalogo = await guardarFoto(id, "catalogo", foto);
      if (abandonada(id)) return;
      db.prepare("UPDATE prendas SET foto_catalogo = ? WHERE id = ? AND dueno_id = ?").run(
        catalogo,
        id,
        duenoId,
      );
    } catch (causa) {
      if (abandonada(id)) return;
      console.error(`No se pudo procesar la prenda ${id}`, causa);
      estado = "error";
      if (causa instanceof FalloDelFotografo) error = causa.message;
    }
    if (abandonada(id)) return;
    // Antes de darla por terminada: si la app se cierra aquí, al abrirla se retoma y se completa.
    await quitarFotosViejas(id);
    if (cerrado) return;
    const porEtiquetar = estado === "lista" ? SUSTITUIR : 0;
    db.prepare(
      "UPDATE prendas SET estado = ?, error = ?, por_etiquetar = ? WHERE id = ? AND dueno_id = ?",
    ).run(estado, error, porEtiquetar, id, duenoId);
    if (porEtiquetar) encolarEtiquetado(id);
  }

  /** Las prendas que esperaban turno quedan como estaban, y se pueden volver a pedir. */
  function dejarDeCompletar({ message }: EtiquetadorAgotado): void {
    if (cerrado) return;
    console.error(`Se dejó de completar etiquetas. ${message}`);
    db.prepare("UPDATE prendas SET por_etiquetar = 0 WHERE dueno_id = ? AND por_etiquetar = ?").run(
      duenoId,
      COMPLETAR,
    );
  }

  /** Las etiquetas son opcionales: si el Etiquetador falla, la prenda se queda sin sugerencias. */
  async function etiquetar(id: string): Promise<void> {
    if (abandonada(id)) return;
    const { por_etiquetar: pedido, foto_catalogo: archivo, etiquetas } = buscar(id)!;
    if (!pedido || !archivo) return;
    const terminar = () =>
      db.prepare("UPDATE prendas SET por_etiquetar = 0 WHERE id = ? AND dueno_id = ?").run(id, duenoId);
    // El dueño la completó mientras esperaba su turno: no hace falta enviar la foto.
    if (pedido === COMPLETAR && camposPorLlenar(etiquetas).length === 0) return void terminar();
    /** Si la foto cambió, lo que se sepa de la anterior no sirve: la nueva espera su propio turno. */
    const vigente = () => {
      const fila = abandonada(id) ? undefined : buscar(id);
      return fila?.por_etiquetar === pedido && fila.foto_catalogo === archivo;
    };
    try {
      // Se envía la de catálogo: no lleva lo que había alrededor de la prenda.
      const sugerencias = await etiquetador.sugerir(await leerFoto(archivo));
      if (!vigente()) return;
      if (sugerencias) {
        const admitidas = soloAdmitidas(sugerencias);
        if (Object.values(admitidas).flat().length === 0)
          console.warn(`Sin sugerencias de la IA para la prenda ${id}: no reconoció ninguna etiqueta.`);
        fijarEtiquetas(db, id, admitidas, "ia", { soloLoVacio: pedido === COMPLETAR });
      }
    } catch (causa) {
      // También si esta prenda ya no espera la respuesta: con las demás pasaría lo mismo.
      if (pedido === COMPLETAR && causa instanceof EtiquetadorAgotado) dejarDeCompletar(causa);
      if (!vigente()) return;
      console.error(`No se pudo etiquetar la prenda ${id}`, causa);
    }
    terminar();
  }

  /** Hace el trabajo de una prenda cada vez. Lo que quede a medias al cerrar se retoma al abrir. */
  function crearCola(trabajo: (id: string) => Promise<void>, falta: (fila: Fila) => boolean) {
    let cola = Promise.resolve();
    return function encolar(id: string): void {
      cola = cola
        .then(async () => {
          if (cerrado) return;
          await trabajo(id);
          // Un borrado lo interrumpe. Si ese borrado falla, la prenda sigue ahí y hay que retomarla.
          await borrando.get(id)?.catch(() => {});
          const fila = cerrado ? undefined : buscar(id);
          if (fila && falta(fila)) encolar(id);
        })
        .catch((causa) => console.error(`No se pudo guardar el estado de la prenda ${id}`, causa));
    };
  }

  // Van aparte: si la IA tarda en responder, las fotos de las demás prendas no la esperan.
  const encolar = crearCola(procesar, (fila) => fila.estado === "procesando");
  const encolarEtiquetado = crearCola(etiquetar, (fila) => fila.por_etiquetar !== 0);

  db.prepare(
    "UPDATE prendas SET estado = 'error', error = ? WHERE dueno_id = ? AND estado = 'procesando' AND intentos >= ?",
  ).run(DEMASIADOS_INTENTOS, duenoId, INTENTOS_MAXIMOS);
  const pendientes = db
    .prepare(
      "SELECT id, estado FROM prendas WHERE dueno_id = ? AND (estado = 'procesando' OR por_etiquetar <> 0) ORDER BY creada_en",
    )
    .all(duenoId) as unknown as Pick<Fila, "id" | "estado">[];
  for (const { id, estado } of pendientes)
    (estado === "procesando" ? encolar : encolarEtiquetado)(id);

  async function eliminar(id: string): Promise<void> {
    await escrituras;
    // Primero los archivos: si algo falla, la prenda sigue ahí y se puede volver a borrar.
    await rm(join(carpetaFotos, id), { recursive: true, force: true });
    db.prepare("DELETE FROM prendas WHERE id = ? AND dueno_id = ?").run(id, duenoId);
  }

  /** Aunque el último proceso fallara: su foto de catálogo anterior sigue valiendo. */
  function sePuedeCompletar(fila: Fila): boolean {
    if (etiquetador.inactivo || borrando.has(fila.id) || reemplazando.has(fila.id)) return false;
    if (fila.estado === "procesando" || fila.por_etiquetar || !fila.foto_catalogo) return false;
    return camposPorLlenar(fila.etiquetas).length > 0;
  }

  const todas = () =>
    db
      .prepare(`${PRENDAS} WHERE dueno_id = ? ORDER BY creada_en DESC, rowid DESC`)
      .all(duenoId) as unknown as Fila[];

  /** Si la prenda existe. Lanza `PrendaOcupada` si sus fotos ya están cambiando. */
  function sePuedeCambiar(id: string): boolean {
    const fila = buscar(id);
    if (!fila || borrando.has(id)) return false;
    if (fila.estado === "procesando" || reemplazando.has(id)) throw new PrendaOcupada();
    return true;
  }

  const prendas: Omit<Closet, "oufits"> = {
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
      encolar(id);
      return creada;
    },

    listar(filtros) {
      const prendas = todas().map(aPrenda);
      return filtros ? prendas.filter((p) => coincide(p.etiquetas, filtros)) : prendas;
    },

    consultar(id) {
      const fila = buscar(id);
      return fila ? aPrenda(fila) : null;
    },

    async foto(id, cual) {
      const archivoActual = () => buscar(id)?.[`foto_${cual}`];
      for (;;) {
        const archivo = archivoActual();
        if (!archivo) return null;
        try {
          return await leerFoto(archivo);
        } catch (causa) {
          // Pudo borrarse al cambiar de foto, justo antes de leerla: se sirve la nueva.
          if (archivoActual() === archivo) throw causa;
        }
      }
    },

    corregir(id, cambios) {
      const fila = buscar(id);
      if (!fila) return null;
      comprobarClase(leerEtiquetas(fila.etiquetas), cambios);
      fijarEtiquetas(db, id, cambios, "dueno");
      return aPrenda(buscar(id)!);
    },

    reprocesar(id) {
      if (!sePuedeCambiar(id)) return null;
      db.prepare(`${VOLVER_A_PROCESAR} WHERE id = ? AND dueno_id = ?`).run(id, duenoId);
      encolar(id);
      return aPrenda(buscar(id)!);
    },

    async reemplazarFoto(id, bytes) {
      if (!sePuedeCambiar(id)) return null;
      const original = await reconocerFoto(bytes);
      // Mientras se abría la foto, la prenda pudo cambiar. Desde aquí no hay esperas hasta
      // reservarla y empezar a escribir.
      if (!sePuedeCambiar(id)) return null;
      reemplazando.add(id);
      try {
        const archivo = await guardarFoto(id, "original", original);
        if (abandonada(id)) return null;
        db.prepare(
          `${VOLVER_A_PROCESAR}, foto_original = ?, foto_catalogo = NULL WHERE id = ? AND dueno_id = ?`,
        ).run(archivo, id, duenoId);
        const cambiada = aPrenda(buscar(id)!);
        await quitarFotosViejas(id);
        encolar(id);
        return cambiada;
      } finally {
        reemplazando.delete(id);
      }
    },

    porCompletar: () => todas().filter(sePuedeCompletar).map(({ id }) => id),

    completar(ids) {
      const pedidas = todas().filter((fila) => ids.includes(fila.id) && sePuedeCompletar(fila));
      for (const { id } of pedidas) {
        db.prepare("UPDATE prendas SET por_etiquetar = ? WHERE id = ? AND dueno_id = ?").run(
          COMPLETAR,
          id,
          duenoId,
        );
        encolarEtiquetado(id);
      }
      return pedidas.map(({ id }) => id);
    },

    async borrar(id) {
      if (!buscar(id)) return false;
      const enCurso = borrando.get(id) ?? eliminar(id).finally(() => borrando.delete(id));
      borrando.set(id, enCurso);
      await enCurso;
      return true;
    },

    cerrar() {
      cerrado = true;
      db.close();
    },
  };

  const oufits = crearOufits({
    db, carpeta, duenoId, estilista,
    prendas: {
      listar: () => prendas.listar(),
      consultar: (id) => prendas.consultar(id),
      fotoDeCatalogo: (id) => prendas.foto(id, "catalogo"),
    },
    cerrado: () => cerrado,
  });
  return { ...prendas, oufits };
}
