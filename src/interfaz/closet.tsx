"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, type MouseEvent } from "react";
import type { PrendaJson } from "@/api/contrato";
import { coincide } from "@/closet/filtros";
import { BotonDeFoto } from "./boton-de-foto";
import { CompletarEtiquetas } from "./completar-etiquetas";
import { DetalleAbierto } from "./detalle";
import { pideOtraPestana } from "./direccion";
import { FiltrosActivos, HojaDeFiltros } from "./filtros";
import {
  abrirHojaDeFiltros, filtrosPuestos, quitarFiltros, useFiltros, useHojaDeFiltros,
} from "./filtros-activos";
import { SeccionOufits } from "./oufits";
import { abrirPrenda, direccionDe } from "./prenda-abierta";
import { salirDeOufits, Secciones, useEnOufits } from "./secciones";
import {
  BUSCANDO_SUGERENCIAS, cuantasPrendas, diaDeSubida, estaIncompleta, nombreDe, pieDe,
} from "./textos";
import { useCloset } from "./use-closet";
import { useDescarte } from "./use-descarte";
import { hayDialogoAbierto } from "./use-dialogo";
import { useOufits } from "./use-oufits";
import { useRecreacion } from "./use-recreacion";

/** Los filtros y la prenda abierta van en la dirección, que no se conoce al compilar la página. */
export function Closet() {
  return (
    <Suspense
      fallback={
        <>
          <Cabecera />
          <main>
            <Abriendo />
          </main>
        </>
      }
    >
      <ClosetAbierto />
    </Suspense>
  );
}

function ClosetAbierto() {
  const closet = useCloset();
  const enOufits = useEnOufits();
  // Aquí y no en su sección: si una subida falla después de salir de ella, el aviso espera ahí.
  const oufits = useOufits(enOufits);
  const recreacion = useRecreacion(oufits, enOufits);
  const descarte = useDescarte(oufits, enOufits);
  const { prendas, subiendo, error, subir, reintentar } = closet;
  const { filtros, activos } = useFiltros();
  const hojaAbierta = useHojaDeFiltros();
  const botonFiltrar = useRef<HTMLButtonElement>(null);
  const vacio = prendas?.length === 0;
  const visibles = prendas?.filter((p) => coincide(p.etiquetas, filtros)) ?? [];
  const hayActivos = activos.length > 0;

  // La prenda nueva llega sin etiquetas: los filtros que había al subirla la ocultarían.
  const porQuitar = useRef<string | null>(null);
  function quitarLosQueLaOcultan() {
    // Lo que se abre encima tiene su propia dirección: se espera a que el dueño vuelva al clóset.
    if (porQuitar.current === null || hayDialogoAbierto()) return;
    // Si los cambió durante la subida, se queda con los que eligió.
    if (filtrosPuestos() === porQuitar.current) quitarFiltros();
    porQuitar.current = null;
  }
  useEffect(quitarLosQueLaOcultan);

  async function agregar(foto: File) {
    const alSubir = filtrosPuestos();
    if (!(await subir(foto))) return;
    porQuitar.current = alSubir;
    quitarLosQueLaOcultan();
  }

  const enfocarFiltrar = () => botonFiltrar.current?.focus();

  if (enOufits)
    return (
      <>
        <Cabecera alSalirDeOufits={descarte.salir} />
        <SeccionOufits oufits={oufits} recreacion={recreacion} descarte={descarte} />
      </>
    );

  if (!prendas && error)
    return (
      <>
        <Cabecera alSalirDeOufits={salirDeOufits} />
        <main>
          <section className="mensaje">
            <h2>No pudimos abrir tu clóset</h2>
            <p role="alert">{error}</p>
            <button type="button" className="boton principal" onClick={reintentar}>
              Reintentar
            </button>
          </section>
        </main>
      </>
    );

  return (
    <>
      <Cabecera alSalirDeOufits={salirDeOufits} />

      <main>
        {!prendas && <Abriendo />}
        {vacio && (
          <section className="mensaje">
            <h2>Tu clóset está vacío</h2>
            <p>Sube tu primera prenda: tómale una foto o elige una de tu galería.</p>
            <Guia />
          </section>
        )}
        {prendas && !vacio && (
          <>
            <div className="indice">
              <p role="status">
                {hayActivos && `${visibles.length} de `}
                {cuantasPrendas(prendas.length)}
              </p>
              <details className="ayuda">
                <summary>Cómo fotografiar</summary>
                <Guia />
              </details>
            </div>
            <CompletarEtiquetas {...closet} />
            {visibles.length > 0 ? (
              // Sin viñetas, Safari deja de anunciarla como lista si no se dice el rol.
              <ul className="cuadricula" role="list">
                {visibles.map((prenda) => (
                  <Prenda key={prenda.id} prenda={prenda} />
                ))}
              </ul>
            ) : (
              <section className="mensaje">
                <h2>Ninguna prenda coincide</h2>
                <p>Tu ropa sigue aquí: quita algún filtro para volver a verla.</p>
                <button
                  type="button"
                  className="boton principal"
                  onClick={() => {
                    quitarFiltros();
                    enfocarFiltrar();
                  }}
                >
                  Quitar los filtros
                </button>
              </section>
            )}
          </>
        )}
      </main>

      <footer className="barra">
        <p role="alert" className="error">
          {error}
        </p>
        <p role="status" className="subiendo">
          {subiendo && "Subiendo tu foto…"}
        </p>
        {prendas && !vacio && <FiltrosActivos activos={activos} alQuitar={enfocarFiltrar} />}
        <div className="acciones">
          {prendas && !vacio && (
            <button
              ref={botonFiltrar}
              type="button"
              className="boton"
              onClick={abrirHojaDeFiltros}
            >
              Filtrar
            </button>
          )}
          <BotonDeFoto texto="Tomar foto" camara principal alElegir={agregar} inactivo={subiendo} />
          <BotonDeFoto texto="Elegir de la galería" alElegir={agregar} inactivo={subiendo} />
        </div>
      </footer>

      {hojaAbierta && prendas && !vacio && (
        <HojaDeFiltros
          filtros={filtros}
          hayActivos={hayActivos}
          coincidencias={visibles.length}
        />
      )}
      <DetalleAbierto closet={closet} />
    </>
  );
}

