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

/** Todo se mide en celdas de 3:4, como las fotos. */
interface Sitio {
  x: number;
  y: number;
  lado: number;
}

/** El sitio y lo que creció para no dejar huecos: ahí se ve más fondo, y la foto sigue entera. */
export interface Lugar {
  x: number;
  y: number;
  ancho: number;
  alto: number;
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
function probar(cuantas: number, columnas: number, lados: readonly number[], primero: number | null, azar: () => number): Sitio[] {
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

  function ubicar(posibles: readonly number[]): Sitio {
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

  return Array.from({ length: cuantas }, (_, i) =>
    ubicar(i === 0 && primero !== null ? [primero] : lados),
  );
}

/** Cuánto puede crecer una foto, según su lado: más allá, se vería perdida en su fondo. */
const MAS_ANCHO = 1.4;
const MAS_ALTO = 1.7;

/** Cada foto crece hacia los huecos que toca. `vacias` son las celdas que nadie pudo llenar. */
function crecer(sitios: Sitio[], columnas: number, portada: boolean): Acomodo & { vacias: number } {
  const filas = Math.max(...sitios.map(({ y, lado }) => y + lado));
  const ocupada = new Uint8Array(columnas * filas);
  const libre = (x: number, y: number, ancho: number, alto: number) => {
    if (x < 0 || y < 0 || x + ancho > columnas || y + alto > filas) return false;
    for (let j = y; j < y + alto; j++)
      if (ocupada.subarray(j * columnas + x, j * columnas + x + ancho).includes(1)) return false;
    return true;
  };
  const ocupar = (x: number, y: number, ancho: number, alto: number) => {
    for (let j = y; j < y + alto; j++) ocupada.fill(1, j * columnas + x, j * columnas + x + ancho);
  };
  const lugares = sitios.map(({ x, y, lado }) => ({ x, y, ancho: lado, alto: lado }));
  for (const { x, y, ancho, alto } of lugares) ocupar(x, y, ancho, alto);

  // De a una celda por vuelta: así el hueco se reparte entre las que lo rodean.
  // Una sola no tiene vecinas: se queda en 3:4.
  for (let cambio = sitios.length > 1; cambio; ) {
    cambio = false;
    for (const [i, lugar] of lugares.entries()) {
      // La inspo puede tener cualquier color de fondo: estirarla se notaría.
      if (portada && i === 0) continue;
      const { lado } = sitios[i]!;
      const { x, y, ancho, alto } = lugar;
      if (alto < lado * MAS_ALTO && libre(x, y + alto, ancho, 1)) {
        ocupar(x, y + alto, ancho, 1);
        lugar.alto++;
      } else if (alto < lado * MAS_ALTO && libre(x, y - 1, ancho, 1)) {
        ocupar(x, y - 1, ancho, 1);
        lugar.y--;
        lugar.alto++;
      } else if (ancho < lado * MAS_ANCHO && libre(x + ancho, y, 1, alto)) {
        ocupar(x + ancho, y, 1, alto);
        lugar.ancho++;
      } else if (ancho < lado * MAS_ANCHO && libre(x - 1, y, 1, alto)) {
        ocupar(x - 1, y, 1, alto);
        lugar.x--;
        lugar.ancho++;
      } else continue;
      cambio = true;
    }
  }
  return { lugares, filas, vacias: ocupada.reduce((suma, una) => suma + 1 - una, 0) };
}

/** Más alto cuantos más tamaños mezcla y menos filas parejas forma. Un hueco pesa más que todo eso. */
function nota(sitios: Sitio[], { filas, vacias }: { filas: number; vacias: number }, columnas: number): number {
  const veces = new Map<number, number>();
  for (const { lado } of sitios) veces.set(lado, (veces.get(lado) ?? 0) + 1 / sitios.length);
  const variedad = [...veces.values()].reduce((suma, v) => suma - v * Math.log(v), 0);
  const parejas = sitios.filter((uno, i) => {
    const previo = sitios[i - 1];
    return previo?.y === uno.y && previo.lado === uno.lado;
  }).length;
  return 0.35 * variedad - (0.6 * parejas) / sitios.length - (4 * vacias) / (filas * columnas);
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
  let mejor: Acomodo = { lugares: [], filas: 0 };
  let suNota = -Infinity;
  for (let i = 0; i < (cuantas > 30 ? 30 : 150); i++) {
    const sitios = probar(cuantas, columnas, lados, primero, azar);
    const uno = crecer(sitios, columnas, primero !== null);
    const suya = nota(sitios, uno, columnas);
    if (suya > suNota) [mejor, suNota] = [uno, suya];
  }
  return mejor;
}
