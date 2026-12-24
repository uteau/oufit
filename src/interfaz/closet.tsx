"use client";

import { Suspense, type ChangeEvent, type MouseEvent } from "react";
import type { PrendaJson } from "@/api/contrato";
import { DetalleAbierto } from "./detalle";
import { abrirPrenda, direccionDe } from "./prenda-abierta";
import { diaDeSubida, estaIncompleta, nombreDe } from "./textos";
import { useCloset } from "./use-closet";

export function Closet() {
  const closet = useCloset();
  const { prendas, subiendo, error, subir, reintentar } = closet;
  const vacio = prendas?.length === 0;

  return (
    <>
      <header className="cabecera">
        <h1>oufit</h1>
        {prendas && !vacio && (
          <p>{prendas.length === 1 ? "1 prenda" : `${prendas.length} prendas`}</p>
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
            <ul className="cuadricula">
              {prendas.map((prenda) => (
                <Prenda key={prenda.id} prenda={prenda} />
              ))}
            </ul>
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
        <div className="acciones">
          <BotonDeFoto texto="Tomar foto" camara principal alElegir={subir} inactivo={subiendo} />
          <BotonDeFoto texto="Elegir de la galería" alElegir={subir} inactivo={subiendo} />
        </div>
      </footer>

      {/* Lee la dirección, que no se conoce al compilar la página: por eso va en su Suspense. */}
      <Suspense>
        <DetalleAbierto closet={closet} />
      </Suspense>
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
  const estado = prenda.estado === "procesando" ? "Procesando…" : prenda.error;

  function abrir(evento: MouseEvent) {
    // Deja que el navegador abra otra pestaña si así se lo piden.
    if (evento.ctrlKey || evento.metaKey || evento.shiftKey) return;
    evento.preventDefault();
    abrirPrenda(prenda.id);
  }

  return (
    <li className="prenda" data-estado={prenda.estado}>
      <a href={direccionDe(prenda.id)} onClick={abrir}>
        <img
          src={prenda.fotos.catalogo ?? prenda.fotos.original}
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
