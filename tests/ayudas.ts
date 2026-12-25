import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach } from "vitest";
import { crearApi, type Api } from "@/api/api";
import type { ErrorJson, OufitJson, OufitsJson, PrendaJson } from "@/api/contrato";
import { abrirCloset, type Closet, type OpcionesCloset } from "@/closet/closet";
import { estilistaVacio, type Estilista } from "@/closet/estilista";
import { etiquetadorVacio } from "@/closet/etiquetador";
import type { CambiosDeEtiquetas } from "@/closet/etiquetas";
import type { Foto } from "@/closet/foto";
import type { Fotografo } from "@/closet/fotografo";

export type { OufitJson, PrendaJson };

/** Devuelve la misma foto, para las pruebas que no tratan de la foto de catálogo. */
const fotografoSinCambios: Fotografo = { fotografiar: async (original) => original };

const cierres: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const cerrar of cierres.splice(0).reverse()) await cerrar();
});

export async function carpetaTemporal(): Promise<string> {
  const carpeta = await mkdtemp(join(tmpdir(), "oufit-"));
  cierres.push(() => rm(carpeta, { recursive: true, force: true }));
  return carpeta;
}

/** Levanta la API con base de datos y fotos reales en una carpeta temporal. */
export async function levantarApi(
  opciones: Partial<OpcionesCloset> = {},
): Promise<{ api: Api; carpeta: string; apagar: () => Promise<void> }> {
  const carpeta = opciones.carpeta ?? (await carpetaTemporal());
  const closet: Closet = abrirCloset({
    carpeta,
    duenoId: "dueno-de-prueba",
    fotografo: fotografoSinCambios,
    etiquetador: etiquetadorVacio,
    estilista: estilistaVacio,
    ...opciones,
  });
  let abierto = true;
  const apagar = async () => {
    if (!abierto) return;
    abierto = false;
    closet.cerrar();
  };
  cierres.push(apagar);
  return { api: crearApi(closet), carpeta, apagar };
}

export const pedir = (api: Api, ruta: string, init?: RequestInit) =>
  api(new Request(`http://oufit.local${ruta}`, init));

export function subir(api: Api, foto: Uint8Array<ArrayBuffer>, nombre = "prenda.jpg") {
  const cuerpo = new FormData();
  cuerpo.set("foto", new File([foto], nombre, { type: "image/jpeg" }));
  return pedir(api, "/api/prendas", { method: "POST", body: cuerpo });
}

export const corregir = (api: Api, id: string, cambios: unknown) =>
  pedir(api, `/api/prendas/${id}/etiquetas`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cambios),
  });

export const borrar = (api: Api, id: string) =>
  pedir(api, `/api/prendas/${id}`, { method: "DELETE" });

export const reprocesar = (api: Api, id: string) =>
  pedir(api, `/api/prendas/${id}/procesamiento`, { method: "POST" });

/** Las prendas que la API dice que se pueden completar. */
export const porCompletar = async (api: Api): Promise<string[]> =>
  (await listar(api)).filter((prenda) => prenda.sePuedeCompletar).map(({ id }) => id);

export const completar = (api: Api, prendas: unknown) =>
  pedir(api, "/api/etiquetas/por-completar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prendas }),
  });

export function reemplazar(api: Api, id: string, foto: Uint8Array<ArrayBuffer>) {
  const cuerpo = new FormData();
  cuerpo.set("foto", new File([foto], "otra.jpg", { type: "image/jpeg" }));
  return pedir(api, `/api/prendas/${id}/fotos/original`, { method: "PUT", body: cuerpo });
}

/** Los bytes de una foto, tal como los sirve la API. */
export const descargar = async (api: Api, ruta: string) =>
  new Uint8Array(await (await pedir(api, ruta)).arrayBuffer());

export async function listar(api: Api): Promise<PrendaJson[]> {
  return ((await (await pedir(api, "/api/prendas")).json()) as { prendas: PrendaJson[] }).prendas;
}

async function esperar(api: Api, id: string, que: string, llego: (prenda: PrendaJson) => boolean) {
  for (let i = 0; i < 200; i++) {
    const prenda = (await (await pedir(api, `/api/prendas/${id}`)).json()) as PrendaJson;
    if (llego(prenda)) return prenda;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`La prenda ${id} no llegó a: ${que}`);
}

export const esperarEstado = (api: Api, id: string, estado: PrendaJson["estado"]) =>
  esperar(api, id, estado, (prenda) => prenda.estado === estado);

/** Lista y sin nada pendiente: el Etiquetador ya respondió o falló. */
export const esperarSugerencias = (api: Api, id: string) =>
  esperar(api, id, "etiquetada", (prenda) => prenda.estado === "lista" && !prenda.etiquetando);

/** Una prenda lista, con las etiquetas que fijaría el dueño. Devuelve su identificador. */
export async function prendaCon(api: Api, etiquetas: CambiosDeEtiquetas): Promise<string> {
  const { id } = (await (await subir(api, await fotoJpg())).json()) as PrendaJson;
  await esperarSugerencias(api, id);
  if ((await corregir(api, id, etiquetas)).status !== 200) throw new Error("No se pudo etiquetar");
  return id;
}

