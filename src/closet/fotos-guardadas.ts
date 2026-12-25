import { mkdirSync, rmSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import type { Foto, FormatoDeFoto } from "./foto";

/** Una foto que estrena fila en la base de datos: la de una prenda o un oufit que se está creando. */
interface FotoNueva {
  archivo: string;
  foto: Foto;
  /** Crea la fila. Se llama antes de escribir, sin ninguna espera en medio. */
  registrar: () => void;
  /** Lo que se borra si la escritura falla: el archivo o la carpeta que lo contiene. */
  ruta: string;
  /** Borra la fila. */
  olvidar: () => void;
}

/**
 * Las fotos de una carpeta. Las rutas son relativas a ella. Cada foto tiene una fila que la
 * recuerda: la fila se crea antes que el archivo y se borra después, así que ningún cierre deja un
 * archivo que nadie recuerde.
 */
export interface FotosGuardadas {
  /** Escribe una foto de una fila que ya existe. Empieza a escribir antes de devolver el control. */
  guardar(archivo: string, foto: Foto): Promise<void>;
  /** Si la escritura falla, no deja ni la fila ni el archivo, y lanza ese fallo. */
  guardarNueva(nueva: FotoNueva): Promise<void>;
  /**
   * Lee el archivo que diga `actual`. Si se borró justo antes de leerlo, sirve el que lo sustituye,
   * o null si ya no hay ninguno. Lanza el fallo si el archivo sigue siendo ese y no se puede leer.
   */
  leer(actual: () => string | null | undefined): Promise<Foto | null>;
  /**
   * Borra un archivo o una carpeta, aunque se esté escribiendo ahí, y después la fila. Si falla, la
   * fila sigue y se puede reintentar.
   */
  borrar(ruta: string, olvidar: () => void): Promise<void>;
  /** Como `borrar`, para lo que quedó pendiente al cerrar la app. Si falla, solo lo anota. */
  borrarAlAbrir(ruta: string, olvidar: () => void): void;
  /** Borra las fotos de una carpeta que ya no se usan. No toca los archivos que no reconoce. */
  quitarViejas(carpeta: string, enUso: string[]): Promise<void>;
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

  async function borrar(ruta: string, olvidar: () => void): Promise<void> {
    await escrituras;
    await rm(join(base, ruta), { recursive: true, force: true });
    olvidar();
  }

  return {
    guardar,
    borrar,

    async guardarNueva({ archivo, foto, registrar, ruta, olvidar }) {
      registrar();
      try {
        await guardar(archivo, foto);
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
          if (actual() === archivo) throw causa;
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

    async quitarViejas(carpeta, enUso) {
      const nombres = enUso.map((archivo) => basename(archivo));
      for (const archivo of await readdir(join(base, carpeta)))
        if (/^(original|catalogo)[-.]/.test(archivo) && !nombres.includes(archivo))
          await rm(join(base, carpeta, archivo), { force: true });
    },
  };
}
