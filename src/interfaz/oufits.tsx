"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useId, useRef, type MouseEvent, type RefObject } from "react";
import type { OufitJson, OufitsJson, PiezaJson } from "@/api/contrato";
import { AccionesDelDetalle } from "./acciones-del-detalle";
import { BotonDeFoto } from "./boton-de-foto";
import { CambioDePieza } from "./cambio-de-pieza";
import { Collage } from "./collage";
import { numeroDe } from "./acomodar";
import { pideOtraPestana } from "./direccion";
import {
  abrirOufit, cerrarOufit, direccionDeOufit, estaElOufitAbierto, useOufitAbierto,
} from "./oufit-abierto";
import { crecerDesdeElOrigen, recordarOrigen } from "./movimiento";
import { abrirPieza, cerrarPieza, estaLaPiezaAbierta, usePiezaAbierta } from "./pieza-abierta";
import { Recorte } from "./recorte";
import { BUSCANDO_EN_TU_CLOSET, conMayuscula, cuantasPiezas, cuantasPrendas, diaDe, nombreConClase } from "./textos";
import type { UsoDeDescarte } from "./use-descarte";
import { useDialogo } from "./use-dialogo";
import { todosLosOufits, type UsoDeOufits } from "./use-oufits";
import type { UsoDeRecreacion } from "./use-recreacion";

interface PropsSeccion {
  oufits: UsoDeOufits;
  recreacion: UsoDeRecreacion;
  descarte: UsoDeDescarte;
}

