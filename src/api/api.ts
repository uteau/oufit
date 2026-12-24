import { PrendaOcupada, type Closet, type CualFoto, type Prenda } from "@/closet/closet";
import { EtiquetaNoAdmitida, leerCambios } from "@/closet/etiquetas";
import { leerFiltros } from "@/closet/filtros";
import { FotoNoAdmitida, reducir, TIPOS_DE_FOTO, type Foto } from "@/closet/foto";
import { MODELOS_GRATUITOS, type Impedimento } from "@/closet/gemini";
import {
  CambiosPorSustituir, OufitGuardado, OufitPorDescartar, OufitSinTerminar, PrendaNoAdmitida, SinEstilista,
  type Oufit,
} from "@/closet/oufits";
import { describirVista, diferenciaCon, loQueFalta } from "@/closet/redaccion";
import {
  MENSAJE_FORMATO, MENSAJE_PESO, PESO_MAXIMO,
  type ErrorJson, type ListaJson, type OpcionesJson, type OufitJson, type OufitsJson,
  type PorCompletarJson, type PrendaJson,
} from "./contrato";

/** Lo que el formulario añade alrededor de la foto. */
const MARGEN_DEL_FORMULARIO = 64 * 1024;

const NO_ESTA = "No encontramos esa prenda.";
const OUFIT_NO_ESTA = "No encontramos ese oufit.";

const SIGUE_IGUAL = "Tu clóset funciona igual mientras tanto.";

/** `error` es para quien intenta recrear; lo demás, para la sección. */
const IMPEDIMENTOS: Record<Impedimento, { titulo: string; texto: string; error: string }> = {
  sin_key: {
    titulo: "Falta una key de Gemini",
    texto: `Recrear una inspo la necesita. Es gratuita: créala en aistudio.google.com/apikey, escríbela en LLM_API_KEY, en el archivo .env de la computadora, y reinicia oufit. El README explica cada paso. ${SIGUE_IGUAL}`,
    error: "Recrear una inspo necesita una key de Gemini. El README explica cómo activarla.",
  },
  key_mal_copiada: {
    titulo: "La key de Gemini no sirve",
    texto: `Tiene caracteres que no son de una key. Cópiala otra vez en LLM_API_KEY, en el archivo .env de la computadora, y reinicia oufit. ${SIGUE_IGUAL}`,
    error: "La key de Gemini está mal copiada. Revisa LLM_API_KEY en el archivo .env de la computadora y reinicia oufit.",
  },
  modelo_no_admitido: {
    titulo: "El modelo de Gemini no sirve",
    texto: `LLM_MODELO, en el archivo .env de la computadora, debe estar vacío o ser uno de estos: ${MODELOS_GRATUITOS.join(", ")}. Cámbialo y reinicia oufit. ${SIGUE_IGUAL}`,
    error: "oufit no admite ese modelo de Gemini. Revisa LLM_MODELO en el archivo .env de la computadora y reinicia oufit.",
  },
};

export type Api = (peticion: Request) => Promise<Response>;

const OCUPADA = "Esta prenda ya se está procesando. Espera a que termine.";

const SIN_TERMINAR = "Este oufit aún no está listo para guardarlo.";
const SIN_TERMINAR_DE_CAMBIAR = "Este oufit aún no está listo para cambiarlo.";
const YA_GUARDADO = "Ese oufit ya está guardado. Bórralo desde tus oufits.";

const HAY_CAMBIOS =
  "Cambiaste prendas de este oufit a mano, y reintentar las sustituye. Pulsa otra vez para confirmarlo.";

const HAY_SIN_GUARDAR =
  "Tienes un oufit sin guardar. Guárdalo o descártalo antes de recrear otra inspo.";

/** `?descartar=<id>` al recrear una inspo: el oufit sin guardar que se acepta perder. */
const DESCARTAR = "descartar";

/** `?sustituir=cambios` al reintentar un oufit: acepta perder las prendas elegidas a mano. */
const SUSTITUIR = "sustituir";
const CAMBIOS = "cambios";

/** `?solo=sin-guardar` al borrar un oufit: no lo borra si ya se guardó. */
const SOLO = "solo";
const SIN_GUARDAR = "sin-guardar";

/** Parámetro que pide la foto reducida. */
const MINIATURA = "miniatura";

/** La versión hace que el navegador no muestre una foto vieja que guardó en su caché. */
const direccionDeFoto = (id: string, cual: CualFoto, version: string) =>
  `/api/prendas/${id}/fotos/${cual}${version && `?v=${version}`}`;

const enMiniatura = (direccion: string) =>
  `${direccion}${direccion.includes("?") ? "&" : "?"}${MINIATURA}=1`;

function aJson(prenda: Prenda): PrendaJson {
  const { id, versiones } = prenda;
  const original = direccionDeFoto(id, "original", versiones.original);
  const catalogo =
    versiones.catalogo === null ? null : direccionDeFoto(id, "catalogo", versiones.catalogo);
  return {
    id,
    creadaEn: prenda.creadaEn,
    estado: prenda.estado,
    error: prenda.error,
    fotos: { original, catalogo },
    miniaturas: { original: enMiniatura(original), catalogo: catalogo && enMiniatura(catalogo) },
    etiquetando: prenda.etiquetando,
    etiquetas: prenda.etiquetas,
    oufits: prenda.oufits,
  };
}

