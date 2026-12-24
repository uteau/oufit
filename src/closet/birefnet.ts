import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { access, mkdir, rename, rm } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Worker } from "node:worker_threads";
import sharp from "sharp";
import type { DatosDelHilo, Encargo, Resultado } from "./birefnet-hilo";
import { FalloDelFotografo } from "./fotografo";
import type { Imagen, Recortador } from "./fotografo-local";

/** BiRefNet_lite, con licencia MIT. La versión queda fija y la suma comprueba la descarga. */
const MODELO = {
  archivo: "birefnet-lite.onnx",
  url: "https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/onnx/model.onnx",
  sha256: "5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333",
};

/** El modelo solo acepta imágenes de este lado, con esta normalización. */
const LADO = 1024;
const MEDIA = [0.485, 0.456, 0.406] as const;
const DESVIO = [0.229, 0.224, 0.225] as const;

/**
 * Recorta con BiRefNet_lite en la CPU. El modelo se descarga en `carpeta` la primera vez.
 * Corre en un hilo aparte: ONNX ocupa el suyo unos 10 s por foto y congelaría la app.
 * Atiende un recorte a la vez; el Clóset ya procesa las fotos de una en una.
 */
export function crearBirefnet(carpeta: string): Recortador {
  let hilo: Worker | null = null;

  async function abrirHilo(): Promise<Worker> {
    if (hilo) return hilo;
    const archivo = await conseguirModelo(carpeta);
    const workerData: DatosDelHilo = {
      archivo,
      // Más núcleos no lo aceleran, y así la computadora sigue respondiendo.
      nucleos: Math.max(1, Math.floor(availableParallelism() / 2)),
    };
    hilo = new Worker(new URL("./birefnet-hilo.ts", import.meta.url), { workerData });
    // Que esté esperando fotos no impide cerrar la app.
    hilo.unref();
    return hilo;
  }

  async function ejecutar(encargo: Encargo): Promise<Float32Array> {
    const abierto = await abrirHilo();
    try {
      return await encargar(abierto, encargo);
    } catch (causa) {
      // Tras un fallo se descarta: la siguiente foto empieza con un hilo nuevo.
      hilo = null;
      void abierto.terminate();
      throw causa;
    }
  }

  return {
    async recortar(imagen) {
      const logits = await ejecutar({ datos: await normalizar(imagen), lado: LADO });
      return aMascara(logits, imagen);
    },
  };
}

function encargar(hilo: Worker, encargo: Encargo): Promise<Float32Array> {
  return new Promise((resolver, rechazar) => {
    const alResponder = (resultado: Resultado) => {
      soltar();
      if ("fallo" in resultado) rechazar(new Error(resultado.fallo));
      else resolver(resultado.logits);
    };
    const alFallar = (causa: unknown) => {
      soltar();
      rechazar(causa);
    };
    const alCerrarse = (codigo: number) => alFallar(new Error(`El hilo se cerró (${codigo})`));
    const soltar = () => {
      hilo.off("message", alResponder).off("error", alFallar).off("exit", alCerrarse);
    };
    hilo.on("message", alResponder).on("error", alFallar).on("exit", alCerrarse);
    hilo.postMessage(encargo, [encargo.datos.buffer]);
  });
}

async function conseguirModelo(carpeta: string): Promise<string> {
  const archivo = join(carpeta, MODELO.archivo);
  const descargado = await access(archivo).then(() => true, () => false);
  if (!descargado) await descargar(archivo, carpeta);
  return archivo;
}

/** Solo un archivo completo y comprobado llega a tener el nombre definitivo. */
async function descargar(archivo: string, carpeta: string): Promise<void> {
  const parcial = `${archivo}.parcial`;
  console.info("Descargando el modelo de recorte (224 MB). Solo ocurre la primera vez.");
  try {
    await mkdir(carpeta, { recursive: true });
    const respuesta = await fetch(MODELO.url);
    if (!respuesta.ok || !respuesta.body) throw new Error(`Respuesta ${respuesta.status}`);
    const suma = createHash("sha256");
    const comprobar = new Transform({
      transform(trozo, _codificacion, seguir) {
        suma.update(trozo);
        seguir(null, trozo);
      },
    });
    await pipeline(respuesta.body, comprobar, createWriteStream(parcial));
    if (suma.digest("hex") !== MODELO.sha256) throw new Error("La suma del modelo no coincide");
    await rename(parcial, archivo);
  } catch (causa) {
    await rm(parcial, { force: true });
    throw new FalloDelFotografo(
      "No pudimos descargar el modelo que recorta las prendas. Revisa la conexión a internet de la computadora. Tu foto original está guardada.",
      { cause: causa },
    );
  }
}

/** Los tres canales por separado, como los espera el modelo. */
async function normalizar({ pixeles, ancho, alto }: Imagen) {
  const rgb = await sharp(pixeles, { raw: { width: ancho, height: alto, channels: 3 } })
    .resize(LADO, LADO, { fit: "fill", kernel: "linear" })
    .raw()
    .toBuffer();
  const plano = LADO * LADO;
  const datos = new Float32Array(3 * plano);
  for (let i = 0; i < plano; i++)
    for (let c = 0; c < 3; c++)
      datos[c * plano + i] = (rgb[i * 3 + c]! / 255 - MEDIA[c]!) / DESVIO[c]!;
  return datos;
}

async function aMascara(logits: Float32Array, { ancho, alto }: Imagen): Promise<Uint8Array> {
  const probabilidad = Uint8Array.from(logits, (v) => Math.round(255 / (1 + Math.exp(-v))));
  return sharp(probabilidad, { raw: { width: LADO, height: LADO, channels: 1 } })
    .resize(ancho, alto, { fit: "fill", kernel: "cubic" })
    .toColourspace("b-w")
    .raw()
    .toBuffer();
}
