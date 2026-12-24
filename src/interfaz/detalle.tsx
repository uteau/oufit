"use client";

import { useLayoutEffect, useRef, useState, type SyntheticEvent } from "react";
import type { PrendaJson } from "@/api/contrato";
import { admiteVarios, VALORES, type Campo, type ValorDe } from "@/closet/etiquetas";
import { BotonDeFoto } from "./boton-de-foto";
import { cerrarPrenda, estaAbierta, usePrendaAbierta } from "./prenda-abierta";
import { conMayuscula, diaDeSubida, nombreDe } from "./textos";
import { fotoDe, type CambioDeFoto, type Correccion, type UsoDelCloset } from "./use-closet";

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
  const dialogo = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const abierto = dialogo.current!;
    abierto.showModal();
    // Cerrarlo antes de quitarlo devuelve el foco a la prenda en la cuadrícula.
    return () => abierto.close();
  }, []);

  // Escape o el gesto "atrás": el detalle se va cuando cambia la dirección, no antes.
  // Si se ocultara ya, un toque inmediato en la misma prenda la dejaría abierta pero invisible.
  function alCancelar(evento: SyntheticEvent) {
    evento.preventDefault();
    cerrarPrenda();
  }

  // Algunos navegadores lo cierran sin dejar cancelar.
  function alCerrarse() {
    if (dialogo.current && !dialogo.current.open) cerrarPrenda();
  }

  return (
    <dialog
      ref={dialogo}
      className="detalle"
      aria-labelledby="titulo-detalle"
      onCancel={alCancelar}
      onClose={alCerrarse}
    >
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
  const [comparando, setComparando] = useState(false);
  const { original, catalogo } = prenda.fotos;

  if (!catalogo || !comparando)
    return (
      <div className="foto-detalle" data-ocupada={ocupada}>
        <img src={fotoDe(prenda)} alt={nombreDe(prenda)} />
        {catalogo && (
          <button
            type="button"
            className="miniatura"
            aria-label="Comparar con la foto original"
            onClick={() => setComparando(true)}
          >
            <img src={original} alt="" />
            <span>Antes</span>
          </button>
        )}
      </div>
    );

  return (
    <div className="foto-detalle comparacion" data-ocupada={ocupada}>
      <figure>
        <figcaption>Antes</figcaption>
        <img src={original} alt="Antes: tu foto" />
      </figure>
      <figure>
        <figcaption>Después</figcaption>
        <img src={catalogo} alt="Después: foto de catálogo" />
      </figure>
      <button type="button" className="boton" autoFocus onClick={() => setComparando(false)}>
        Ver en grande
      </button>
    </div>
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
      <button type="button" className="boton" disabled={ocupada} onClick={alReprocesar}>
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
  const [paso, setPaso] = useState<"nada" | "confirmar" | "borrando">("nada");

  if (paso === "nada")
    return (
      <div className="acciones">
        <button type="button" className="boton" onClick={() => setPaso("confirmar")}>
          Borrar
        </button>
        <button type="button" className="boton principal" onClick={cerrarPrenda}>
          Volver al clóset
        </button>
      </div>
    );

  async function borrar() {
    setPaso("borrando");
    if (!(await alBorrar())) return setPaso("nada");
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
          onClick={() => setPaso("nada")}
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

const MUESTRAS: Record<ValorDe<"color">, string> = {
  negro: "#1b1b1b",
  blanco: "#ffffff",
  gris: "#8f8f8f",
  beige: "#dcc9a6",
  marrón: "#6f4426",
  rojo: "#c4261d",
  rosa: "#ee9fb7",
  naranja: "#ea7a1f",
  amarillo: "#f1cc35",
  verde: "#3b7d45",
  azul: "#2c56a3",
  morado: "#71418f",
};

function Etiquetas({ prenda, alCorregir }: Pick<PropsDetalle, "prenda" | "alCorregir">) {
  const { tipo, color, estilo, temporadas } = prenda.etiquetas;
  const elegidas = temporadas?.valor ?? [];
  return (
    <div className="etiquetas">
      <Opciones
        campo="tipo"
        titulo="Tipo"
        elegidos={tipo ? [tipo.valor] : []}
        alElegir={(valor) => alCorregir({ tipo: valor })}
      />
      <Opciones
        campo="color"
        titulo="Color principal"
        elegidos={color ? [color.valor] : []}
        alElegir={(valor) => alCorregir({ color: valor })}
      />
      <Opciones
        campo="estilo"
        titulo="Estilo"
        elegidos={estilo ? [estilo.valor] : []}
        alElegir={(valor) => alCorregir({ estilo: valor })}
      />
      <Opciones
        campo="temporadas"
        titulo="Temporada"
        nota="una o varias"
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

interface PropsOpciones<C extends Campo> {
  campo: C;
  titulo: string;
  nota?: string;
  elegidos: readonly ValorDe<C>[];
  alElegir: (valor: ValorDe<C>) => void;
}

function Opciones<C extends Campo>({ campo, titulo, nota, elegidos, alElegir }: PropsOpciones<C>) {
  const valores: readonly ValorDe<C>[] = VALORES[campo];
  return (
    <fieldset className="opciones">
      <legend>
        {titulo}
        {nota && <span className="nota"> ({nota})</span>}
      </legend>
      {valores.map((valor) => (
        <label key={valor} className="opcion">
          <input
            type={admiteVarios(campo) ? "checkbox" : "radio"}
            name={campo}
            checked={elegidos.includes(valor)}
            onChange={() => alElegir(valor)}
          />
          {campo === "color" && (
            <span
              className="muestra"
              style={{ background: MUESTRAS[valor as keyof typeof MUESTRAS] }}
            />
          )}
          {conMayuscula(valor)}
        </label>
      ))}
    </fieldset>
  );
}