/** Las secciones dependen de la dirección: mientras se compila la página no se pueden mostrar. */
function Cabecera({ alSalirDeOufits }: { alSalirDeOufits?: () => void }) {
  return (
    <header className="cabecera">
      <h1>oufit</h1>
      {alSalirDeOufits && <Secciones alSalirDeOufits={alSalirDeOufits} />}
    </header>
  );
}

/** Los cuadros vacíos ocupan el lugar de las fotos, para que nada salte cuando lleguen. */
function Abriendo() {
  return (
    <>
      <div className="indice">
        <p role="status">Abriendo tu clóset…</p>
      </div>
      <div className="cuadricula" aria-hidden="true">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="marco" />
        ))}
      </div>
    </>
  );
}

function Guia() {
  return (
    <ol className="guia">
      <li>Extiende la prenda, sin pliegues.</li>
      <li>Ponla sobre una superficie de un solo color, sin estampados, que contraste con ella.</li>
      <li>Toma la foto desde arriba, con la prenda completa.</li>
    </ol>
  );
}

function Prenda({ prenda }: { prenda: PrendaJson }) {
  const parametros = useSearchParams();
  const estado = prenda.estado === "procesando" ? "Procesando…" : prenda.error;
  const incompleta = estaIncompleta(prenda);
  const pie = pieDe(prenda);

  function abrir(evento: MouseEvent) {
    if (pideOtraPestana(evento)) return;
    evento.preventDefault();
    abrirPrenda(prenda.id);
  }

  return (
    <li className="prenda" data-estado={prenda.estado}>
      <a href={direccionDe(prenda.id, parametros)} onClick={abrir}>
        <span className="marco">
          <img
            src={prenda.miniaturas.catalogo ?? prenda.miniaturas.original}
            alt={`${nombreDe(prenda)}, subida el ${diaDeSubida(prenda)}`}
            loading="lazy"
            decoding="async"
          />
        </span>
        <span className="pie">
          {/* El texto de la foto ya lo dice. */}
          <span className="nombre" aria-hidden="true">
            {nombreDe(prenda)}
          </span>
          {estado && <span className="estado">{estado}</span>}
          {pie && !estado && <span>{pie}</span>}
          {incompleta && prenda.estado !== "procesando" && (
            <span className={prenda.etiquetando ? undefined : "incompleta"}>
              {prenda.etiquetando ? BUSCANDO_SUGERENCIAS : "Faltan etiquetas"}
            </span>
          )}
        </span>
      </a>
    </li>
  );
}
