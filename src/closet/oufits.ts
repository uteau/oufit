import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Prenda } from "./closet";
import { FalloDelEstilista, type Eleccion, type Estilista, type Vista } from "./estilista";
import { reconocerFoto, type Foto, type FormatoDeFoto } from "./foto";
import type { Impedimento } from "./gemini";
import { buscarCandidatas, leerVistas, puedeOcupar, seParece } from "./parecido";
import { enTransaccion } from "./transaccion";

export type EstadoDeOufit = "recreando" | "listo" | "error";

/** Nada se parece lo suficiente, el dueño quitó la prenda del oufit o la borró del clóset. */
export type MotivoDeHueco = "sin_parecidas" | "quitada" | "borrada";

/** El lugar de una prenda en el oufit: la ocupa una prenda o es un hueco. */
export type Pieza = { vista: Vista } & (
  | { prenda: Prenda; hueco: null }
  | { prenda: null; hueco: MotivoDeHueco }
);

export interface Oufit {
  id: string;
  creadoEn: string;
  estado: EstadoDeOufit;
  /** Qué falló, en español. Solo existe en el estado `error`. */
  error: string | null;
  /**
   * Por qué no se pudieron comparar las fotos, en español: las prendas se eligieron por sus
   * etiquetas. Null si se compararon, y mientras no esté `listo`.
   */
  sinComparar: string | null;
  /** Los que no, son temporales. */
  guardado: boolean;
  /** Vacías hasta que esté `listo`. Las principales primero y los accesorios al final. */
  piezas: Pieza[];
  /** Si el dueño puso o quitó alguna prenda desde que se recreó. */
  cambiadoAMano: boolean;
  /** Cuántas prendas no participaron al recrearlo. Cada una cuenta por una sola razón. */
  fuera: { sinFoto: number; sinTipo: number };
}

/** Las prendas que pueden ocupar una pieza, sin las que ya están en otra del mismo oufit. */
export interface Opciones {
  /** Las que se buscaron al recrear, de la más parecida a la menos. */
  candidatas: Prenda[];
  /** Las demás de ese tipo, de la más reciente a la más antigua. */
  resto: Prenda[];
}

/** El Estilista no puede recrear. */
export class SinEstilista extends Error {
  constructor(readonly impedimento: Impedimento) {
    super(impedimento);
  }
}

/** Aún se recrea o falló: no hay un oufit que guardar. */
export class OufitSinTerminar extends Error {}

/** Su mensaje está en español y se le muestra al dueño tal cual. */
export class PrendaNoAdmitida extends Error {}

/** Descartar es solo para los que no se guardaron. */
export class OufitGuardado extends Error {}

/** Recrear otra inspo borraría un oufit sin guardar que el dueño no ha aceptado perder. */
export class OufitPorDescartar extends Error {}

/** Reintentar cambiaría prendas que el dueño eligió a mano, y no lo ha aceptado. */
export class CambiosPorSustituir extends Error {}

