import { parentPort, workerData } from "node:worker_threads";
import { InferenceSession, Tensor } from "onnxruntime-node";

/** Lo que se envía al hilo: la imagen ya normalizada, de 3 × lado × lado. */
export interface Encargo {
  datos: Float32Array<ArrayBuffer>;
  lado: number;
}
/** Lo que responde: un valor por píxel, o el motivo del fallo. */
export type Resultado = { logits: Float32Array<ArrayBuffer> } | { fallo: string };

export interface DatosDelHilo {
  archivo: string;
  nucleos: number;
}

const { archivo, nucleos } = workerData as DatosDelHilo;
const sesion = InferenceSession.create(archivo, {
  intraOpNumThreads: nucleos,
  // Con la reserva activa retiene más de 12 GB entre fotos; sin ella, 0,5 GB, y tarda lo mismo.
  enableCpuMemArena: false,
  enableMemPattern: false,
});

parentPort!.on("message", async ({ datos, lado }: Encargo) => {
  let resultado: Resultado;
  try {
    const modelo = await sesion;
    const entrada = new Tensor("float32", datos, [1, 3, lado, lado]);
    const salidas = await modelo.run({ [modelo.inputNames[0]!]: entrada });
    resultado = { logits: Float32Array.from(salidas[modelo.outputNames[0]!]!.data as Float32Array) };
  } catch (causa) {
    resultado = { fallo: String(causa) };
  }
  parentPort!.postMessage(resultado);
});
