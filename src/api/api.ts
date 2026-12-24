import type { Closet, CualFoto, Prenda } from "@/closet/closet";
import { EtiquetaNoAdmitida, leerCambios } from "@/closet/etiquetas";
import { leerFiltros } from "@/closet/filtros";
import { FotoNoAdmitida, TIPOS_DE_FOTO } from "@/closet/foto";
import { MENSAJE_PESO, PESO_MAXIMO, type ErrorJson, type ListaJson, type PrendaJson } from "./contrato";

/** Lo que el formulario añade alrededor de la foto. */
const MARGEN_DEL_FORMULARIO = 64 * 1024;

const NO_ESTA = "No encontramos esa prenda.";

export type Api = (peticion: Request) => Promise<Response>;

const aJson = (prenda: Prenda): PrendaJson => ({
  id: prenda.id,
  creadaEn: prenda.creadaEn,
  estado: prenda.estado,
  error: prenda.error,
  fotos: {
    original: `/api/prendas/${prenda.id}/fotos/original`,
    catalogo: prenda.tieneCatalogo ? `/api/prendas/${prenda.id}/fotos/catalogo` : null,
  },
  etiquetas: prenda.etiquetas,
});

const error = (estado: number, mensaje: string) =>
  Response.json({ error: mensaje } satisfies ErrorJson, { status: estado });

/** Lee el formulario sin pasar del máximo, aunque la petición no anuncie su tamaño. */
async function leerFormulario(peticion: Request): Promise<FormData | "pesa demasiado" | null> {
  const limite = PESO_MAXIMO + MARGEN_DEL_FORMULARIO;
  if (Number(peticion.headers.get("content-length")) > limite) return "pesa demasiado";
  if (!peticion.body) return null;

  let leidos = 0;
  const contador = new TransformStream<Uint8Array, Uint8Array>({
    transform(trozo, control) {
      leidos += trozo.byteLength;
      if (leidos > limite) control.error(new Error("La subida pasa del máximo"));
      else control.enqueue(trozo);
    },
  });
  try {
    const tipo = peticion.headers.get("content-type") ?? "";
    return await new Response(peticion.body.pipeThrough(contador), {
      headers: { "Content-Type": tipo },
    }).formData();
  } catch {
    return leidos > limite ? "pesa demasiado" : null;
  }
}

/** La API HTTP de oufit sobre un clóset. No depende de Next.js. */
export function crearApi(closet: Closet): Api {
  async function subir(peticion: Request) {
    const formulario = await leerFormulario(peticion);
    if (formulario === "pesa demasiado") return error(413, MENSAJE_PESO);
    const foto = formulario?.get("foto");
    if (!(foto instanceof File)) return error(400, "Falta la foto. Elige una e inténtalo de nuevo.");
    if (foto.size > PESO_MAXIMO) return error(413, MENSAJE_PESO);

    try {
      const prenda = await closet.agregar(new Uint8Array(await foto.arrayBuffer()));
      return Response.json(aJson(prenda), { status: 201 });
    } catch (causa) {
      if (!(causa instanceof FotoNoAdmitida)) throw causa;
      return error(
        415,
        "Ese archivo no es una foto que podamos usar. Prueba con una en JPG, PNG o WebP.",
      );
    }
  }

  function listar(peticion: Request) {
    try {
      const filtros = leerFiltros(new URL(peticion.url).searchParams);
      return Response.json({ prendas: closet.listar(filtros).map(aJson) } satisfies ListaJson);
    } catch (causa) {
      if (!(causa instanceof EtiquetaNoAdmitida)) throw causa;
      return error(400, causa.message);
    }
  }

  function consultar(id: string) {
    const prenda = closet.consultar(id);
    return prenda ? Response.json(aJson(prenda)) : error(404, NO_ESTA);
  }

  async function corregir(peticion: Request, id: string) {
    try {
      // Un cuerpo que no es JSON se rechaza igual que uno que no describe etiquetas.
      const cambios = leerCambios(await peticion.json().catch(() => null));
      const prenda = closet.corregir(id, cambios);
      return prenda ? Response.json(aJson(prenda)) : error(404, NO_ESTA);
    } catch (causa) {
      if (!(causa instanceof EtiquetaNoAdmitida)) throw causa;
      return error(400, causa.message);
    }
  }

  async function borrar(id: string) {
    return (await closet.borrar(id)) ? new Response(null, { status: 204 }) : error(404, NO_ESTA);
  }

  async function servirFoto(id: string, cual: CualFoto) {
    const foto = await closet.foto(id, cual);
    if (!foto) return error(404, "No encontramos esa foto.");
    return new Response(foto.bytes, {
      headers: {
        "Content-Type": TIPOS_DE_FOTO[foto.formato],
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  async function atender(peticion: Request): Promise<Response> {
    const { method: metodo } = peticion;
    const [api, recurso, id, parte, cual, ...resto] = new URL(peticion.url).pathname
      .split("/")
      .slice(1);

    if (api === "api" && recurso === "prendas" && resto.length === 0) {
      if (!id && metodo === "POST") return subir(peticion);
      if (!id && metodo === "GET") return listar(peticion);
      if (id && !parte && metodo === "GET") return consultar(id);
      if (id && !parte && metodo === "DELETE") return borrar(id);
      if (id && parte === "fotos" && metodo === "GET" && (cual === "original" || cual === "catalogo"))
        return servirFoto(id, cual);
      if (id && parte === "etiquetas" && !cual && metodo === "PATCH") return corregir(peticion, id);
    }
    return error(404, "Esa dirección no existe.");
  }

  return async (peticion) => {
    try {
      return await atender(peticion);
    } catch (causa) {
      console.error("Fallo inesperado en la API", causa);
      return error(500, "Algo falló en oufit. Inténtalo de nuevo.");
    }
  };
}
