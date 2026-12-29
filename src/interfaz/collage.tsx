"use client";

import {
  useLayoutEffect, useMemo, useRef, useSyncExternalStore, type CSSProperties, type PointerEvent, type ReactNode,
} from "react";
import { acomodar, numeroDe, type Lugar } from "./acomodar";
import { conMovimiento } from "./movimiento";

const MEDIANO = "(min-width: 600px)";
const GRANDE = "(min-width: 1000px)";

function alCambiarElAncho(avisar: () => void) {
  const consultas = [MEDIANO, GRANDE].map((consulta) => window.matchMedia(consulta));
  for (const consulta of consultas) consulta.addEventListener("change", avisar);
  return () => {
    for (const consulta of consultas) consulta.removeEventListener("change", avisar);
  };
}

const useColumnas = () =>
  useSyncExternalStore(
    alCambiarElAncho,
    () => (window.matchMedia(GRANDE).matches ? 32 : window.matchMedia(MEDIANO).matches ? 20 : 12),
    () => 12,
  );

interface PropsCollage {
  /** Cada cosa es un `<li>` con esta clave: al cambiar de sitio, viaja en vez de saltar. */
  cosas: { clave: string; contenido: ReactNode; atributos?: Record<`data-${string}`, string> }[];
  semilla: number;
  /** Algo más grande que abre el collage, sin ser parte de la lista. */
  portada?: ReactNode;
  /** Solo ocupa el lugar de lo que va a llegar. */
  decorativo?: boolean;
}

/** Tamaños mezclados y sin un orden a la vista. */
export function Collage({ cosas, semilla, portada, decorativo }: PropsCollage) {
  const columnas = useColumnas();
  const lista = useRef<HTMLUListElement>(null);
  const conPortada = portada !== undefined;
  const claves = cosas.map(({ clave }) => clave).join(" ");
  const cuantas = cosas.length + Number(conPortada);
  const { lugares, filas } = useMemo(() => {
    return acomodar(cuantas, columnas, semilla + numeroDe(claves), conPortada ? (columnas > 12 ? 9 : 7) : null);
  }, [cuantas, claves, columnas, semilla, conPortada]);
  const deLaLista = conPortada ? lugares.slice(1) : lugares;

  useViaje(lista, claves, columnas, deLaLista);

  const enSuSitio = ({ x, y, ancho, alto }: Lugar): CSSProperties => ({
    left: `${(x / columnas) * 100}%`,
    top: `${(y / filas) * 100}%`,
    width: `${(ancho / columnas) * 100}%`,
    height: `${(alto / filas) * 100}%`,
  });

  return (
    <div
      className="collage"
      style={{ aspectRatio: `${columnas * 3} / ${Math.max(filas, 1) * 4}` }}
      aria-hidden={decorativo}
      {...apartarse}
    >
      {conPortada && (
        <div className="portada" style={enSuSitio(lugares[0]!)}>
          {portada}
        </div>
      )}
      {/* Sin viñetas, Safari deja de anunciarla como lista si no se dice el rol. */}
      <ul ref={lista} role="list">
        {cosas.map(({ clave, contenido, atributos }, i) => (
          <li key={clave} className="prenda" style={enSuSitio(deLaLista[i]!)} {...atributos}>
            {contenido}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface Caja {
  x: number;
  y: number;
  ancho: number;
  alto: number;
}

/** Lo que cambia de sitio viaja hasta el nuevo, y lo que llega aparece. */
function useViaje(lista: { current: HTMLUListElement | null }, claves: string, columnas: number, lugares: Lugar[]) {
  const antes = useRef<{ columnas: number; cajas: Map<Element, Caja> } | null>(null);
  useLayoutEffect(() => {
    const elementos = [...lista.current!.children] as HTMLElement[];
    const previo = antes.current;
    // Al abrir, o al girar el celular, todo aparece ya en su sitio.
    const viajan = previo !== null && previo.columnas === columnas && conMovimiento();
    // Se lee todo antes de escribir nada: el navegador mide una sola vez.
    const cajas = new Map(elementos.map((uno) => [uno as Element, cajaDe(uno)]));
    const partidas = elementos.map((uno) => viajan && partidaDe(uno, previo.cajas.get(uno)));
    antes.current = { columnas, cajas };
    for (const [i, uno] of elementos.entries()) {
      for (const animacion of uno.getAnimations()) animacion.cancel();
      const partida = partidas[i];
      if (partida === false || partida === undefined) continue;
      const llegada = cajas.get(uno)!;
      if (partida && partida.x === llegada.x && partida.y === llegada.y && partida.ancho === llegada.ancho && partida.alto === llegada.alto)
        continue;
      uno.animate(
        partida
          ? [
              {
                transformOrigin: "0 0",
                transform: `translate(${partida.x - llegada.x}px, ${partida.y - llegada.y}px) scale(${partida.ancho / llegada.ancho}, ${partida.alto / llegada.alto})`,
              },
              { transformOrigin: "0 0", transform: "none" },
            ]
          : [{ opacity: 0, transform: "scale(0.6)" }, { opacity: 1, transform: "none" }],
        {
          duration: 600,
          delay: Math.min(i, 14) * 18,
          easing: "cubic-bezier(0.3, 1.2, 0.5, 1)",
          fill: "backwards",
        },
      );
    }
    // Solo al cambiar lo que hay o dónde va: `lugares` sale de lo mismo y conserva su identidad.
  }, [lista, claves, columnas, lugares]);
}

const cajaDe = ({ offsetLeft: x, offsetTop: y, offsetWidth: ancho, offsetHeight: alto }: HTMLElement): Caja => ({
  x, y, ancho, alto,
});

/** Dónde se veía: si aún viajaba, a mitad de camino. Null si acaba de llegar. */
function partidaDe(elemento: HTMLElement, caja: Caja | undefined): Caja | null {
  if (!caja) return null;
  const { a, d, e, f } = new DOMMatrixReadOnly(getComputedStyle(elemento).transform);
  return { x: caja.x + e, y: caja.y + f, ancho: caja.ancho * a, alto: caja.alto * d };
}

/** Con el mouse, las fotos cercanas se apartan un poco. El enlace no se mueve: el toque cae donde se apuntó. */
const apartarse = {
  onPointerMove({ currentTarget, target, clientX, clientY, pointerType }: PointerEvent<HTMLElement>) {
    if (pointerType !== "mouse" || !conMovimiento()) return;
    const fotos = [...currentTarget.querySelectorAll<HTMLElement>(".prenda .marco")];
    const cajas = fotos.map((foto) => foto.parentElement!.getBoundingClientRect());
    for (const [i, foto] of fotos.entries()) {
      const { left, top, width, height } = cajas[i]!;
      const x = left + width / 2 - clientX;
      const y = top + height / 2 - clientY;
      const distancia = Math.hypot(x, y) || 1;
      const encima = foto.parentElement!.contains(target as Node);
      const fuerza = encima ? 0 : Math.max(0, 1 - distancia / 420) * 12;
      foto.style.translate = fuerza > 0 ? `${(x / distancia) * fuerza}px ${(y / distancia) * fuerza}px` : "";
    }
  },
  onPointerLeave({ currentTarget }: PointerEvent<HTMLElement>) {
    for (const foto of currentTarget.querySelectorAll<HTMLElement>(".prenda .marco")) foto.style.translate = "";
  },
};
