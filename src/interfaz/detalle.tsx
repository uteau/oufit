"use client";

import { useState } from "react";
import type { PrendaJson } from "@/api/contrato";
import { CLASES } from "@/closet/etiquetas";
import { BotonDeFoto } from "./boton-de-foto";
import { Opciones } from "./opciones";
import { cerrarPrenda, estaAbierta, usePrendaAbierta } from "./prenda-abierta";
import { BUSCANDO_SUGERENCIAS, diaDeSubida, nombreDe } from "./textos";
import { useDialogo } from "./use-dialogo";
import { type CambioDeFoto, type Correccion, type UsoDelCloset } from "./use-closet";

/** El detalle de la prenda que indica la dirección, si existe. */
export function DetalleAbierto({ closet }: { closet: UsoDelCloset }) {
  const id = usePrendaAbierta();
  const prenda = closet.prendas?.find((p) => p.id === id);
  if (!prenda) return null;
  const { errorDePrenda } = closet;
  return (
    <Detalle
      key={prenda.id}
      prenda={prenda}
      error={errorDePrenda?.id === prenda.id ? errorDePrenda.mensaje : null}
      cambioDeFoto={closet.cambiosDeFoto[prenda.id]}
      alReprocesar={() => closet.reprocesar(prenda.id)}
      alReemplazar={(foto) => closet.reemplazarFoto(prenda.id, foto)}
      alCorregir={(correccion) => closet.corregir(prenda.id, correccion)}
      alBorrar={() => closet.borrar(prenda.id)}
    />
  );
}

interface PropsDetalle {
  prenda: PrendaJson;
  error: string | null;
  cambioDeFoto: CambioDeFoto | undefined;
  alReprocesar: () => void;
  alReemplazar: (foto: File) => void;
  alCorregir: (correccion: Correccion) => void;
  /** Dice si la prenda ya no está. */
  alBorrar: () => Promise<boolean>;
}

function Detalle({
  prenda, error, cambioDeFoto, alReprocesar, alReemplazar, alCorregir, alBorrar,
}: PropsDetalle) {
  const ocupada = cambioDeFoto !== undefined || prenda.estado === "procesando";
  const dialogo = useDialogo(cerrarPrenda);

  return (
    <dialog {...dialogo} className="detalle" aria-labelledby="titulo-detalle">
      <div className="contenido-detalle">
        <Fotos prenda={prenda} ocupada={ocupada} />
        <div className="datos-detalle">
          <h2 id="titulo-detalle">{nombreDe(prenda)}</h2>
          <p className="subida">Subida el {diaDeSubida(prenda)}</p>
          {ocupada && (
            <p role="status">
              {cambioDeFoto === "subiendo" ? "Subiendo tu foto…" : "Preparando la foto de catálogo…"}
            </p>
          )}
          {prenda.etiquetando && !ocupada && <p role="status">{BUSCANDO_SUGERENCIAS}</p>}
          {prenda.error && !ocupada && <p className="error">{prenda.error}</p>}
          <CambiarFoto
            conError={prenda.estado === "error"}
            ocupada={ocupada}
            alReprocesar={alReprocesar}
            alReemplazar={alReemplazar}
          />
          <Etiquetas prenda={prenda} alCorregir={alCorregir} />
        </div>
      </div>
      <footer className="barra">
        <p role="alert" className="error">
          {error}
        </p>
        <AccionesDelDetalle id={prenda.id} alBorrar={alBorrar} />
      </footer>
    </dialog>
  );
}

/** La foto en grande, con la original en una esquina; al tocarla, las dos lado a lado. */
function Fotos({ prenda, ocupada }: { prenda: PrendaJson; ocupada: boolean }) {
  // null hasta que el dueño compara: al volver, el foco regresa al botón que tocó.
  const [comparando, setComparando] = useState<boolean | null>(null);
  const { fotos, miniaturas } = prenda;
  const cual = fotos.catalogo ? "catalogo" : "original";

  if (!fotos.catalogo || !comparando)
    return (
      <div className="foto-detalle" data-ocupada={ocupada}>
        <FotoCompleta prenda={prenda} cual={cual} alt={nombreDe(prenda)} />
        {fotos.catalogo && (
          <button
            type="button"
            className="miniatura"
            aria-label="Antes: comparar con la foto original"
            autoFocus={comparando === false}
            onClick={() => setComparando(true)}
          >
            <img src={miniaturas.original} alt="" />
            <span>Antes</span>
          </button>
        )}
      </div>
    );

  return (
    <div className="foto-detalle comparacion" data-ocupada={ocupada}>
      <figure>
        <figcaption>Antes</figcaption>
        <FotoCompleta prenda={prenda} cual="original" alt="Antes: tu foto" />
      </figure>
      <figure>
        <figcaption>Después</figcaption>
        <FotoCompleta prenda={prenda} cual="catalogo" alt="Después: foto de catálogo" />
      </figure>
      <button type="button" className="boton" autoFocus onClick={() => setComparando(false)}>
        Ver en grande
      </button>
    </div>
  );
}

interface PropsFotoCompleta {
  prenda: PrendaJson;
  cual: "original" | "catalogo";
  alt: string;
}

