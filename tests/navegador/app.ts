import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export { expect } from "@playwright/test";

/** "Abrigo" y "Vestido" son tipo y también clase: hay que decir de qué grupo es la opción. */
export const opcion = (donde: Locator, grupo: string, nombre: string) =>
  donde.getByRole("group", { name: grupo }).getByLabel(nombre, { exact: true });

/** Espera a que se abra: el clóset tiene un botón de foto con el mismo nombre, y se la quedaría. */
export async function irAOufits(page: Page) {
  const enlace = page.getByRole("link", { name: "Oufits" });
  await enlace.click();
  await expect(enlace).toHaveAttribute("aria-current", "page");
}

export interface App {
  url: string;
  reiniciar: () => Promise<void>;
  apagar: () => Promise<void>;
}

async function puertoLibre(): Promise<number> {
  const servidor = createServer().listen(0);
  await once(servidor, "listening");
  const { port } = servidor.address() as AddressInfo;
  servidor.close();
  await once(servidor, "close");
  return port;
}

/** Cada prueba enciende la app compilada, con su propio puerto y una carpeta de datos temporal. */
export const test = base.extend<{
  app: App;
  etiquetador: "ninguno" | "simulado" | "simulado-lento";
  estilista: "ninguno" | "simulado" | "simulado-inestable";
}>({
  etiquetador: ["ninguno", { option: true }],
  estilista: ["ninguno", { option: true }],
  app: async ({ etiquetador, estilista }, usar) => {
    const carpeta = await mkdtemp(join(tmpdir(), "oufit-navegador-"));
    const puerto = await puertoLibre();
    const url = `http://localhost:${puerto}`;
    let proceso: ChildProcess | null = null;

    async function encender() {
      proceso = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", String(puerto)], {
        env: {
          ...process.env,
          OUFIT_DATOS: carpeta,
          OUFIT_FOTOGRAFO: "simulado",
          OUFIT_COMPILACION: ".next-pruebas",
          OUFIT_ETIQUETADOR: etiquetador,
          OUFIT_ESTILISTA: estilista,
          // Vacía y no ausente: si faltara, Next.js cargaría la del dueño desde .env.
          LLM_API_KEY: "",
        },
        stdio: "ignore",
      });
      for (let i = 0; i < 100; i++) {
        if (await fetch(url).then((r) => r.ok, () => false)) return;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error("La app no encendió");
    }
    async function apagar() {
      if (!proceso) return;
      const salida = once(proceso, "exit");
      proceso.kill();
      await salida;
      proceso = null;
    }

    try {
      await encender();
      await usar({ url, apagar, reiniciar: async () => (await apagar(), encender()) });
    } finally {
      await apagar();
      await rm(carpeta, { recursive: true, force: true });
    }
  },
});
