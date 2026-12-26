"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { BotonDeFoto } from "./boton-de-foto";
import { FOTO_ENTERA, mover, recortar, type Lado, type Marco, type Medidas } from "./marco";
import { useDialogo } from "./use-dialogo";

interface PropsRecorte {
  foto: File;
  alCerrar: () => void;
  alElegirOtra: (foto: File) => void;
  /** El navegador no pudo abrir la foto. */
  alNoAbrir: () => void;
  /** Recibe cómo obtener lo que quedó dentro del marco. */
  alRecrear: (recortar: () => Promise<File>) => void;
  recortando: boolean;
  falloAlRecortar: boolean;
  subiendo: boolean;
  /** Por qué no se pudo subir. */
  error: string | null;
}

/** El dueño ajusta el marco, o no, y envía solo lo que quedó dentro. */
export function Recorte({
  foto, alCerrar, alElegirOtra, alNoAbrir, alRecrear, recortando, falloAlRecortar, subiendo, error,
}: PropsRecorte) {
  const imagen = useRef<HTMLImageElement>(null);
  const [medidas, setMedidas] = useState<(Medidas & { foto: File }) | null>(null);
  const [marco, setMarco] = useState<Marco>(FOTO_ENTERA);
  const dialogo = useDialogo(alCerrar);
  const lista = medidas?.foto === foto;
  const ocupado = recortando || subiendo;

  useEffect(() => {
    const direccion = URL.createObjectURL(foto);
    imagen.current!.src = direccion;
    return () => URL.revokeObjectURL(direccion);
  }, [foto]);

  return (
    <dialog {...dialogo} className="detalle recorte" aria-labelledby="titulo-recorte">
      <header className="titulo-recorte">
        <h2 id="titulo-recorte">Recorta tu inspo</h2>
        <p>Deja dentro solo el conjunto que quieres, o usa la foto entera.</p>
      </header>
      <div className="mesa">
        <div
          className="foto-recorte"
          data-lista={lista}
          style={{ "--proporcion": medidas ? medidas.ancho / medidas.alto : 1 } as CSSProperties}
        >
          <img
            ref={imagen}
            alt="Tu foto"
            onLoad={({ currentTarget: { naturalWidth: ancho, naturalHeight: alto } }) => {
              setMedidas({ foto, ancho, alto });
              setMarco(FOTO_ENTERA);
            }}
            onError={alNoAbrir}
          />
          {lista && <MarcoAjustable marco={marco} medidas={medidas} alAjustar={setMarco} />}
        </div>
      </div>
      <footer className="barra">
        <p role="alert" className="error">
          {falloAlRecortar ? "No pudimos recortar esta foto. Prueba con otra." : error}
        </p>
        <p role="status" className="subiendo">
          {subiendo && "Subiendo tu inspo…"}
        </p>
        <p className="nota aviso">
          Lo que quede dentro del marco se envía a Google. Con el plan gratuito, puede usarlo para
          mejorar sus productos y puede verlo una persona. Mejor deja las caras fuera del recorte.
        </p>
        <div className="acciones">
          <button type="button" className="boton" disabled={subiendo} onClick={alCerrar}>
            Cancelar
          </button>
          <BotonDeFoto texto="Elegir otra foto" inactivo={ocupado} alElegir={alElegirOtra} />
          {/* Mientras espera, con "disabled" perdería el foco al pulsarlo con el teclado. */}
          <button
            type="button"
            className="boton principal"
            disabled={!lista}
            aria-disabled={ocupado}
            onClick={ocupado ? undefined : () => alRecrear(() => recortar(imagen.current!, marco))}
          >
            Recrear
          </button>
        </div>
      </footer>
    </dialog>
  );
}

const ESQUINAS: Lado[][] = [
  ["izquierda", "arriba"], ["derecha", "arriba"], ["izquierda", "abajo"], ["derecha", "abajo"],
];

const BORDES: { lado: Lado; nombre: string }[] = [
  { lado: "izquierda", nombre: "Borde izquierdo" },
  { lado: "arriba", nombre: "Borde de arriba" },
  { lado: "derecha", nombre: "Borde derecho" },
  { lado: "abajo", nombre: "Borde de abajo" },
];

const porciento = (fraccion: number) => Math.round(fraccion * 100);

interface PropsMarco {
  marco: Marco;
  medidas: Medidas;
  alAjustar: (marco: Marco) => void;
}

/** Con el dedo o el ratón se arrastran bordes, esquinas o el marco; con el teclado, los bordes. */
function MarcoAjustable({ marco, medidas, alAjustar }: PropsMarco) {
  const zona = useRef<HTMLDivElement>(null);
  const arrastre = useRef<{ lados: Lado[]; marco: Marco; x: number; y: number } | null>(null);

  function empezar(evento: PointerEvent, lados: Lado[]) {
    // Los bordes están dentro del marco: sin esto, también lo moverían entero.
    evento.stopPropagation();
    if (!evento.isPrimary || evento.button !== 0) return;
    // Sigue el movimiento aunque el dedo se salga de la foto.
    zona.current!.setPointerCapture(evento.pointerId);
    arrastre.current = { lados, marco, x: evento.clientX, y: evento.clientY };
  }

  function seguir(evento: PointerEvent) {
    if (!arrastre.current || !evento.isPrimary) return;
    const { width, height } = zona.current!.getBoundingClientRect();
    const { lados, marco: inicial, x, y } = arrastre.current;
    const enX = (evento.clientX - x) / width;
    const enY = (evento.clientY - y) / height;
    alAjustar(mover(inicial, lados, enX, enY, medidas));
  }

  function soltar(evento: PointerEvent) {
    if (evento.isPrimary) arrastre.current = null;
  }

  const posicion: CSSProperties = {
    left: `${marco.izquierda * 100}%`,
    top: `${marco.arriba * 100}%`,
    width: `${(marco.derecha - marco.izquierda) * 100}%`,
    height: `${(marco.abajo - marco.arriba) * 100}%`,
  };

  return (
    <div
      ref={zona}
      className="zona-de-marco"
      onPointerMove={seguir}
      onPointerUp={soltar}
      onPointerCancel={soltar}
    >
      <div
        className="marco-de-recorte"
        role="group"
        aria-label="Marco del recorte"
        style={posicion}
        onPointerDown={(evento) => empezar(evento, [])}
      >
        {BORDES.map(({ lado, nombre }) => {
          // Un control vertical crece hacia arriba: se mide desde abajo para que siga a las flechas.
          const vertical = lado === "arriba" || lado === "abajo";
          const valor = porciento(vertical ? 1 - marco[lado] : marco[lado]);
          return (
            <span
              key={lado}
              className="borde"
              data-lado={lado}
              onPointerDown={(evento) => empezar(evento, [lado])}
            >
              {/* Un control del navegador también se puede ajustar con el lector de pantalla del celular. */}
              <input
                type="range"
                min={0}
                max={100}
                value={valor}
                aria-label={nombre}
                aria-orientation={vertical ? "vertical" : "horizontal"}
                aria-valuetext={`${porciento(marco[lado])} % desde ${vertical ? "arriba" : "la izquierda"}`}
                onChange={(evento) => {
                  const cambio = (Number(evento.target.value) - valor) / 100;
                  alAjustar(mover(marco, [lado], cambio, -cambio, medidas));
                }}
              />
            </span>
          );
        })}
        {ESQUINAS.map((lados) => (
          <span
            key={lados.join(" ")}
            className="esquina"
            data-lados={lados.join(" ")}
            onPointerDown={(evento) => empezar(evento, lados)}
          />
        ))}
      </div>
    </div>
  );
}