/** Mientras llega la foto completa se ve su miniatura, que suele estar ya en el navegador. */
function FotoCompleta({ prenda: { fotos, miniaturas }, cual, alt }: PropsFotoCompleta) {
  return (
    <img
      src={fotos[cual] ?? undefined}
      alt={alt}
      style={{ backgroundImage: `url("${miniaturas[cual]}")` }}
    />
  );
}

interface PropsCambiarFoto extends Pick<PropsDetalle, "alReprocesar" | "alReemplazar"> {
  conError: boolean;
  ocupada: boolean;
}

function CambiarFoto({ conError, ocupada, alReprocesar, alReemplazar }: PropsCambiarFoto) {
  return (
    // Con un error, lo que toca es arreglar la foto: se muestra ya abierto.
    <details className="ayuda cambiar-foto" open={conError}>
      <summary>¿No te convence la foto?</summary>
      <p>Tus etiquetas se conservan. Si cambias la foto, la anterior se borra.</p>
      {/* Con "disabled" perdería el foco al pulsarlo con el teclado. */}
      <button
        type="button"
        className="boton"
        aria-disabled={ocupada}
        onClick={ocupada ? undefined : alReprocesar}
      >
        Volver a procesar
      </button>
      <div className="acciones">
        <BotonDeFoto texto="Tomar otra foto" camara inactivo={ocupada} alElegir={alReemplazar} />
        <BotonDeFoto texto="Elegir otra foto" inactivo={ocupada} alElegir={alReemplazar} />
      </div>
    </details>
  );
}

function AccionesDelDetalle({ id, alBorrar }: { id: string } & Pick<PropsDetalle, "alBorrar">) {
  const [paso, setPaso] = useState<"nada" | "confirmar" | "borrando" | "sin borrar">("nada");

  if (paso === "nada" || paso === "sin borrar")
    return (
      <div className="acciones">
        <button
          type="button"
          className="boton"
          // Vuelve a estar donde estaba el botón que se tocó para no borrar.
          autoFocus={paso === "sin borrar"}
          onClick={() => setPaso("confirmar")}
        >
          Borrar
        </button>
        <button type="button" className="boton principal" onClick={cerrarPrenda}>
          Volver al clóset
        </button>
      </div>
    );

  async function borrar() {
    setPaso("borrando");
    if (!(await alBorrar())) return setPaso("sin borrar");
    // Mientras se borraba, el dueño pudo volver al clóset o abrir otra prenda.
    if (estaAbierta(id)) cerrarPrenda();
  }

  return (
    <div role="group" aria-labelledby="pregunta-borrar">
      <p id="pregunta-borrar" className="pregunta">
        ¿Borrar esta prenda y todas sus fotos? No se puede deshacer.
      </p>
      <div className="acciones">
        {/* Tiene el foco y ocupa el lugar de "Borrar": un doble toque o Enter no borra nada. */}
        <button
          type="button"
          className="boton"
          autoFocus
          disabled={paso === "borrando"}
          onClick={() => setPaso("sin borrar")}
        >
          Cancelar
        </button>
        <button
          type="button"
          className="boton peligro"
          disabled={paso === "borrando"}
          onClick={borrar}
        >
          Sí, borrar
        </button>
      </div>
    </div>
  );
}

function Etiquetas({ prenda, alCorregir }: Pick<PropsDetalle, "prenda" | "alCorregir">) {
  const { tipo, clase, color, estampado, estilo, temporadas } = prenda.etiquetas;
  const elegidas = temporadas?.valor ?? [];
  return (
    <div className="etiquetas">
      <Opciones
        campo="tipo"
        sugeridos={tipo?.origen === "ia"}
        elegidos={tipo ? [tipo.valor] : []}
        alElegir={(valor) => alCorregir({ tipo: valor })}
      />
      <Opciones
        campo="clase"
        valores={tipo ? CLASES[tipo.valor] : []}
        siNoHay="Elige primero el tipo."
        sugeridos={clase?.origen === "ia"}
        elegidos={clase ? [clase.valor] : []}
        alElegir={(valor) => alCorregir({ clase: valor })}
      />
      <Opciones
        campo="color"
        titulo="Color principal"
        sugeridos={color?.origen === "ia"}
        elegidos={color ? [color.valor] : []}
        alElegir={(valor) => alCorregir({ color: valor })}
      />
      <Opciones
        campo="estampado"
        sugeridos={estampado?.origen === "ia"}
        elegidos={estampado ? [estampado.valor] : []}
        alElegir={(valor) => alCorregir({ estampado: valor })}
      />
      <Opciones
        campo="estilo"
        sugeridos={estilo?.origen === "ia"}
        elegidos={estilo ? [estilo.valor] : []}
        alElegir={(valor) => alCorregir({ estilo: valor })}
      />
      <Opciones
        campo="temporadas"
        nota="una o varias"
        varios
        sugeridos={temporadas?.origen === "ia"}
        elegidos={elegidas}
        alElegir={(valor) => {
          const quitar = elegidas.includes(valor);
          alCorregir(({ temporadas: actuales }) => {
            const otras = (actuales?.valor ?? []).filter((otra) => otra !== valor);
            return { temporadas: quitar ? otras : [...otras, valor] };
          });
        }}
      />
    </div>
  );
}
