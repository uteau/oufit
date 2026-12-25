import { mkdirSync, rmSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import type { Foto, FormatoDeFoto } from "./foto";

/** Una foto que estrena fila en la base de datos: la de una prenda o un oufit que se está creando. */
interface FotoNueva {
  archivo: string;
  foto: Foto;
  /** Crea la fila. Se llama antes de escribir, sin ninguna espera en medio. */
  registrar: () => void;
  /** Da la fila por buena, con el archivo ya escrito. */
  confirmar?: () => void;
  /** Lo que se borra si algo falla: el archivo o la carpeta que lo contiene. */
  ruta: string;
  /** Borra la fila. */
  olvidar: () => void;
}

/**
 * Las fotos de una carpeta. Las rutas son relativas a ella. Una fila se crea antes que su primer
 * archivo y se borra después, así que ningún cierre deja archivos sin una fila que los recuerde.
 */
export interface FotosGuardadas {
  /** Escribe una foto de una fila que ya existe. Empieza a escribir antes de devolver el control. */
  guardar(archivo: string, foto: Foto): Promise<void>;
  /** Si la escritura o `confirmar` fallan, no deja ni la fila ni el archivo, y lanza ese fallo. */
  guardarNueva(nueva: FotoNueva): Promise<void>;
  /**
   * Lee el archivo que diga `actual`. Si se borró o se está borrando, sirve el que lo sustituye, o
   * null si ya no hay ninguno. Lanza el fallo si el archivo sigue siendo ese y no se puede leer.
   */
  leer(actual: () => string | null | undefined): Promise<Foto | null>;
  /**
   * Borra un archivo o una carpeta, aunque se esté escribiendo ahí, y después la fila. Si falla, la
   * fila sigue y se puede reintentar.
   */
  borrar(ruta: string, olvidar: () => void): Promise<void>;
  /** Como `borrar`, para lo que quedó pendiente al cerrar la app. Si falla, solo lo anota. */
  borrarAlAbrir(ruta: string, olvidar: () => void): void;
  /** Borra los archivos de una carpeta que sobran, según su nombre. */
  quitar(carpeta: string, sobra: (nombre: string) => boolean): Promise<void>;
}

export function abrirFotos(base: string): FotosGuardadas {
  mkdirSync(base, { recursive: true });
  // Borrar puede coincidir con una escritura en la misma carpeta: `borrar` espera a que terminen.
  let escrituras: Promise<unknown> = Promise.resolve();

  function guardar(archivo: string, { bytes }: Foto): Promise<void> {
    const escribir = async () => {
      await mkdir(dirname(join(base, archivo)), { recursive: true });
      await writeFile(join(base, archivo), bytes);
    };
    const guardado = escribir();
    escrituras = Promise.allSettled([escrituras, guardado]);
    return guardado;
  }

  /** Entre borrar el archivo y su fila hay una espera: quien lea entonces aguarda al resultado. */
  const borrados = new Set<Promise<void>>();
  async function borrar(ruta: string, olvidar: () => void): Promise<void> {
    const eliminar = async () => {
      await escrituras;
      await rm(join(base, ruta), { recursive: true, force: true });
      olvidar();
    };
    const borrado = eliminar();
    borrados.add(borrado);
    try {
      await borrado;
    } finally {
      borrados.delete(borrado);
    }
  }

  return {
    guardar,
    borrar,

    async guardarNueva({ archivo, foto, registrar, confirmar, ruta, olvidar }) {
      registrar();
      try {
        await guardar(archivo, foto);
        confirmar?.();
      } catch (causa) {
        await borrar(ruta, olvidar).catch((otra) =>
          console.error(`No se pudo borrar ${ruta}, que quedó a medias`, otra),
        );
        throw causa;
      }
    },

    async leer(actual) {
      for (;;) {
        const archivo = actual();
        if (!archivo) return null;
        try {
          return {
            bytes: new Uint8Array(await readFile(join(base, archivo))),
            formato: extname(archivo).slice(1) as FormatoDeFoto,
          };
        } catch (causa) {
          if (actual() !== archivo) continue;
          if (borrados.size === 0) throw causa;
          await Promise.allSettled(borrados);
        }
      }
    },

    borrarAlAbrir(ruta, olvidar) {
      try {
        rmSync(join(base, ruta), { recursive: true, force: true });
        olvidar();
      } catch (causa) {
        console.error(`No se pudo borrar ${ruta}, que quedó pendiente`, causa);
      }
    },

    async quitar(carpeta, sobra) {
      for (const nombre of await readdir(join(base, carpeta)))
        if (sobra(nombre)) await rm(join(base, carpeta, nombre), { force: true });
    },
  };
}
