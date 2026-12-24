"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useState, type ChangeEvent, type MouseEvent } from "react";
import type { PrendaJson } from "@/api/contrato";
import { coincide } from "@/closet/filtros";
import { DetalleAbierto } from "./detalle";
import { FiltrosActivos, HojaDeFiltros } from "./filtros";
import { quitarFiltros, useFiltros } from "./filtros-activos";
import { abrirPrenda, direccionDe } from "./prenda-abierta";
import { cuantasPrendas, diaDeSubida, estaIncompleta, nombreDe } from "./textos";
import { fotoDe, useCloset } from "./use-closet";

/** Los filtros y la prenda abierta van en la dirección, que no se conoce al compilar la página. */
export function Closet() {
  return (
    <Suspense
      fallback={
        <header className="cabecera">
          <h1>oufit</h1>
        </header>
      }
    >
      <ClosetAbierto />
    </Suspense>
  );
}

function ClosetAbierto() {
  const closet = useCloset();
  const { prendas, subiendo, error, subir, reintentar } = closet;
  const { filtros, activos } = useFiltros();
  const [filtrando, setFiltrando] = useState(false);
  const vacio = prendas?.length === 0;
  const visibles = prendas?.filter((p) => coincide(p.etiquetas, filtros)) ?? [];
  const hayActivos = activos.length > 0;

  function agregar(foto: File) {
    // La prenda nueva llega sin etiquetas: cualquier filtro la ocultaría.
    if (hayActivos) quitarFiltros();
    void subir(foto);
  }

  return (
    <>
      <header className="cabecera">
        <h1>oufit</h1>
        {prendas && !vacio && (
          <p role="status">
            {hayActivos && `${visibles.length} de `}
            {cuantasPrendas(prendas.length)}
          </p>
        )}
      </header>

      <main>
        {!prendas && !error && <p className="aviso">Abriendo tu clóset…</p>}
        {!prendas && error && (
          <button type="button" className="boton" onClick={reintentar}>
            Reintentar
          </button>
        )}
        {vacio && (
          <section className="vacio">
            <h2>Tu clóset está vacío</h2>
            <p>Sube tu primera prenda: tómale una foto o elige una de tu galería.</p>
            <Guia />
          </section>
        )}
        {prendas && !vacio && (
          <>
            <details className="ayuda">
              <summary>Cómo fotografiar una prenda</summary>
              <Guia />
            </details>
            {visibles.length > 0 ? (
              <ul className="cuadricula">
                {visibles.map((prenda) => (
                  <Prenda key={prenda.id} prenda={prenda} />
                ))}
              </ul>
            ) : (
              <section className="vacio">
                <h2>Ninguna prenda coincide</h2>
                <p>Tu ropa sigue aquí: quita algún filtro para volver a verla.</p>
                <button type="button" className="boton" onClick={quitarFiltros}>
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
        {prendas && !vacio && <FiltrosActivos activos={activos} />}
        <div className="acciones">
          {prendas && !vacio && (
            <button type="button" className="boton" onClick={() => setFiltrando(true)}>
              Filtrar
            </button>
          )}
          <BotonDeFoto texto="Tomar foto" camara principal alElegir={agregar} inactivo={subiendo} />
          <BotonDeFoto texto="Elegir de la galería" alElegir={agregar} inactivo={subiendo} />
        </div>
      </footer>

      {filtrando && (
        <HojaDeFiltros
          filtros={filtros}
          hayActivos={hayActivos}
          coincidencias={visibles.length}
          alCerrar={() => setFiltrando(false)}
        />
      )}
      <DetalleAbierto closet={closet} />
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

  function abrir(evento: MouseEvent) {
    // Deja que el navegador abra otra pestaña si así se lo piden.
    if (evento.ctrlKey || evento.metaKey || evento.shiftKey) return;
    evento.preventDefault();
    abrirPrenda(prenda.id);
  }

  return (
    <li className="prenda" data-estado={prenda.estado}>
      <a href={direccionDe(prenda.id, parametros)} onClick={abrir}>
        <img
          src={fotoDe(prenda)}
          alt={`${nombreDe(prenda)}, subida el ${diaDeSubida(prenda)}`}
          loading="lazy"
          decoding="async"
        />
        {estado && <span className="estado">{estado}</span>}
        {prenda.estado !== "procesando" && estaIncompleta(prenda) && (
          <span className="incompleta">Faltan etiquetas</span>
        )}
      </a>
    </li>
  );
}

interface PropsBotonDeFoto {
  texto: string;
  camara?: boolean;
  principal?: boolean;
  inactivo: boolean;
  alElegir: (foto: File) => void;
}

function BotonDeFoto({ texto, camara, principal, inactivo, alElegir }: PropsBotonDeFoto) {
  function elegir(evento: ChangeEvent<HTMLInputElement>) {
    const foto = evento.target.files?.[0];
    // Vaciarlo permite volver a elegir la misma foto tras un error.
    evento.target.value = "";
    if (foto) alElegir(foto);
  }
  return (
    <label className={principal ? "boton principal" : "boton"}>
      {texto}
      {/* Nombrar los formatos hace que el iPhone convierta sus fotos HEIC a JPG al elegirlas. */}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture={camara ? "environment" : undefined}
        disabled={inactivo}
        onChange={elegir}
      />
    </label>
  );
}
