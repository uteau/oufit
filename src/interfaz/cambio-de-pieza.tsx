"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { OpcionesJson, PiezaJson, PrendaJson } from "@/api/contrato";
import { mensajeDe, pedirApi } from "./pedir-api";
import { cerrarPieza } from "./pieza-abierta";
import { BUSCANDO_EN_TU_CLOSET, nombreConClase, pieDe } from "./textos";
import { useDialogo } from "./use-dialogo";

interface PropsCambioDePieza {
  oufit: string;
  posicion: number;
  pieza: PiezaJson;
  /** Si hay otro cambio guardándose: se espera a que termine. */
  ocupado: boolean;
  /** Por qué no se pudo cambiar. */
  error: string | null;
  /** Con null, la quita. Dice si se pudo. Cerrar la hoja le toca a él. */
  alCambiar: (prenda: string | null) => Promise<boolean>;
}

/** Sube desde abajo, al alcance del pulgar: elegir otra prenda para una pieza, o quitar la que hay. */
export function CambioDePieza({
  oufit, posicion, pieza, ocupado, error, alCambiar,
}: PropsCambioDePieza) {
  const dialogo = useDialogo(cerrarPieza);
  const titulo = useRef<HTMLHeadingElement>(null);
  const { opciones, fallo, cargar } = useOpciones(oufit, posicion);
  const { prenda, vista, enLaInspo } = pieza;

  // En el título: ni Enter ni un doble toque eligen o quitan nada, y con Tab siguen las prendas.
  useLayoutEffect(() => titulo.current!.focus(), []);

  async function cambiar(id: string | null) {
    if (ocupado) return;
    // Pudo rechazarla porque el clóset cambió en otra parte: se ofrecen las de ahora.
    if (!(await alCambiar(id))) await cargar();
  }

  const elegir = (id: string) => (id === prenda?.id ? cerrarPieza() : void cambiar(id));
  const grupo = (nombre: string, prendas: PrendaJson[]) => (
    <Grupo titulo={nombre} prendas={prendas} puesta={prenda?.id} ocupado={ocupado} alElegir={elegir} />
  );

  return (
    <dialog {...dialogo} className="hoja" aria-labelledby="titulo-pieza">
      <div className="contenido-hoja cambio-de-pieza">
        <h2 id="titulo-pieza" ref={titulo} tabIndex={-1}>
          {prenda ? "Cambiar la prenda" : "Elegir una prenda"}
        </h2>
        <p>En la inspo: {enLaInspo}</p>
        <p role="status">{!opciones && !fallo && BUSCANDO_EN_TU_CLOSET}</p>
        {fallo && (
          <>
            <p role="alert" className="error">
              {fallo}
            </p>
            <button type="button" className="boton" onClick={cargar}>
              Reintentar
            </button>
          </>
        )}
        {opciones && (
          <>
            {grupo("Las más parecidas", opciones.preseleccionadas)}
            {grupo(`${opciones.preseleccionadas.length > 0 ? "Otras" : "Prendas"} de tipo ${vista.tipo}`, opciones.resto)}
            {opciones.preseleccionadas.length + opciones.resto.length === 0 && (
              <p>No tienes otra prenda de tipo {vista.tipo} para poner aquí.</p>
            )}
          </>
        )}
      </div>
      <footer className="barra">
        <p role="alert" className="error">
          {error}
        </p>
        <div className="acciones">
          <button type="button" className="boton" onClick={cerrarPieza}>
            Cancelar
          </button>
          {prenda && (
            // Con "disabled" perdería el foco al pulsarlo con el teclado.
            <button
              type="button"
              className="boton"
              aria-disabled={ocupado}
              onClick={() => void cambiar(null)}
            >
              Quitar del oufit
            </button>
          )}
        </div>
      </footer>
    </dialog>
  );
}

/** Las prendas que ofrece el servidor: el clóset pudo cambiar desde otro dispositivo. */
function useOpciones(oufit: string, posicion: number) {
  const [opciones, setOpciones] = useState<OpcionesJson | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);

  const cargar = useCallback(
    () =>
      pedirApi<OpcionesJson>(`/api/oufits/${oufit}/piezas/${posicion}/opciones`, {
        cache: "no-store",
      }).then(
        (nuevas) => {
          setOpciones(nuevas);
          setFallo(null);
        },
        (causa) => setFallo(mensajeDe(causa)),
      ),
    [oufit, posicion],
  );

  useEffect(() => void cargar(), [cargar]);

  return { opciones, fallo, cargar };
}

interface PropsGrupo {
  titulo: string;
  prendas: PrendaJson[];
  /** La que ocupa la pieza ahora. */
  puesta: string | undefined;
  ocupado: boolean;
  alElegir: (id: string) => void;
}

function Grupo({ titulo, prendas, puesta, ocupado, alElegir }: PropsGrupo) {
  if (prendas.length === 0) return null;
  return (
    <section aria-label={titulo}>
      <h3>{titulo}</h3>
      <ul className="cuadricula" role="list">
        {prendas.map((prenda) => (
          <li key={prenda.id} className="prenda">
            <button
              type="button"
              aria-current={prenda.id === puesta || undefined}
              aria-disabled={ocupado}
              onClick={() => alElegir(prenda.id)}
            >
              <span className="marco">
                <img
                  src={prenda.miniaturas.catalogo ?? prenda.miniaturas.original}
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
              </span>
              <span className="pie">
                <span className="nombre">{nombreConClase(prenda)}</span>
                {pieDe(prenda) && <span>{pieDe(prenda)}</span>}
                {prenda.id === puesta && <span>Puesta ahora</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