/** Recrear una inspo y ver el oufit que sale o, si no hay ninguno por guardar, los guardados. */
export function SeccionOufits({ oufits: uso, recreacion, descarte }: PropsSeccion) {
  const { oufits, subiendo, error, errorDeOufit, errorAlAbrir, reintentar } = uso;
  const oufit = oufits?.sinGuardar;
  const sePuedeRecrear = oufits?.impedimento === null;
  // Las dos preguntas son por el mismo oufit: mientras se descarta o se guarda, ninguna responde.
  const ocupado = descarte.descartando || uso.guardando;
  const guardados = oufits?.guardados ?? [];
  const idAbierto = useOufitAbierto();
  const abierto = guardados.find(({ id }) => id === idAbierto);
  const piezaAbierta = usePiezaAbierta();
  const titulo = useRef<HTMLHeadingElement>(null);
  const fallo = (id: string) => (errorDeOufit?.id === id ? errorDeOufit.mensaje : null);

  // La sección empieza arriba, aunque el clóset estuviera desplazado. También al llegar un oufit
  // y al guardarlo o descartarlo: el botón que tenía el foco ya no está, y pasa al título.
  const id = oufit?.id ?? null;
  const cargada = oufits !== null;
  const recortando = recreacion.foto !== null;
  const anterior = useRef<string | null>(undefined);
  useEffect(() => {
    // Con el recorte encima no se puede enfocar nada de aquí: se espera a que se cierre.
    if (!cargada || recortando || anterior.current === id) return;
    window.scrollTo(0, 0);
    // Al abrir la sección, el foco se queda donde estaba.
    if (anterior.current !== undefined) titulo.current?.focus();
    anterior.current = id;
  }, [id, cargada, recortando]);

  // Se borró en otro dispositivo: sin esto, "atrás" cerraría algo que no se ve. Si tenía una pieza
  // abierta encima, primero se cierra esa.
  const sobra = cargada && !abierto && !piezaAbierta ? idAbierto : null;
  useEffect(() => {
    if (sobra !== null && estaElOufitAbierto(sobra)) cerrarOufit();
  }, [sobra]);

  const reintento = (oufitId: string) =>
    sePuedeRecrear
      ? {
          ocupado: uso.guardando,
          alReintentar: () => void uso.recrearDeNuevo(oufitId),
        }
      : null;

  function abrirGuardado(oufitId: string) {
    // Un fallo de la última vez que se vio ya no viene al caso.
    uso.olvidarFallos();
    abrirOufit(oufitId);
  }

  function abrirCambio(oufitId: string, posicion: number) {
    // Un fallo anterior no es de este cambio.
    uso.olvidarFallos();
    abrirPieza(oufitId, posicion);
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
        {oufit && (
          <Oufit
            key={oufit.id}
            oufit={oufit}
            titulo={titulo}
            reintento={reintento(oufit.id)}
            alTocar={(i) => abrirCambio(oufit.id, i)}
          />
        )}
        {!oufit && guardados.length > 0 && (
          <Guardados oufits={guardados} titulo={titulo} alAbrir={abrirGuardado} />
        )}
        {sePuedeRecrear && !oufit && guardados.length === 0 && (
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
        {oufits?.impedimento && <Impedimento {...oufits.impedimento} />}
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
      {oufits?.impedimento && error && (
        <footer className="barra">
          <p role="alert" className="error">
            {error}
          </p>
        </footer>
      )}
      {sePuedeRecrear && (
        <footer className={oufit ? "barra al-final" : "barra"}>
          <p role="alert" className="error">
            {error}
          </p>
          <p role="status" className="subiendo">
            {subiendo && "Subiendo tu inspo…"}
          </p>
          <p className="nota aviso">
            Antes de enviar la foto a Google, podrás recortarla.
          </p>
          <div className="acciones">
            <BotonDeFoto texto="Tomar foto" camara principal alElegir={recreacion.elegir} inactivo={subiendo} />
            <BotonDeFoto texto="Elegir de la galería" alElegir={recreacion.elegir} inactivo={subiendo} />
          </div>
        </footer>
      )}
      {recreacion.foto && sePuedeRecrear && (
        <Recorte
          foto={recreacion.foto}
          alCerrar={recreacion.cerrar}
          alElegirOtra={recreacion.elegir}
          alNoAbrir={recreacion.rechazarFormato}
          alRecrear={recreacion.recrear}
          recortando={recreacion.recortando}
          falloAlRecortar={recreacion.falloAlRecortar}
          subiendo={subiendo}
          error={error ?? (oufit ? fallo(oufit.id) : null)}
        />
      )}
      {recreacion.preguntando && (
        <PreguntaDeDescarte
          porOtraInspo
          ocupado={ocupado}
          alConfirmar={recreacion.descartarYRecrear}
          alGuardar={recreacion.sePuedeGuardar ? recreacion.guardarYRecrear : undefined}
          alCancelar={recreacion.volverAlRecorte}
        />
      )}
      {descarte.preguntando && (
        <PreguntaDeDescarte
          ocupado={ocupado}
          alConfirmar={descarte.confirmar}
          alCancelar={descarte.cancelar}
        />
      )}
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
  const oufit = oufits && todosLosOufits(oufits).find((uno) => uno.id === id);
  const pieza = oufit?.piezas[posicion];

  // El oufit se borró en otro dispositivo: sin esto, "atrás" cerraría algo que no se ve.
  const yaNoEsta = oufits !== null && !pieza;
  useEffect(() => {
    if (yaNoEsta && estaLaPiezaAbierta(id, posicion)) cerrarPieza();
  }, [yaNoEsta, id, posicion]);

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
  alAbrir: (id: string) => void;
}

function Guardados({ oufits, titulo, alAbrir }: PropsGuardados) {
  const parametros = useSearchParams();

  function abrir(evento: MouseEvent, id: string) {
    if (pideOtraPestana(evento)) return;
    evento.preventDefault();
    recordarOrigen(evento.currentTarget.querySelector("img"));
    alAbrir(id);
  }

  return (
    <section className="guardados">
      <h2 ref={titulo} tabIndex={-1}>
        Tus oufits
      </h2>
      <Collage
        semilla={1}
        cosas={oufits.map((oufit) => ({
          clave: oufit.id,
          contenido: (
            <a href={direccionDeOufit(oufit.id, parametros)} onClick={(e) => abrir(e, oufit.id)}>
              <span className="marco">
                <img
                  src={oufit.miniatura}
                  alt={`Oufit del ${diaDe(oufit.creadoEn)}`}
                  loading="lazy"
                  decoding="async"
                />
              </span>
              <span className={oufit.estado === "listo" ? "solo-lector" : "estado"}>
                {oufit.estado === "listo" ? cuantasPiezas(oufit) : BUSCANDO_EN_TU_CLOSET}
              </span>
            </a>
          ),
        }))}
      />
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
  const titulo = useRef<HTMLHeadingElement>(null);
  const contenido = useRef<HTMLDivElement>(null);
  // Después de abrir el diálogo: antes, la inspo no tiene medidas.
  useLayoutEffect(() => crecerDesdeElOrigen(contenido.current!.querySelector("img")!), []);

  return (
    <dialog {...dialogo} className="detalle" aria-label={`Oufit del ${diaDe(oufit.creadoEn)}`}>
      <div className="contenido-oufit" ref={contenido}>
        <Oufit oufit={oufit} titulo={titulo} reintento={null} alTocar={alTocar} />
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

interface PropsPregunta {
  /** Si es porque otra inspo lo sustituiría. */
  porOtraInspo?: boolean;
  ocupado: boolean;
  alConfirmar: () => Promise<void>;
  /** Lo guarda en vez de perderlo, y sigue con la otra inspo. Sin ella, no se ofrece. */
  alGuardar?: () => Promise<void>;
  alCancelar: () => void;
}

function PreguntaDeDescarte({
  porOtraInspo, ocupado, alConfirmar, alGuardar, alCancelar,
}: PropsPregunta) {
  const dialogo = useDialogo(alCancelar);
  const botonCancelar = useRef<HTMLButtonElement>(null);
  // Al abrirse, el diálogo enfoca su primer botón. Aquí un Enter de más no debe hacer nada.
  useLayoutEffect(() => botonCancelar.current?.focus(), []);
  return (
    <dialog {...dialogo} className="hoja" aria-labelledby="pregunta-descartar">
      <div className="barra">
        <p id="pregunta-descartar" className="pregunta">
          ¿Descartar este oufit?
        </p>
        <p className="nota">
          {porOtraInspo && "Tienes uno sin guardar, y recrear otra inspo lo sustituye. "}
          Se borra con su inspo. Tus prendas no se tocan.
        </p>
        {/* Encima de los otros: si aparece al terminar de recrearse, no los mueve bajo el dedo. */}
        {alGuardar && (
          <div className="acciones guardar-antes">
            <button
              type="button"
              className="boton principal"
              disabled={ocupado}
              onClick={() => void alGuardar()}
            >
              Guardar y recrear
            </button>
          </div>
        )}
        <div className="acciones">
          <button
            ref={botonCancelar}
            type="button"
            className="boton"
            disabled={ocupado}
            onClick={alCancelar}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="boton peligro"
            disabled={ocupado}
            onClick={() => void alConfirmar()}
          >
            Sí, descartar
          </button>
        </div>
      </div>
    </dialog>
  );
}

function Impedimento({ titulo, texto }: NonNullable<OufitsJson["impedimento"]>) {
  return (
    <section className="mensaje">
      <h2>{titulo}</h2>
      <p>{texto}</p>
    </section>
  );
}

interface Reintento {
  /** Si hay algo guardándose: se espera a que termine. */
  ocupado: boolean;
  alReintentar: () => void;
}

interface PropsOufit {
  oufit: OufitJson;
  titulo: RefObject<HTMLHeadingElement | null>;
  /** Null si no se puede, o si ya se guardó: los guardados están terminados. */
  reintento: Reintento | null;
  /** Se tocó una pieza para cambiarla, por su lugar en el oufit. */
  alTocar: (posicion: number) => void;
}

function Oufit({ oufit, titulo, reintento, alTocar }: PropsOufit) {
  const { estado, error, inspo, piezas } = oufit;
  const idTitulo = useId();
  // Al reintentar, el botón que tenía el foco desaparece: pasa al título.
  const reintentando = useRef(false);
  useEffect(() => {
    if (estado === "recreando" && reintentando.current) titulo.current?.focus();
    reintentando.current = false;
  }, [estado, titulo]);

  return (
    <article className="oufit" aria-labelledby={idTitulo}>
      <h2 id={idTitulo} ref={titulo} tabIndex={-1}>
        {estado === "listo" ? "Tu oufit" : "Tu inspo"}
      </h2>
      {/* Siempre está: así el lector de pantalla anuncia el cambio cuando termina. */}
      <div role="status">
        {estado === "recreando" && (
          <p>{BUSCANDO_EN_TU_CLOSET} Puedes bloquear el celular mientras tanto.</p>
        )}
        {estado === "listo" && <p>{cuantasPiezas(oufit)}, con tu ropa</p>}
        {error && <p className="error">{error}</p>}
      </div>
      {reintento && error && (
        // Con "disabled" perdería el foco al pulsarlo con el teclado.
        <button
          type="button"
          className="boton reintentar"
          aria-disabled={reintento.ocupado}
          onClick={() => {
            if (reintento.ocupado) return;
            reintentando.current = true;
            reintento.alReintentar();
          }}
        >
          Reintentar
        </button>
      )}
      <Collage
        semilla={numeroDe(oufit.id)}
        portada={
          // Mientras llega la inspo completa se ve su miniatura, que suele estar ya en el navegador.
          <img className="inspo" src={inspo} alt="La inspo" style={{ backgroundImage: `url("${oufit.miniatura}")` }} />
        }
        cosas={(estado === "listo" ? piezas : []).map((pieza, i) => ({
          clave: String(i),
          contenido: <Pieza pieza={pieza} alTocar={() => alTocar(i)} />,
        }))}
      />
      <Fuera {...oufit.fuera} />
    </article>
  );
}

/** Una prenda o un hueco. Es el mismo botón en los dos casos: al cambiarla, el foco sigue ahí. */
function Pieza({ pieza, alTocar }: { pieza: PiezaJson; alTocar: () => void }) {
  const { prenda, diferencia, hueco, enLaInspo } = pieza;
  return (
    <button type="button" className={prenda ? undefined : "hueco"} onClick={alTocar}>
      <span className="marco">
        {prenda && (
          <img
            src={prenda.miniaturas.catalogo ?? prenda.miniaturas.original}
            alt={nombreConClase(prenda)}
          />
        )}
      </span>
      {diferencia && <span className="estado">{conMayuscula(diferencia)}</span>}
      {hueco && (
        <span className="falta">
          <span>{hueco.texto}</span>
          {hueco.motivo !== "sin_parecidas" && <span>En la inspo: {enLaInspo}</span>}
        </span>
      )}
      <span className="solo-lector">{prenda ? "Cambiar" : "Elegir una"}</span>
      <svg className="accion" viewBox="0 0 24 24" aria-hidden="true">
        <path d={prenda ? "M7 7h11l-3-3M17 17H6l3 3" : "M12 5v14M5 12h14"} />
      </svg>
    </button>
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