const HUECOS = { quitada: "Quitaste esta prenda", borrada: "Borraste esta prenda" };

const direccionDeInspo = (id: string) => `/api/oufits/${id}/inspo`;

const oufitAJson = ({
  id, creadoEn, estado, error, sinComparar, guardado, piezas, cambiadoAMano, fuera,
}: Oufit): OufitJson => ({
  id, creadoEn, estado, error, sinComparar, guardado, cambiadoAMano, fuera,
  inspo: direccionDeInspo(id),
  miniatura: enMiniatura(direccionDeInspo(id)),
  piezas: piezas.map(({ vista, prenda, hueco }) => ({
    vista,
    enLaInspo: describirVista(vista),
    prenda: prenda && aJson(prenda),
    diferencia: prenda && diferenciaCon(vista, prenda.etiquetas),
    hueco: hueco && {
      motivo: hueco,
      texto: hueco === "sin_parecidas" ? loQueFalta(vista) : HUECOS[hueco],
    },
  })),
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
  /** Responde con lo que `guardar` devuelve para la foto recibida, o explica qué falló. */
  async function recibirFoto(
    peticion: Request,
    estado: number,
    guardar: (bytes: Uint8Array<ArrayBuffer>) => Promise<PrendaJson | OufitJson | null>,
  ) {
    const formulario = await leerFormulario(peticion);
    if (formulario === "pesa demasiado") return error(413, MENSAJE_PESO);
    const foto = formulario?.get("foto");
    if (!(foto instanceof File)) return error(400, "Falta la foto. Elige una e inténtalo de nuevo.");
    if (foto.size > PESO_MAXIMO) return error(413, MENSAJE_PESO);

    try {
      const guardada = await guardar(new Uint8Array(await foto.arrayBuffer()));
      return guardada ? Response.json(guardada, { status: estado }) : error(404, NO_ESTA);
    } catch (causa) {
      if (!(causa instanceof FotoNoAdmitida)) throw causa;
      return error(415, MENSAJE_FORMATO);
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

  /** Responde sin esperar a que la prenda termine de procesarse. */
  function reprocesar(id: string) {
    const prenda = closet.reprocesar(id);
    return prenda ? Response.json(aJson(prenda), { status: 202 }) : error(404, NO_ESTA);
  }

  /** Solo las prendas que se anunciaron. Responde sin esperar a la IA. */
  async function completar(peticion: Request) {
    const datos = (await peticion.json().catch(() => null)) as { prendas?: unknown } | null;
    const ids = datos?.prendas;
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string"))
      return error(400, "Falta decir qué prendas completar. Inténtalo de nuevo.");
    return Response.json({ prendas: closet.completar(ids) } satisfies PorCompletarJson, {
      status: 202,
    });
  }

  async function borrar(id: string) {
    return (await closet.borrar(id)) ? new Response(null, { status: 204 }) : error(404, NO_ESTA);
  }

  const agregar = async (bytes: Uint8Array<ArrayBuffer>) => aJson(await closet.agregar(bytes));

  async function reemplazarFoto(id: string, bytes: Uint8Array<ArrayBuffer>) {
    const prenda = await closet.reemplazarFoto(id, bytes);
    return prenda && aJson(prenda);
  }

  function verOufits() {
    const { impedimento } = closet.oufits;
    const sinGuardar = closet.oufits.sinGuardar();
    return Response.json({
      impedimento: impedimento && {
        titulo: IMPEDIMENTOS[impedimento].titulo, texto: IMPEDIMENTOS[impedimento].texto,
      },
      sinGuardar: sinGuardar && oufitAJson(sinGuardar),
      guardados: closet.oufits.guardados().map(oufitAJson),
    } satisfies OufitsJson);
  }

  function consultarOufit(id: string) {
    const oufit = closet.oufits.consultar(id);
    return oufit ? Response.json(oufitAJson(oufit)) : error(404, OUFIT_NO_ESTA);
  }

  async function guardarOufit(id: string) {
    const oufit = await closet.oufits.guardar(id);
    return oufit ? Response.json(oufitAJson(oufit)) : error(404, OUFIT_NO_ESTA);
  }

  /** Responde sin esperar a que se recree. */
  async function reintentarOufit(id: string, sustituir: boolean) {
    const oufit = await closet.oufits.reintentar(id, sustituir);
    return oufit ? Response.json(oufitAJson(oufit), { status: 202 }) : error(404, OUFIT_NO_ESTA);
  }

  function verOpciones(id: string, posicion: number) {
    const opciones = closet.oufits.opciones(id, posicion);
    if (!opciones) return error(404, OUFIT_NO_ESTA);
    return Response.json({
      candidatas: opciones.candidatas.map(aJson),
      resto: opciones.resto.map(aJson),
    } satisfies OpcionesJson);
  }

  async function cambiarPieza(peticion: Request, id: string, posicion: number) {
    const datos = (await peticion.json().catch(() => null)) as { prenda?: unknown } | null;
    const prenda = datos?.prenda;
    if (prenda !== null && typeof prenda !== "string")
      return error(400, "Falta decir qué prenda va ahí. Inténtalo de nuevo.");
    try {
      const oufit = await closet.oufits.cambiarPieza(id, posicion, prenda);
      return oufit ? Response.json(oufitAJson(oufit)) : error(404, OUFIT_NO_ESTA);
    } catch (causa) {
      if (causa instanceof OufitSinTerminar) return error(409, SIN_TERMINAR_DE_CAMBIAR);
      if (causa instanceof PrendaNoAdmitida) return error(400, causa.message);
      throw causa;
    }
  }

  async function borrarOufit(id: string, soloSinGuardar: boolean) {
    const { oufits } = closet;
    const existia = await (soloSinGuardar ? oufits.descartar(id) : oufits.borrar(id));
    return existia ? new Response(null, { status: 204 }) : error(404, OUFIT_NO_ESTA);
  }

  async function servirFoto(guardada: Foto | null, enPequeno: boolean) {
    if (!guardada) return error(404, "No encontramos esa foto.");
    // Se reduce al pedirla, sin guardarla: sirve igual para las prendas antiguas y tarda poco.
    const foto = enPequeno ? await reducir(guardada) : guardada;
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
    const { pathname, searchParams } = new URL(peticion.url);
    const [api, recurso, id, parte, cual, ...resto] = pathname.split("/").slice(1);

    if (api === "api" && recurso === "prendas" && resto.length === 0) {
      if (!id && metodo === "POST") return recibirFoto(peticion, 201, agregar);
      if (!id && metodo === "GET") return listar(peticion);
      if (id && !parte && metodo === "GET") return consultar(id);
      if (id && !parte && metodo === "DELETE") return borrar(id);
      if (id && parte === "fotos" && metodo === "GET" && (cual === "original" || cual === "catalogo"))
        return servirFoto(await closet.foto(id, cual), searchParams.has(MINIATURA));
      if (id && parte === "fotos" && cual === "original" && metodo === "PUT")
        return recibirFoto(peticion, 202, (bytes) => reemplazarFoto(id, bytes));
      if (id && parte === "etiquetas" && !cual && metodo === "PATCH") return corregir(peticion, id);
      if (id && parte === "procesamiento" && !cual && metodo === "POST") return reprocesar(id);
    }
    if (api === "api" && recurso === "oufits" && cual === undefined) {
      if (!id && metodo === "GET") return verOufits();
      if (!id && metodo === "POST")
        return recibirFoto(peticion, 201, async (bytes) =>
          oufitAJson(await closet.oufits.recrear(bytes, searchParams.get(DESCARTAR))),
        );
      if (id && !parte && metodo === "GET") return consultarOufit(id);
      if (id && !parte && metodo === "DELETE")
        return borrarOufit(id, searchParams.get(SOLO) === SIN_GUARDAR);
      if (id && parte === "inspo" && metodo === "GET")
        return servirFoto(await closet.oufits.inspo(id), searchParams.has(MINIATURA));
      if (id && parte === "guardado" && metodo === "PUT") return guardarOufit(id);
      if (id && parte === "reintento" && metodo === "POST")
        return reintentarOufit(id, searchParams.get(SUSTITUIR) === CAMBIOS);
    }
    if (api === "api" && recurso === "oufits" && id && parte === "piezas" && /^\d+$/.test(cual ?? "")) {
      const posicion = Number(cual);
      if (resto.length === 0 && metodo === "PUT") return cambiarPieza(peticion, id, posicion);
      if (resto.length === 1 && resto[0] === "opciones" && metodo === "GET")
        return verOpciones(id, posicion);
    }
    if (api === "api" && recurso === "etiquetas" && id === "por-completar" && !parte) {
      if (metodo === "GET")
        return Response.json({ prendas: closet.porCompletar() } satisfies PorCompletarJson);
      if (metodo === "POST") return completar(peticion);
    }
    return error(404, "Esa dirección no existe.");
  }

  return async (peticion) => {
    try {
      return await atender(peticion);
    } catch (causa) {
      if (causa instanceof PrendaOcupada) return error(409, OCUPADA);
      if (causa instanceof OufitSinTerminar) return error(409, SIN_TERMINAR);
      if (causa instanceof CambiosPorSustituir) return error(409, HAY_CAMBIOS);
      if (causa instanceof OufitPorDescartar) return error(409, HAY_SIN_GUARDAR);
      if (causa instanceof OufitGuardado) return error(409, YA_GUARDADO);
      if (causa instanceof SinEstilista) return error(503, IMPEDIMENTOS[causa.impedimento].error);
      console.error("Fallo inesperado en la API", causa);
      return error(500, "Algo falló en oufit. Inténtalo de nuevo.");
    }
  };
}
