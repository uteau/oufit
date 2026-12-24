"use client";

import { useEffect } from "react";
import {
  MENSAJE_FORMATO, MENSAJE_PESO, PESO_MAXIMO, type OufitJson, type PiezaJson,
} from "@/api/contrato";
import { BotonDeFoto } from "./boton-de-foto";
import { Recorte, useRecorte } from "./recorte";
import { conMayuscula, cuantasPrendas, nombreDe } from "./textos";
import type { UsoDeOufits } from "./use-oufits";

/** Recrear una inspo y ver el oufit que sale. */
export function SeccionOufits({ oufits: uso }: { oufits: UsoDeOufits }) {
  const { oufits, subiendo, error, errorAlAbrir, avisar, reintentar, recrear } = uso;
  const oufit = oufits?.sinGuardar;
  const recorte = useRecorte();

  // La sección empieza arriba, aunque el clóset estuviera desplazado.
  // Las llaves importan: algunos navegadores devuelven algo, y React lo tomaría por una limpieza.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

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
        {oufit && <Oufit key={oufit.id} oufit={oufit} />}
        {oufits && !oufit && oufits.sePuedeRecrear && (
          <section className="mensaje">
            <h2>Recrea una inspo</h2>
            <p>
              Sube la foto de un conjunto que te guste: oufit busca en tu clóset las prendas que más se
              le parecen.
            </p>
          </section>
        )}
        {oufits && !oufits.sePuedeRecrear && <FaltaLaKey />}
      </main>

      {oufits?.sePuedeRecrear && (
        <footer className="barra al-final">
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
    </>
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

function Oufit({ oufit }: { oufit: OufitJson }) {
  const { estado, error, inspo, piezas } = oufit;
  const conPrenda = piezas.filter(({ prenda }) => prenda).length;
  return (
    <article className="oufit" aria-labelledby="titulo-oufit">
      <h2 id="titulo-oufit">{estado === "listo" ? "Tu oufit" : "Tu inspo"}</h2>
      {/* Siempre está: así el lector de pantalla anuncia el cambio cuando termina. */}
      <p role="status">
        {estado === "recreando" && "Buscando en tu clóset… Puedes bloquear el celular mientras tanto."}
        {estado === "listo" && `${conPrenda} de ${piezas.length} piezas, con tu ropa`}
      </p>
      {error && <p className="error">{error}</p>}
      <img className="inspo" src={inspo} alt="La inspo" />
      {estado === "listo" && (
        // Sin viñetas, Safari deja de anunciarla como lista si no se dice el rol.
        <ul className="cuadricula" role="list">
          {piezas.map((pieza, i) => (
            <Pieza key={i} pieza={pieza} />
          ))}
        </ul>
      )}
      <Fuera {...oufit.fuera} />
    </article>
  );
}

function Pieza({ pieza: { prenda, diferencia, hueco } }: { pieza: PiezaJson }) {
  if (!prenda)
    return (
      <li className="prenda hueco">
        <span className="marco" />
        <span className="pie">
          <span className="nombre">{hueco?.texto}</span>
        </span>
      </li>
    );
  const { clase } = prenda.etiquetas;
  const nombre = clase ? conMayuscula(clase.valor) : nombreDe(prenda);
  return (
    <li className="prenda">
      <span className="marco">
        <img src={prenda.miniaturas.catalogo ?? prenda.miniaturas.original} alt={nombre} />
      </span>
      <span className="pie">
        {/* El texto de la foto ya lo dice. */}
        <span className="nombre" aria-hidden="true">
          {nombre}
        </span>
        {diferencia && <span>{conMayuscula(diferencia)}</span>}
      </span>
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