export interface Oufits {
  /** Por qué no se puede recrear, o null si se puede. */
  impedimento: Impedimento | null;
  /**
   * Guarda la inspo y vuelve enseguida; el resto sigue en segundo plano. Sustituye al oufit sin
   * guardar, aunque se esté recreando, solo si es `descartar`: el que el dueño aceptó perder.
   * Lanza `SinEstilista`, `FotoNoAdmitida` si los bytes no son una foto admitida, u
   * `OufitPorDescartar` si hay otro sin guardar, quizá de otro dispositivo.
   */
  recrear(bytes: Uint8Array<ArrayBuffer>, descartar: string | null): Promise<Oufit>;
  consultar(id: string): Oufit | null;
  /** El último que se recreó, si aún no se guarda. Desaparece al volver a abrir el clóset. */
  sinGuardar(): Oufit | null;
  /** Del más nuevo al más antiguo. */
  guardados(): Oufit[];
  /**
   * Lo conserva hasta que el dueño lo borre. Devuelve null si no existe.
   * Lanza `OufitSinTerminar` si no está `listo`.
   */
  guardar(id: string): Promise<Oufit | null>;
  /**
   * Repite solo lo que falló, con la inspo guardada: leerla o comparar las fotos. Vuelve enseguida.
   * Si ya se está haciendo, o no falló nada, no hace nada. Si vuelve a fallar al comparar, las
   * prendas quedan como estaban. Devuelve null si no existe.
   * Lanza `SinEstilista`, o `CambiosPorSustituir` si hay prendas elegidas a mano y no se
   * acepta `sustituir`.
   */
  reintentar(id: string, sustituir: boolean): Promise<Oufit | null>;
  /** Qué se puede poner en una pieza. Null si no existe el oufit o la pieza. */
  opciones(id: string, posicion: number): Opciones | null;
  /**
   * Pone esa prenda en una pieza, por su lugar en `piezas`, o la quita si es null. Vale también para
   * uno guardado, y queda al momento. Devuelve null si no existe el oufit o la pieza.
   * Lanza `OufitSinTerminar` si no está `listo`, o `PrendaNoAdmitida` si la prenda no puede ir ahí.
   */
  cambiarPieza(id: string, posicion: number, prendaId: string | null): Promise<Oufit | null>;
  /** Lo elimina con su inspo, aunque se esté recreando. No toca las prendas. Dice si existía. */
  borrar(id: string): Promise<boolean>;
  /** Como `borrar`, pero lanza `OufitGuardado` si ya se guardó, quizá desde otro dispositivo. */
  descartar(id: string): Promise<boolean>;
  inspo(id: string): Promise<Foto | null>;
}

interface OpcionesOufits {
  db: DatabaseSync;
  carpeta: string;
  duenoId: string;
  estilista: Estilista;
  prendas: {
    listar(): Prenda[];
    consultar(id: string): Prenda | null;
    fotoDeCatalogo(id: string): Promise<Foto | null>;
  };
  /** Si el clóset se cerró: la base de datos ya no se puede usar. */
  cerrado: () => boolean;
}

interface Fila {
  id: string;
  creado_en: string;
  estado: EstadoDeOufit;
  error: string | null;
  sin_comparar: string | null;
  inspo: string;
  guardado: 0 | 1;
  sin_foto: number;
  sin_tipo: number;
}

type FilaDePieza = Vista & { posicion: number; prenda_id: string | null; hueco: MotivoDeHueco | null };

const SIN_ROPA =
  "No reconocimos ropa en esta foto. Prueba con otra foto o con otro recorte.";
const FALLO_SIN_EXPLICAR = "No pudimos recrear esta inspo. Prueba de nuevo.";
const FALLO_AL_COMPARAR = "Algo falló en oufit.";

/** Para leer cada prenda con el número de oufits guardados en los que está. */
export const COLUMNA_OUFITS = `(
  SELECT COUNT(DISTINCT piezas.oufit_id) FROM piezas JOIN oufits ON oufits.id = piezas.oufit_id
  WHERE piezas.prenda_id = prendas.id AND oufits.guardado = 1
) AS oufits`;

