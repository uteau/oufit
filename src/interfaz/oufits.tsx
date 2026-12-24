"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, type MouseEvent, type RefObject } from "react";
import {
  MENSAJE_FORMATO, MENSAJE_PESO, PESO_MAXIMO, type OufitJson, type PiezaJson,
} from "@/api/contrato";
import { AccionesDelDetalle } from "./acciones-del-detalle";
import { BotonDeFoto } from "./boton-de-foto";
import { CambioDePieza } from "./cambio-de-pieza";
import {
  abrirOufit, cerrarOufit, direccionDeOufit, estaElOufitAbierto, useOufitAbierto,
} from "./oufit-abierto";
import { abrirPieza, cerrarPieza, estaLaPiezaAbierta, usePiezaAbierta } from "./pieza-abierta";
import { Recorte, useRecorte } from "./recorte";
import { conMayuscula, cuantasPiezas, cuantasPrendas, diaDe, nombreConClase } from "./textos";
import type { UsoDeDescarte } from "./use-descarte";
import { useDialogo } from "./use-dialogo";
import type { UsoDeOufits } from "./use-oufits";

interface PropsSeccion {
  oufits: UsoDeOufits;
  descarte: UsoDeDescarte;
}

/** Recrear una inspo y ver el oufit que sale o, si no hay ninguno por guardar, los guardados. */
export function SeccionOufits({ oufits: uso, descarte }: PropsSeccion) {
  const { oufits, subiendo, error, errorDeOufit, errorAlAbrir, avisar, reintentar, recrear } = uso;
  const oufit = oufits?.sinGuardar;
  const recorte = useRecorte();
  const guardados = oufits?.guardados ?? [];
  const idAbierto = useOufitAbierto();
  const abierto = guardados.find(({ id }) => id === idAbierto);
  const piezaAbierta = usePiezaAbierta();
  const titulo = useRef<HTMLHeadingElement>(null);
  const fallo = (id: string) => (errorDeOufit?.id === id ? errorDeOufit.mensaje : null);

  // La sección empieza arriba, aunque el clóset estuviera desplazado. También al llegar un oufit
  // y al guardarlo o descartarlo: el botón que tenía el foco ya no está, y pasa al título.
  const id = oufit?.id;
  const anterior = useRef<string>(undefined);
  useEffect(() => {
    window.scrollTo(0, 0);
    if (anterior.current && !id) titulo.current?.focus();
    anterior.current = id;
  }, [id]);

  function abrirCambio(oufitId: string, posicion: number) {
    // Un fallo anterior no es de este cambio.
    uso.olvidarFallos();
    abrirPieza(oufitId, posicion);
  }

  function elegir(foto: File) {
    if (foto.size > PESO_MAXIMO) return rechazar(MENSAJE_PESO);
    avisar(null);
    recorte.abrir(foto);
  }

  /** El aviso está junto a los botones para elegir foto, debajo del recorte. */
  function rechazar(mensaje: string) {
    avisar(mensaje);
    recorte.cerrar();
  }

  return (
    <>
      <main>
        {!oufits && !errorAlAbrir && <p role="status">Abriendo tus oufits…</p>}
        {!oufits && errorAlAbrir && (
          <section className="mensaje">
            <h2>No pudimos abrir tus oufits</h2>
            <p role="alert">{errorAlAbrir}</p>
            <button type="button" className="boton principal" onClick={reintentar}>
              Reintentar
            </button>
          </section>
        )}
        {oufit && <Oufit key={oufit.id} oufit={oufit} alTocar={(i) => abrirCambio(oufit.id, i)} />}
        {!oufit && guardados.length > 0 && <Guardados oufits={guardados} titulo={titulo} />}
        {oufits && !oufit && guardados.length === 0 && oufits.sePuedeRecrear && (
          <section className="mensaje">
            <h2 ref={titulo} tabIndex={-1}>
              Recrea una inspo
            </h2>
            <p>
              Sube la foto de un conjunto que te guste: oufit busca en tu clóset las prendas que más se
              le parecen.
            </p>
          </section>
        )}
        {oufits && !oufits.sePuedeRecrear && <FaltaLaKey />}
      </main>

      {oufit && (
        <footer className="barra">
          <p role="alert" className="error">
            {fallo(oufit.id)}
          </p>
          <div className="acciones">
            <button type="button" className="boton" onClick={descarte.preguntar}>
              Descartar
            </button>
            {oufit.estado === "listo" && (
              // Con "disabled" perdería el foco al pulsarlo con el teclado.
              <button
                type="button"
                className="boton principal"
                aria-disabled={uso.guardando}
                onClick={uso.guardando ? undefined : () => uso.guardar(oufit.id)}
              >
                Guardar
              </button>
            )}
          </div>
        </footer>
      )}
      {oufits && !oufits.sePuedeRecrear && error && (
        <footer className="barra">
          <p role="alert" className="error">
            {error}
          </p>
        </footer>
      )}
      {oufits?.sePuedeRecrear && (
        <footer className={oufit ? "barra al-final" : "barra"}>
          <p role="alert" className="error">
            {error}
          </p>
          <p role="status" className="subiendo">
            {subiendo && "Subiendo tu inspo…"}
          </p>
          <p className="nota aviso">
            Antes de enviar la foto a Google, podrás recortarla.
            {oufit && " Si subes otra inspo, este oufit se borra."}
          </p>
          <div className="acciones">
            <BotonDeFoto texto="Tomar foto" camara principal alElegir={elegir} inactivo={subiendo} />
            <BotonDeFoto texto="Elegir de la galería" alElegir={elegir} inactivo={subiendo} />
          </div>
        </footer>
      )}
      {recorte.foto && oufits?.sePuedeRecrear && (
        <Recorte
          foto={recorte.foto}
          alCerrar={recorte.cerrar}
          alElegirOtra={elegir}
          alNoAbrir={() => rechazar(MENSAJE_FORMATO)}
          alRecrear={recrear}
        />
      )}
      {descarte.preguntando && <PreguntaDeDescarte {...descarte} />}
      {abierto && (
        <OufitGuardado
          key={abierto.id}
          oufit={abierto}
          error={fallo(abierto.id)}
          alTocar={(i) => abrirCambio(abierto.id, i)}
          alBorrar={() => uso.borrar(abierto.id)}
        />
      )}
      {/* Después del oufit guardado: al recargar, se abre encima de él. */}
      {piezaAbierta && <PiezaAbierta {...piezaAbierta} uso={uso} error={fallo(piezaAbierta.oufit)} />}
    </>
  );
}

