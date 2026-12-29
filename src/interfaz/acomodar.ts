/** Un número entre 0 y 1 distinto cada vez, pero siempre la misma serie para la misma semilla. */
export function azarDe(semilla: number): () => number {
  let s = semilla | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Un número que solo depende del texto. */
export function numeroDe(texto: string): number {
  let n = 2166136261;
  for (let i = 0; i < texto.length; i++) n = Math.imul(n ^ texto.charCodeAt(i), 16777619);
  return n >>> 0;
}

/** Todo se mide en celdas de 3:4, como las fotos: con el mismo ancho y alto en celdas, ninguna se recorta. */
export interface Lugar {
  x: number;
  y: number;
  lado: number;
}

export interface Acomodo {
  lugares: Lugar[];
  filas: number;
}

/** Con pocas cosas, los tamaños crecen y llenan la pantalla. */
const LADOS: Record<"angosto" | "ancho", Record<"una" | "pocas" | "varias" | "muchas", readonly number[]>> = {
  angosto: { una: [10], pocas: [8, 7, 5], varias: [7, 6, 5, 4], muchas: [7, 6, 5, 4] },
  ancho: { una: [10], pocas: [9, 8, 7], varias: [10, 8, 7, 5], muchas: [10, 8, 7, 6, 5, 4] },
};

/** El lado más pequeño: un sitio más angosto se queda libre. */
const MINIMO = 4;

/** Pone cada cosa en el primer sitio libre, con un tamaño al azar entre los que caben ahí. */
function probar(cuantas: number, columnas: number, lados: readonly number[], primero: number | null, azar: () => number): Acomodo {
  const filas: Uint8Array[] = [];
  const fila = (y: number) => (filas[y] ??= new Uint8Array(columnas));
  const ocupar = (x: number, y: number, ancho: number, alto: number) => {
    for (let j = 0; j < alto; j++) fila(y + j).fill(1, x, x + ancho);
  };
  const cabe = (x: number, y: number, lado: number) => {
    for (let j = 0; j < lado; j++) if (fila(y + j).subarray(x, x + lado).includes(1)) return false;
    return true;
  };
  let anterior = 0;
  let desde = 0;

  function ubicar(posibles: readonly number[]): Lugar {
    while (!fila(desde).includes(0)) desde++;
    for (let y = desde; ; y++)
      for (let x = 0; x < columnas; x++) {
        if (fila(y)[x]) continue;
        const fin = fila(y).indexOf(1, x);
        const libre = (fin === -1 ? columnas : fin) - x;
        // Un sitio angosto a veces se deja pasar: si no, las columnas quedan fijas hasta abajo.
        if (libre < MINIMO || (libre < columnas && libre <= MINIMO + 1 && azar() < 0.35)) {
          ocupar(x, y, libre, 1);
          continue;
        }
        const caben = posibles.filter((l) => (l === libre || libre - l >= MINIMO) && cabe(x, y, l));
        // Dos seguidas del mismo tamaño ya parecen una cuadrícula.
        const otros = caben.filter((l) => l !== anterior);
        const elegibles = otros.length > 0 ? otros : caben;
        if (elegibles.length === 0) {
          ocupar(x, y, 1, 1);
          continue;
        }
        const lado = elegibles[Math.floor(azar() * elegibles.length)]!;
        anterior = lado;
        ocupar(x, y, lado, lado);
        return { x, y, lado };
      }
  }

  const lugares = Array.from({ length: cuantas }, (_, i) =>
    ubicar(i === 0 && primero !== null ? [primero] : lados),
  );
  return { lugares, filas: Math.max(0, ...lugares.map(({ y, lado }) => y + lado)) };
}

/** Más alto cuantos más tamaños mezcla, menos filas parejas forma y menos hueco deja. */
function nota({ lugares, filas }: Acomodo, columnas: number): number {
  const veces = new Map<number, number>();
  for (const { lado } of lugares) veces.set(lado, (veces.get(lado) ?? 0) + 1 / lugares.length);
  const variedad = [...veces.values()].reduce((suma, v) => suma - v * Math.log(v), 0);
  const llenas = lugares.reduce((suma, { lado }) => suma + lado * lado, 0);
  const parejas = lugares.filter((uno, i) => {
    const previo = lugares[i - 1];
    return previo?.y === uno.y && previo.lado === uno.lado;
  }).length;
  return llenas / (filas * columnas) + 0.35 * variedad - (0.6 * parejas) / lugares.length;
}

/**
 * Dónde va cada cosa del collage, en su orden. La misma semilla da siempre el mismo acomodo.
 * `primero` es el lado de la primera, si no se deja al azar.
 */
export function acomodar(cuantas: number, columnas: number, semilla: number, primero: number | null = null): Acomodo {
  if (cuantas === 0) return { lugares: [], filas: 0 };
  const grupo = cuantas === 1 ? "una" : cuantas <= 4 ? "pocas" : cuantas <= 9 ? "varias" : "muchas";
  const lados = LADOS[columnas > 12 ? "ancho" : "angosto"][grupo];
  const azar = azarDe(semilla);
  const intentos = Array.from({ length: cuantas > 30 ? 15 : 60 }, () =>
    probar(cuantas, columnas, lados, primero, azar),
  );
  return intentos.reduce((mejor, uno) => (nota(uno, columnas) > nota(mejor, columnas) ? uno : mejor));
}