/** La tabla `prendas` ya debe existir. */
function crearTablas(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS oufits (
      id TEXT PRIMARY KEY,
      dueno_id TEXT NOT NULL,
      creado_en TEXT NOT NULL,
      estado TEXT NOT NULL CHECK (estado IN ('recreando', 'listo', 'error')),
      error TEXT,
      inspo TEXT NOT NULL,
      guardado INTEGER NOT NULL DEFAULT 0,
      sin_foto INTEGER NOT NULL DEFAULT 0,
      sin_tipo INTEGER NOT NULL DEFAULT 0,
      sin_comparar TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS oufits_por_dueno ON oufits (dueno_id, creado_en);
    -- Lo que se vio en la inspo y quién ocupa su lugar. Sin prenda y sin motivo del hueco,
    -- es que la prenda se borró del clóset.
    CREATE TABLE IF NOT EXISTS piezas (
      oufit_id TEXT NOT NULL REFERENCES oufits (id) ON DELETE CASCADE,
      posicion INTEGER NOT NULL,
      tipo TEXT NOT NULL,
      clase TEXT,
      color TEXT,
      estampado TEXT,
      prenda_id TEXT REFERENCES prendas (id) ON DELETE SET NULL,
      hueco TEXT CHECK (hueco IN ('sin_parecidas', 'quitada')),
      a_mano INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (oufit_id, posicion),
      CHECK (prenda_id IS NULL OR hueco IS NULL)
    ) STRICT;
    -- Las prendas que se ofrecen para cada pieza, de la más parecida a la menos.
    CREATE TABLE IF NOT EXISTS candidatas (
      oufit_id TEXT NOT NULL,
      posicion INTEGER NOT NULL,
      orden INTEGER NOT NULL,
      prenda_id TEXT NOT NULL REFERENCES prendas (id) ON DELETE CASCADE,
      PRIMARY KEY (oufit_id, posicion, orden),
      FOREIGN KEY (oufit_id, posicion) REFERENCES piezas (oufit_id, posicion) ON DELETE CASCADE
    ) STRICT;
    CREATE INDEX IF NOT EXISTS piezas_por_prenda ON piezas (prenda_id);
  `);
  // Los primeros oufits se crearon sin estas columnas.
  const falta = (tabla: string, columna: string) =>
    !db.prepare(`PRAGMA table_info(${tabla})`).all().some(({ name }) => name === columna);
  if (falta("piezas", "a_mano"))
    db.exec("ALTER TABLE piezas ADD COLUMN a_mano INTEGER NOT NULL DEFAULT 0");
  if (falta("oufits", "sin_comparar")) db.exec("ALTER TABLE oufits ADD COLUMN sin_comparar TEXT");
}

/**
 * Los oufits de un dueño. Al crearlo se borran los que quedaron sin guardar, y los guardados que se
 * estaban reintentando vuelven a como estaban.
 */
export function crearOufits({
  db, carpeta, duenoId, estilista, prendas, cerrado,
}: OpcionesOufits): Oufits {
  const carpetaInspos = join(carpeta, "inspos");
  mkdirSync(carpetaInspos, { recursive: true });
  crearTablas(db);

  const buscar = (id: string) =>
    db.prepare("SELECT * FROM oufits WHERE id = ? AND dueno_id = ?").get(id, duenoId) as
      | Fila
      | undefined;
  const listar = (guardado: 0 | 1) =>
    db
      .prepare("SELECT * FROM oufits WHERE dueno_id = ? AND guardado = ? ORDER BY creado_en DESC, rowid DESC")
      .all(duenoId, guardado) as unknown as Fila[];
  const filasSinGuardar = () => listar(0);
  const borrarFila = (id: string) =>
    db.prepare("DELETE FROM oufits WHERE id = ? AND dueno_id = ?").run(id, duenoId);

  // Primero el archivo, aquí y en `eliminar`: si algo falla, el oufit sigue ahí y se vuelve a
  // intentar. Nunca queda una inspo que nadie recuerde.
  for (const { id, inspo } of filasSinGuardar())
    try {
      rmSync(join(carpetaInspos, inspo), { force: true });
      borrarFila(id);
    } catch (causa) {
      console.error(`No se pudo borrar el oufit sin guardar ${id}`, causa);
    }

  // Un oufit guardado ya estaba armado. No se retoma: eso gastaría cuota sin que nadie lo pida.
  db.prepare(
    "UPDATE oufits SET estado = 'listo' WHERE dueno_id = ? AND guardado = 1 AND estado = 'recreando'",
  ).run(duenoId);

  const leerInspo = async ({ inspo }: Fila): Promise<Foto> => ({
    bytes: new Uint8Array(await readFile(join(carpetaInspos, inspo))),
    formato: extname(inspo).slice(1) as FormatoDeFoto,
  });

  function leerPiezas(id: string): Pieza[] {
    const filas = db
      .prepare("SELECT * FROM piezas WHERE oufit_id = ? ORDER BY posicion")
      .all(id) as unknown as FilaDePieza[];
    return filas.map(({ tipo, clase, color, estampado, prenda_id, hueco }) => {
      const vista = { tipo, clase, color, estampado };
      const prenda = prenda_id && prendas.consultar(prenda_id);
      return prenda
        ? { vista, prenda, hueco: null }
        : { vista, prenda: null, hueco: hueco ?? "borrada" };
    });
  }

  const cambiadoAMano = (id: string) =>
    db.prepare("SELECT 1 FROM piezas WHERE oufit_id = ? AND a_mano = 1").get(id) !== undefined;

  const aOufit = (fila: Fila): Oufit => ({
    id: fila.id,
    creadoEn: fila.creado_en,
    estado: fila.estado,
    error: fila.error,
    sinComparar: fila.estado === "listo" ? fila.sin_comparar : null,
    guardado: fila.guardado === 1,
    piezas: fila.estado === "listo" ? leerPiezas(fila.id) : [],
    cambiadoAMano: cambiadoAMano(fila.id),
    fuera: { sinFoto: fila.sin_foto, sinTipo: fila.sin_tipo },
  });

  /** Si aún tiene sentido seguir: mientras se esperaba, pudo empezar otra recreación. */
  const sigue = (id: string) => !cerrado() && buscar(id)?.estado === "recreando";

  /**
   * Guarda lo que se vio, como huecos, y las prendas que podrían ocupar cada lugar. Al reintentar,
   * las piezas ya están: solo se vuelven a buscar las prendas, que pudieron cambiar.
   */
  function guardarPiezas(id: string, vistas: Vista[]) {
    const todas = prendas.listar();
    const conFoto = todas.filter(({ versiones }) => versiones.catalogo !== null);
    const participan = conFoto.filter(({ etiquetas }) => etiquetas.tipo !== null);
    const piezas = vistas.map((vista, posicion) => ({
      posicion,
      vista,
      candidatas: buscarCandidatas(vista, participan).map((prenda) => prenda.id),
    }));
    const ponerPieza = db.prepare(
      "INSERT INTO piezas (oufit_id, posicion, tipo, clase, color, estampado, hueco) VALUES (?, ?, ?, ?, ?, ?, 'sin_parecidas') ON CONFLICT DO NOTHING",
    );
    const ponerCandidata = db.prepare(
      "INSERT INTO candidatas (oufit_id, posicion, orden, prenda_id) VALUES (?, ?, ?, ?)",
    );
    enTransaccion(db, () => {
      db.prepare("UPDATE oufits SET sin_foto = ?, sin_tipo = ? WHERE id = ?").run(
        todas.length - conFoto.length,
        conFoto.length - participan.length,
        id,
      );
      db.prepare("DELETE FROM candidatas WHERE oufit_id = ?").run(id);
      for (const { posicion, vista, candidatas } of piezas) {
        ponerPieza.run(id, posicion, vista.tipo, vista.clase, vista.color, vista.estampado);
        for (const [orden, prenda] of candidatas.entries())
          ponerCandidata.run(id, posicion, orden, prenda);
      }
    });
    return piezas;
  }

  /** Las fotos de esas prendas. Falta la de una prenda que se borró o cambió mientras tanto. */
  async function leerFotos(ids: Set<string>): Promise<Map<string, Foto>> {
    const fotos = new Map<string, Foto>();
    for (const id of ids) {
      if (cerrado()) break;
      try {
        const foto = await prendas.fotoDeCatalogo(id);
        if (foto) fotos.set(id, foto);
      } catch (causa) {
        console.error(`No se pudo leer la foto de la prenda ${id} para recrear una inspo`, causa);
      }
    }
    return fotos;
  }

  /** Para cada pieza, la primera candidata que se parece lo suficiente y no está en otra. */
  function elegirPorEtiquetas(piezas: OfrecidaAPieza[]): Eleccion[] {
    const ocupadas = new Set<string>();
    return piezas.map(({ vista, candidatas }, pieza) => {
      // Pudo borrarse o corregirse mientras se intentaba comparar.
      const prenda = candidatas.find((una) => {
        const etiquetas = !ocupadas.has(una) && prendas.consultar(una)?.etiquetas;
        return etiquetas && seParece(vista, etiquetas);
      });
      if (prenda) ocupadas.add(prenda);
      return { pieza, prenda: prenda ?? null };
    });
  }

  /**
   * Pone cada prenda elegida en su lugar. Lo que no se ofreció, o ya está en otro, no vale.
   * `sinComparar` es el motivo, si se eligieron por sus etiquetas.
   */
  function armar(
    id: string, piezas: OfrecidaAPieza[], elecciones: Eleccion[], sinComparar: string | null,
  ): void {
    const ocupadas = new Set<string>();
    const vaciar = db.prepare(
      "UPDATE piezas SET prenda_id = NULL, hueco = 'sin_parecidas', a_mano = 0 WHERE oufit_id = ?",
    );
    const ocupar = db.prepare(
      "UPDATE piezas SET prenda_id = ?, hueco = NULL WHERE oufit_id = ? AND posicion = ?",
    );
    enTransaccion(db, () => {
      vaciar.run(id);
      for (const [i, { posicion, vista, candidatas }] of piezas.entries()) {
        const elegida = elecciones.find(({ pieza }) => pieza === i)?.prenda;
        if (!elegida || !candidatas.includes(elegida) || ocupadas.has(elegida)) continue;
        // El dueño pudo borrarla o corregirla mientras se comparaba.
        const prenda = prendas.consultar(elegida);
        if (prenda && !puedeOcupar(vista, prenda.etiquetas)) continue;
        ocupadas.add(elegida);
        ocupar.run(prenda && elegida, id, posicion);
      }
      terminarSinComparar(id, sinComparar);
    });
  }

  /** Con null, sí se compararon las fotos. */
  const terminarSinComparar = (id: string, motivo: string | null) =>
    db.prepare("UPDATE oufits SET estado = 'listo', sin_comparar = ? WHERE id = ?").run(motivo, id);

  async function describir(inspo: Foto) {
    try {
      return await estilista.describir(inspo);
    } catch (causa) {
      if (!(causa instanceof FalloDelEstilista)) throw causa;
      throw new FalloDelEstilista(`No pudimos leer tu inspo. ${causa.message}`, { cause: causa });
    }
  }

  /** Los pasos que falten: lo que ya se vio en la inspo no se vuelve a pedir. */
  async function trabajar(id: string): Promise<void> {
    const antes = buscar(id)!;
    // Un oufit que ya estaba armado se conserva como estaba, salvo que ahora sí se compare.
    const yaArmado = seArmoSinComparar(antes);
    try {
      const inspo = await leerInspo(antes);
      if (!sigue(id)) return;
      let vistas = leerPiezas(id).map(({ vista }) => vista);
      if (vistas.length === 0) {
        const descritas = await describir(inspo);
        if (!sigue(id)) return;
        vistas = leerVistas(descritas);
      }
      if (vistas.length === 0) throw new FalloDelEstilista(SIN_ROPA);

      const piezas = guardarPiezas(id, vistas);
      const fotos = await leerFotos(new Set(piezas.flatMap(({ candidatas }) => candidatas)));
      if (!sigue(id)) return;
      const ofrecidas = piezas
        .map((pieza) => ({ ...pieza, candidatas: pieza.candidatas.filter((una) => fotos.has(una)) }))
        .filter(({ candidatas }) => candidatas.length > 0);
      let elecciones: Eleccion[];
      try {
        elecciones =
          ofrecidas.length === 0 ? [] : await estilista.comparar({ inspo, piezas: ofrecidas, fotos });
      } catch (causa) {
        if (yaArmado || !sigue(id)) throw causa;
        console.error(`No se pudieron comparar las fotos del oufit ${id}`, causa);
        armar(id, piezas, elegirPorEtiquetas(piezas), motivoDe(causa, FALLO_AL_COMPARAR));
        return;
      }
      if (sigue(id)) armar(id, ofrecidas, elecciones, null);
    } catch (causa) {
      if (!sigue(id)) return;
      console.error(`No se pudo recrear el oufit ${id}`, causa);
      if (yaArmado) terminarSinComparar(id, motivoDe(causa, FALLO_AL_COMPARAR));
      else
        db.prepare("UPDATE oufits SET estado = 'error', error = ? WHERE id = ?").run(
          motivoDe(causa, FALLO_SIN_EXPLICAR), id,
        );
    }
  }

  const empezarATrabajar = (id: string) =>
    void trabajar(id).catch((causa) => console.error(`No se pudo guardar el oufit ${id}`, causa));

  // De uno en uno: así ninguna inspo sustituye a otra a medio escribir, ni se borra por el camino
  // el oufit que se está guardando.
  let cola: Promise<unknown> = Promise.resolve();
  function enCola<T>(cambiar: () => T | Promise<T>): Promise<T> {
    const cambio = cola.then(cambiar);
    cola = cambio.catch(() => {});
    return cambio;
  }

  async function eliminar({ id, inspo }: Fila): Promise<void> {
    await rm(join(carpetaInspos, inspo), { force: true });
    borrarFila(id);
  }

  async function borrar(id: string): Promise<boolean> {
    const fila = buscar(id);
    if (fila) await eliminar(fila);
    return fila !== undefined;
  }

  function opciones(id: string, posicion: number): Opciones | null {
    const fila = buscar(id);
    const piezas = fila?.estado === "listo" ? leerPiezas(id) : [];
    const pieza = piezas[posicion];
    if (!pieza) return null;
    const enOtra = new Set(piezas.map((otra) => otra !== pieza && otra.prenda?.id));
    // Una candidata pudo borrarse o cambiar de tipo desde entonces.
    const sirven = prendas
      .listar()
      .filter((prenda) => prenda.etiquetas.tipo?.valor === pieza.vista.tipo && !enOtra.has(prenda.id));
    const ids = db
      .prepare("SELECT prenda_id FROM candidatas WHERE oufit_id = ? AND posicion = ? ORDER BY orden")
      .all(id, posicion)
      .map(({ prenda_id }) => prenda_id);
    return {
      candidatas: ids.flatMap((una) => sirven.filter((prenda) => prenda.id === una)),
      resto: sirven.filter((prenda) => !ids.includes(prenda.id)),
    };
  }

  function cambiarPieza(id: string, posicion: number, prendaId: string | null): Oufit | null {
    const fila = buscar(id);
    if (!fila) return null;
    if (fila.estado !== "listo") throw new OufitSinTerminar();
    const piezas = leerPiezas(id);
    const pieza = piezas[posicion];
    if (!pieza) return null;
    // Repetir un cambio, quizá desde otro dispositivo, no es otro cambio.
    if (prendaId === (pieza.prenda?.id ?? null)) return aOufit(fila);
    if (prendaId !== null) {
      const { tipo } = pieza.vista;
      const prenda = prendas.consultar(prendaId);
      if (!prenda) throw new PrendaNoAdmitida("Esa prenda no está en tu clóset. Elige otra.");
      if (prenda.etiquetas.tipo?.valor !== tipo)
        throw new PrendaNoAdmitida(`Aquí solo va una prenda de tipo ${tipo}. Elige otra.`);
      if (piezas.some((otra) => otra.prenda?.id === prendaId))
        throw new PrendaNoAdmitida("Esa prenda ya está en este oufit. Elige otra.");
    }
    db.prepare(
      "UPDATE piezas SET prenda_id = ?, hueco = ?, a_mano = 1 WHERE oufit_id = ? AND posicion = ?",
    ).run(prendaId, prendaId === null ? "quitada" : null, id, posicion);
    return aOufit(fila);
  }

  async function crear({ bytes, formato }: Foto, descartar: string | null): Promise<Oufit> {
    const porDescartar = filasSinGuardar();
    if (porDescartar.some((fila) => fila.id !== descartar)) throw new OufitPorDescartar();
    for (const fila of porDescartar) await eliminar(fila);
    const id = randomUUID();
    const inspo = `${id}.${formato}`;
    // La fila va antes que el archivo: si la app se cierra aquí, al abrirla se borran los dos.
    db.prepare(
      "INSERT INTO oufits (id, dueno_id, creado_en, estado, inspo) VALUES (?, ?, ?, 'recreando', ?)",
    ).run(id, duenoId, new Date().toISOString(), inspo);
    try {
      await writeFile(join(carpetaInspos, inspo), bytes);
    } catch (causa) {
      await rm(join(carpetaInspos, inspo), { force: true });
      borrarFila(id);
      throw causa;
    }
    const creado = aOufit(buscar(id)!);
    empezarATrabajar(id);
    return creado;
  }

  function reintentar(id: string, sustituir: boolean): Oufit | null {
    const fila = buscar(id);
    if (!fila) return null;
    const falto = fila.estado === "error" || (fila.estado === "listo" && seArmoSinComparar(fila));
    if (!falto) return aOufit(fila);
    if (estilista.impedimento) throw new SinEstilista(estilista.impedimento);
    if (!sustituir && cambiadoAMano(id)) throw new CambiosPorSustituir();
    db.prepare("UPDATE oufits SET estado = 'recreando', error = NULL WHERE id = ?").run(id);
    empezarATrabajar(id);
    return aOufit(buscar(id)!);
  }

  return {
    impedimento: estilista.impedimento,

    async recrear(bytes, descartar) {
      if (estilista.impedimento) throw new SinEstilista(estilista.impedimento);
      const inspo = await reconocerFoto(bytes);
      return enCola(() => crear(inspo, descartar));
    },

    consultar(id) {
      const fila = buscar(id);
      return fila ? aOufit(fila) : null;
    },

    sinGuardar() {
      const [fila] = filasSinGuardar();
      return fila ? aOufit(fila) : null;
    },

    guardados: () => listar(1).map(aOufit),

    reintentar: (id, sustituir) => enCola(() => reintentar(id, sustituir)),

    guardar: (id) =>
      enCola(() => {
        const fila = buscar(id);
        if (!fila) return null;
        if (fila.estado !== "listo") throw new OufitSinTerminar();
        db.prepare("UPDATE oufits SET guardado = 1 WHERE id = ?").run(id);
        return aOufit({ ...fila, guardado: 1 });
      }),

    opciones,

    cambiarPieza: (id, posicion, prendaId) => enCola(() => cambiarPieza(id, posicion, prendaId)),

    borrar: (id) => enCola(() => borrar(id)),

    descartar: (id) =>
      enCola(() => {
        if (buscar(id)?.guardado) throw new OufitGuardado();
        return borrar(id);
      }),

    async inspo(id) {
      const fila = buscar(id);
      if (!fila) return null;
      try {
        return await leerInspo(fila);
      } catch (causa) {
        // Pudo borrarse justo antes de leerla.
        if (buscar(id)) throw causa;
        return null;
      }
    },
  };
}

interface OfrecidaAPieza {
  posicion: number;
  vista: Vista;
  candidatas: string[];
}

/**
 * Si ya tiene prendas, elegidas por sus etiquetas. Lo dice que haya un motivo guardado, que se
 * conserva mientras se reintenta.
 */
const seArmoSinComparar = ({ sin_comparar }: Fila) => sin_comparar !== null;

/** Lo que se le dice al dueño de un fallo. Solo el Estilista sabe explicar los suyos. */
const motivoDe = (causa: unknown, siNoSeExplica: string) =>
  causa instanceof FalloDelEstilista ? causa.message : siNoSeExplica;