/** `descartar` es el oufit sin guardar que el dueño acepta perder. */
export function subirInspo(api: Api, foto: Uint8Array<ArrayBuffer>, descartar?: string) {
  const cuerpo = new FormData();
  cuerpo.set("foto", new File([foto], "inspo.jpg", { type: "image/jpeg" }));
  const ruta = `/api/oufits${descartar === undefined ? "" : `?descartar=${descartar}`}`;
  return pedir(api, ruta, { method: "POST", body: cuerpo });
}

export const verOufits = async (api: Api) =>
  (await (await pedir(api, "/api/oufits")).json()) as OufitsJson;

export async function verOufit(api: Api, id: string): Promise<OufitJson> {
  const cuerpo = (await (await pedir(api, `/api/oufits/${id}`)).json()) as OufitJson | ErrorJson;
  if ("id" in cuerpo) return cuerpo;
  throw new Error(cuerpo.error);
}

/** Espera a que termine de recrearse, bien o mal. */
export async function esperarOufit(api: Api, id: string): Promise<OufitJson> {
  for (let i = 0; i < 200; i++) {
    const oufit = await verOufit(api, id);
    if (oufit.estado !== "recreando") return oufit;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`El oufit ${id} no terminó de recrearse`);
}

/** Sube una inspo y espera el resultado. */
export async function recrear(api: Api, descartar?: string): Promise<OufitJson> {
  const respuesta = await subirInspo(api, await fotoJpg(), descartar);
  if (respuesta.status !== 201) throw new Error("No se pudo subir la inspo");
  const { id } = (await respuesta.json()) as OufitJson;
  return esperarOufit(api, id);
}

/** Ve esas piezas en cualquier inspo. En `leidas` queda cada inspo que se le pidió leer. */
export function estilistaQueVe(piezas: Awaited<ReturnType<Estilista["describir"]>>) {
  const leidas: Foto[] = [];
  const estilista: Estilista = {
    impedimento: null,
    describir: async (inspo) => (leidas.push(inspo), piezas),
  };
  return { estilista, leidas };
}

/** Como `estilistaQueVe`, pero se detiene al leer la inspo hasta que se le diga. */
export function lecturaEnPausa(piezas: Awaited<ReturnType<Estilista["describir"]>>) {
  const inicio = Promise.withResolvers<void>();
  const pausa = Promise.withResolvers<void>();
  const { estilista, leidas } = estilistaQueVe(piezas);
  return {
    estilista: {
      ...estilista,
      describir: async (inspo: Foto) => {
        inicio.resolve();
        await pausa.promise;
        return estilista.describir(inspo);
      },
    },
    leidas, inicio: inicio.promise, seguir: pausa.resolve,
  };
}

/** Los archivos de inspos que hay en la computadora. */
export const inspos = (carpeta: string) => readdir(join(carpeta, "inspos"));

export const guardar = (api: Api, id: string) =>
  pedir(api, `/api/oufits/${id}/guardado`, { method: "PUT" });

export const borrarOufit = (api: Api, id: string) =>
  pedir(api, `/api/oufits/${id}`, { method: "DELETE" });

/** Solo lo borra si sigue sin guardar. */
export const descartar = (api: Api, id: string) =>
  pedir(api, `/api/oufits/${id}?solo=sin-guardar`, { method: "DELETE" });

export const reintentar = (api: Api, id: string) =>
  pedir(api, `/api/oufits/${id}/reintento`, { method: "POST" });

const ruta = (id: string, pieza: number) => `/api/oufits/${id}/piezas/${pieza}`;

/** Pone esa prenda en la pieza; con null, quita la que haya. */
export const cambiarPieza = (api: Api, id: string, pieza: number, prenda: unknown) =>
  pedir(api, ruta(id, pieza), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prenda }),
  });

export const verOpciones = (api: Api, id: string, pieza: number) =>
  pedir(api, `${ruta(id, pieza)}/opciones`);

/** Recrea una inspo y guarda el oufit que sale. */
export async function recrearYGuardar(api: Api): Promise<OufitJson> {
  const { id } = await recrear(api);
  const respuesta = await guardar(api, id);
  if (respuesta.status !== 200) throw new Error("No se pudo guardar el oufit");
  return (await respuesta.json()) as OufitJson;
}

const lienzo = (ancho: number, alto: number) =>
  sharp({ create: { width: ancho, height: alto, channels: 3, background: "#a33" } });

const bytes = (b: Buffer) => new Uint8Array(b);

export const fotoJpg = async () => bytes(await lienzo(40, 30).jpeg().toBuffer());
export const fotoPng = async () => bytes(await lienzo(40, 30).png().toBuffer());
export const fotoWebp = async () => bytes(await lienzo(40, 30).webp().toBuffer());
export const fotoGif = async () => bytes(await lienzo(40, 30).gif().toBuffer());
/** Como la guarda un celular en vertical: píxeles acostados y una marca de giro. */
export const fotoGirada = async () =>
  bytes(await lienzo(40, 30).withMetadata({ orientation: 6 }).jpeg().toBuffer());
