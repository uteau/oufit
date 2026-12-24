"use client";

import { useLayoutEffect, useRef, useState, type SyntheticEvent } from "react";
import type { PrendaJson } from "@/api/contrato";
import { admiteVarios, VALORES, type Campo, type ValorDe } from "@/closet/etiquetas";
import { cerrarPrenda, estaAbierta, usePrendaAbierta } from "./prenda-abierta";
import { conMayuscula, diaDeSubida, nombreDe } from "./textos";
import { fotoDe, type Correccion, type UsoDelCloset } from "./use-closet";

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
      alCorregir={(correccion) => closet.corregir(prenda.id, correccion)}
      alBorrar={() => closet.borrar(prenda.id)}
    />
  );
}

interface PropsDetalle {
  prenda: PrendaJson;
  error: string | null;
  alCorregir: (correccion: Correccion) => void;
  /** Dice si la prenda ya no está. */
  alBorrar: () => Promise<boolean>;
}

function Detalle({ prenda, error, alCorregir, alBorrar }: PropsDetalle) {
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
        <div className="foto-detalle" data-estado={prenda.estado}>
          <img src={fotoDe(prenda)} alt={nombreDe(prenda)} />
        </div>
        <div className="datos-detalle">
          <h2 id="titulo-detalle">{nombreDe(prenda)}</h2>
          <p className="subida">Subida el {diaDeSubida(prenda)}</p>
          {prenda.estado === "procesando" && <p role="status">Preparando la foto de catálogo…</p>}
          {prenda.error && <p className="error">{prenda.error}</p>}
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