interface PropsPiezaAbierta {
  oufit: string;
  posicion: number;
  uso: UsoDeOufits;
  error: string | null;
}

/** La pieza que indica la dirección, si existe. */
function PiezaAbierta({ oufit: id, posicion, uso, error }: PropsPiezaAbierta) {
  const { oufits, guardando, cambiarPieza } = uso;
  const oufit = [oufits?.sinGuardar, ...(oufits?.guardados ?? [])].find((uno) => uno?.id === id);
  const pieza = oufit?.piezas[posicion];

  // El oufit se borró en otro dispositivo: sin esto, "atrás" cerraría algo que no se ve.
  const yaNoEsta = oufits !== null && !pieza;
  useEffect(() => {
    if (yaNoEsta) cerrarPieza();
  }, [yaNoEsta]);

  if (!pieza) return null;
  return (
    <CambioDePieza
      key={`${id}.${posicion}`}
      oufit={id}
      posicion={posicion}
      pieza={pieza}
      ocupado={guardando}
      error={error}
      alCambiar={async (prenda) => {
        const cambiada = await cambiarPieza(id, posicion, prenda);
        // Mientras se guardaba, el dueño pudo cerrar la hoja o abrir otra pieza.
        if (cambiada && estaLaPiezaAbierta(id, posicion)) cerrarPieza();
        return cambiada;
      }}
    />
  );
}

interface PropsGuardados {
  oufits: OufitJson[];
  titulo: RefObject<HTMLHeadingElement | null>;
}

