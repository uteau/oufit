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

  useViaje(lista, claves, columnas, semilla, deLaLista);
  const apartarse = useApartarse(lista, columnas, filas, deLaLista);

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

/** Cómo se ve una cosa al empezar a moverse. */
interface Partida extends Caja {
  opacidad: number;
}

/** Al filtrar, la ropa responde al toque; al revolver, que es de vez en cuando, se luce. */
const AL_FILTRAR = { duration: 300, easing: "cubic-bezier(0.23, 1, 0.32, 1)" };
const AL_REVOLVER = { duration: 600, easing: "cubic-bezier(0.3, 1.2, 0.5, 1)" };
const SIN_MOVERSE = { duration: 200, easing: "ease" };

/** Lo que cambia de sitio viaja hasta el nuevo, y lo que llega aparece. */
function useViaje(
  lista: { current: HTMLUListElement | null }, claves: string, columnas: number, semilla: number, lugares: Lugar[],
) {
  const antes = useRef<{ columnas: number; semilla: number; cajas: Map<Element, Caja> } | null>(null);
  useLayoutEffect(() => {
    const elementos = [...lista.current!.children] as HTMLElement[];
    const previo = antes.current;
    // Se lee todo antes de escribir nada: el navegador mide una sola vez.
    const cajas = new Map(elementos.map((uno) => [uno as Element, cajaDe(uno)]));
    antes.current = { columnas, semilla, cajas };
    // Al abrir, o al girar el celular, todo aparece ya en su sitio.
    const viajan = previo !== null && previo.columnas === columnas;
    const seMueven = conMovimiento();
    const revuelto = previo !== null && previo.semilla !== semilla;
    const partidas = elementos.map((uno) => {
      const llegada = cajas.get(uno)!;
      const partida = viajan ? partidaDe(uno, previo.cajas.get(uno), llegada) : { ...llegada, opacidad: 1 };
      if (seMueven || mismaCaja(partida, llegada)) return partida;
      return { ...llegada, opacidad: 0 };
    });
    for (const [i, uno] of elementos.entries()) {
      const enCurso = uno.getAnimations();
      for (const animacion of enCurso) animacion.cancel();
      const partida = partidas[i]!;
      const llegada = cajas.get(uno)!;
      if (mismaCaja(partida, llegada) && partida.opacidad === 1) continue;
      uno.animate(
        [
          {
            transformOrigin: "0 0",
            transform: `translate(${partida.x - llegada.x}px, ${partida.y - llegada.y}px) scale(${partida.ancho / llegada.ancho}, ${partida.alto / llegada.alto})`,
            opacity: partida.opacidad,
          },
          { transformOrigin: "0 0", transform: "none", opacity: 1 },
        ],
        {
          ...(!seMueven ? SIN_MOVERSE : revuelto ? AL_REVOLVER : AL_FILTRAR),
          // Lo que ya venía moviéndose sigue sin detenerse.
          delay: seMueven && revuelto && enCurso.length === 0 ? Math.min(i, 14) * 18 : 0,
          fill: "backwards",
        },
      );
    }
    // Solo al cambiar lo que hay o dónde va: `lugares` sale de lo mismo y conserva su identidad.
  }, [lista, claves, columnas, semilla, lugares]);
}

const cajaDe = ({ offsetLeft: x, offsetTop: y, offsetWidth: ancho, offsetHeight: alto }: HTMLElement): Caja => ({
  x, y, ancho, alto,
});

const mismaCaja = (una: Caja, otra: Caja) =>
  una.x === otra.x && una.y === otra.y && una.ancho === otra.ancho && una.alto === otra.alto;

/** Dónde y cómo se veía: si aún viajaba, a mitad de camino. Lo que acaba de llegar crece un poco desde su centro. */
function partidaDe(elemento: HTMLElement, caja: Caja | undefined, llegada: Caja): Partida {
  if (!caja) {
    const { x, y, ancho, alto } = llegada;
    return { x: x + ancho * 0.025, y: y + alto * 0.025, ancho: ancho * 0.95, alto: alto * 0.95, opacidad: 0 };
  }
  const { transform, opacity } = getComputedStyle(elemento);
  const { a, d, e, f } = new DOMMatrixReadOnly(transform);
  return { x: caja.x + e, y: caja.y + f, ancho: caja.ancho * a, alto: caja.alto * d, opacidad: Number(opacity) };
}

/** Hasta qué distancia del mouse se apartan las fotos, y cuánto como máximo, en píxeles. */
const ALCANCE = 420;
const EMPUJE = 12;

/** Con el mouse, las fotos cercanas se apartan un poco. El enlace no se mueve: el toque cae donde se apuntó. */
function useApartarse(lista: { current: HTMLUListElement | null }, columnas: number, filas: number, lugares: Lugar[]) {
  const apartadas = useRef(new Set<HTMLElement>());
  const cuadro = useRef(0);

  function reponer() {
    cancelAnimationFrame(cuadro.current);
    for (const foto of apartadas.current) foto.style.translate = "";
    apartadas.current.clear();
  }

  return {
    onPointerMove({ currentTarget, target, clientX, clientY, pointerType }: PointerEvent<HTMLElement>) {
      if (pointerType !== "mouse" || !conMovimiento()) return;
      // El mouse avisa más veces de las que se pinta: basta con la última de cada cuadro.
      cancelAnimationFrame(cuadro.current);
      cuadro.current = requestAnimationFrame(() => {
        if (!lista.current) return;
        // Se mide solo el collage: el sitio de cada foto dentro de él ya se sabe.
        const { left, top, width, height } = currentTarget.getBoundingClientRect();
        for (const [i, cosa] of [...lista.current.children].entries()) {
          const lugar = lugares[i];
          const foto = cosa.querySelector<HTMLElement>(".marco");
          if (!lugar || !foto) continue;
          const x = left + ((lugar.x + lugar.ancho / 2) / columnas) * width - clientX;
          const y = top + ((lugar.y + lugar.alto / 2) / filas) * height - clientY;
          const distancia = Math.hypot(x, y) || 1;
          if (distancia < ALCANCE && !cosa.contains(target as Node)) {
            const fuerza = (1 - distancia / ALCANCE) * EMPUJE;
            foto.style.translate = `${(x / distancia) * fuerza}px ${(y / distancia) * fuerza}px`;
            apartadas.current.add(foto);
          } else if (apartadas.current.delete(foto)) foto.style.translate = "";
        }
      });
    },
    onPointerLeave: reponer,
  };
}