function Guardados({ oufits, titulo }: PropsGuardados) {
  const parametros = useSearchParams();

  function abrir(evento: MouseEvent, id: string) {
    // Deja que el navegador abra otra pestaña si así se lo piden.
    if (evento.ctrlKey || evento.metaKey || evento.shiftKey) return;
    evento.preventDefault();
    abrirOufit(id);
  }

  return (
    <section className="guardados">
      <h2 ref={titulo} tabIndex={-1}>
        Tus oufits
      </h2>
      <ul className="cuadricula" role="list">
        {oufits.map((oufit) => (
          <li key={oufit.id} className="prenda">
            <a href={direccionDeOufit(oufit.id, parametros)} onClick={(e) => abrir(e, oufit.id)}>
              <span className="marco">
                <img
                  src={oufit.miniatura}
                  alt={`Oufit del ${diaDe(oufit.creadoEn)}`}
                  loading="lazy"
                  decoding="async"
                />
              </span>
              <span className="pie">
                {/* El texto de la foto ya lo dice. */}
                <span className="nombre" aria-hidden="true">
                  {conMayuscula(diaDe(oufit.creadoEn))}
                </span>
                <span>{cuantasPiezas(oufit)}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface PropsOufitGuardado {
  oufit: OufitJson;
  error: string | null;
  alTocar: (posicion: number) => void;
  /** Dice si el oufit ya no está. */
  alBorrar: () => Promise<boolean>;
}

function OufitGuardado({ oufit, error, alTocar, alBorrar }: PropsOufitGuardado) {
  const dialogo = useDialogo(cerrarOufit);
  return (
    <dialog {...dialogo} className="detalle" aria-label={`Oufit del ${diaDe(oufit.creadoEn)}`}>
      <div className="contenido-oufit">
        <Oufit oufit={oufit} alTocar={alTocar} />
      </div>
      <footer className="barra">
        <p role="alert" className="error">
          {error}
        </p>
        <AccionesDelDetalle
          pregunta="¿Borrar este oufit y su inspo? Tus prendas no se tocan. No se puede deshacer."
          volver="Volver a tus oufits"
          alVolver={cerrarOufit}
          alBorrar={async () => {
            const borrado = await alBorrar();
            // Mientras se borraba, el dueño pudo volver a la lista o abrir otro.
            if (borrado && estaElOufitAbierto(oufit.id)) cerrarOufit();
            return borrado;
          }}
        />
      </footer>
    </dialog>
  );
}

function PreguntaDeDescarte({ descartando, confirmar, cancelar }: UsoDeDescarte) {
  const dialogo = useDialogo(cancelar);
  return (
    <dialog {...dialogo} className="hoja" aria-labelledby="pregunta-descartar">
      <div className="barra">
        <p id="pregunta-descartar" className="pregunta">
          ¿Descartar este oufit?
        </p>
        <p className="nota">Se borra con su inspo. Tus prendas no se tocan.</p>
        <div className="acciones">
          <button
            type="button"
            className="boton"
            autoFocus
            disabled={descartando}
            onClick={cancelar}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="boton peligro"
            disabled={descartando}
            onClick={confirmar}
          >
            Sí, descartar
          </button>
        </div>
      </div>
    </dialog>
  );
}

function FaltaLaKey() {
  return (
    <section className="mensaje">
      <h2>Falta una key de Gemini</h2>
      <p>
        Recrear una inspo la necesita. Es gratuita: créala en aistudio.google.com/apikey, escríbela
        en LLM_API_KEY, en el archivo .env de la computadora, y reinicia oufit. El README explica
        cada paso. Tu clóset funciona igual sin ella.
      </p>
    </section>
  );
}

interface PropsOufit {
  oufit: OufitJson;
  /** Se tocó una pieza para cambiarla, por su lugar en el oufit. */
  alTocar: (posicion: number) => void;
}

function Oufit({ oufit, alTocar }: PropsOufit) {
  const { estado, error, inspo, piezas } = oufit;
  const titulo = useId();
  return (
    <article className="oufit" aria-labelledby={titulo}>
      <h2 id={titulo}>{estado === "listo" ? "Tu oufit" : "Tu inspo"}</h2>
      {/* Siempre está: así el lector de pantalla anuncia el cambio cuando termina. */}
      <p role="status">
        {estado === "recreando" && "Buscando en tu clóset… Puedes bloquear el celular mientras tanto."}
        {estado === "listo" && `${cuantasPiezas(oufit)}, con tu ropa`}
      </p>
      {error && <p className="error">{error}</p>}
      <img className="inspo" src={inspo} alt="La inspo" />
      {estado === "listo" && (
        // Sin viñetas, Safari deja de anunciarla como lista si no se dice el rol.
        <ul className="cuadricula" role="list">
          {piezas.map((pieza, i) => (
            <Pieza key={i} pieza={pieza} alTocar={() => alTocar(i)} />
          ))}
        </ul>
      )}
      <Fuera {...oufit.fuera} />
    </article>
  );
}

/** Una prenda o un hueco. Es el mismo botón en los dos casos: al cambiarla, el foco sigue ahí. */
function Pieza({ pieza, alTocar }: { pieza: PiezaJson; alTocar: () => void }) {
  const { prenda, diferencia, hueco, enLaInspo } = pieza;
  return (
    <li className={prenda ? "prenda" : "prenda hueco"}>
      <button type="button" onClick={alTocar}>
        <span className="marco">
          {prenda && (
            <img
              src={prenda.miniaturas.catalogo ?? prenda.miniaturas.original}
              alt={nombreConClase(prenda)}
            />
          )}
        </span>
        <span className="pie">
          {/* El texto de la foto ya lo dice. */}
          <span className="nombre" aria-hidden={prenda ? true : undefined}>
            {prenda ? nombreConClase(prenda) : hueco?.texto}
          </span>
          {diferencia && <span>{conMayuscula(diferencia)}</span>}
          {hueco && hueco.motivo !== "sin_parecidas" && <span>En la inspo: {enLaInspo}</span>}
          <span className="cambiar">{prenda ? "Cambiar" : "Elegir una"}</span>
        </span>
      </button>
    </li>
  );
}

/** Qué prendas no se tuvieron en cuenta, y qué hacer para que participen. */
function Fuera({ sinFoto, sinTipo }: OufitJson["fuera"]) {
  if (sinFoto + sinTipo === 0) return null;
  const razones = [
    sinTipo > 0 && `${sinTipo} sin tipo: elígelo en su detalle`,
    sinFoto > 0 && `${sinFoto} sin foto de catálogo`,
  ].filter(Boolean);
  return (
    <p className="fuera">
      {sinFoto + sinTipo === 1 ? "Quedó" : "Quedaron"} fuera de la búsqueda{" "}
      {cuantasPrendas(sinFoto + sinTipo)}: {razones.join("; ")}.
    </p>
  );
}
