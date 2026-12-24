/**
 * Las etiquetas de una prenda y sus valores admitidos.
 * También lo usa la interfaz: no debe depender de nada del servidor.
 */
export const VALORES = {
  tipo: ["superior", "inferior", "vestido", "abrigo", "calzado", "accesorio"],
  color: [
    "negro", "blanco", "gris", "beige", "marrón", "rojo",
    "rosa", "naranja", "amarillo", "verde", "azul", "morado",
  ],
  estilo: ["casual", "formal", "deportivo", "elegante"],
  temporadas: ["primavera", "verano", "otoño", "invierno"],
} as const;

export type Campo = keyof typeof VALORES;
export const CAMPOS = Object.keys(VALORES) as Campo[];

export type ValorDe<C extends Campo> = (typeof VALORES)[C][number];

/** Quién decidió una etiqueta. La IA nunca cambia las del dueño. */
export type Origen = "dueno" | "ia";

/** Lo que vale cada etiqueta. Solo las temporadas admiten varios valores. */
export type ValorDeEtiqueta<C extends Campo> = C extends "temporadas" ? ValorDe<C>[] : ValorDe<C>;

export const admiteVarios = (campo: Campo) => campo === "temporadas";

/** Un campo en null está sin etiquetar. */
export type Etiquetas = {
  [C in Campo]: { valor: ValorDeEtiqueta<C>; origen: Origen } | null;
};

/** Un campo ausente no cambia. Una lista de temporadas vacía las quita. */
export type CambiosDeEtiquetas = { [C in Campo]?: ValorDeEtiqueta<C> };

/** Una lista vacía deja el campo sin etiquetar. */
export const aEtiqueta = (valor: string | readonly string[], origen: Origen) =>
  Array.isArray(valor) && valor.length === 0 ? null : { valor, origen };

/** Cómo quedan las etiquetas cuando el dueño hace esos cambios. Las listas, en el orden de `VALORES`. */
export function conCambios(etiquetas: Etiquetas, cambios: CambiosDeEtiquetas): Etiquetas {
  const fijadas = Object.entries(cambios).map(([campo, valor]) => {
    const enOrden = Array.isArray(valor)
      ? VALORES[campo as Campo].filter((uno) => (valor as string[]).includes(uno))
      : valor;
    return [campo, aEtiqueta(enOrden, "dueno")];
  });
  return { ...etiquetas, ...Object.fromEntries(fijadas) };
}

/** Si `valor`, venga de donde venga, se puede guardar en ese campo. */
export function esAdmitido(campo: Campo, valor: unknown): boolean {
  const admitidos: readonly unknown[] = VALORES[campo];
  return admiteVarios(campo)
    ? Array.isArray(valor) && valor.every((uno) => admitidos.includes(uno))
    : admitidos.includes(valor);
}

/** Lo que propone un Etiquetador. El clóset descarta lo que no esté en las listas. */
export type Sugerencias = { [C in Campo]?: unknown };

/** Lo que se puede guardar de unas sugerencias. Un campo sin valores admitidos queda ausente. */
export function soloAdmitidas(sugerencias: Sugerencias): CambiosDeEtiquetas {
  const admitidas = CAMPOS.flatMap((campo) => {
    const valor = sugerencias[campo];
    // De una lista se conserva lo que sirva: una temporada desconocida no estropea las demás.
    const util =
      admiteVarios(campo) && Array.isArray(valor)
        ? valor.filter((uno) => esAdmitido(campo, [uno]))
        : valor;
    return esAdmitido(campo, util) ? [[campo, util]] : [];
  });
  return Object.fromEntries(admitidas) as CambiosDeEtiquetas;
}

/** Su mensaje está en español y se le muestra al dueño tal cual. */
export class EtiquetaNoAdmitida extends Error {}

const NO_ESTA_EN_LA_LISTA: Record<Campo, string> = {
  tipo: "Ese tipo no está en la lista.",
  color: "Ese color no está en la lista.",
  estilo: "Ese estilo no está en la lista.",
  temporadas: "Esa temporada no está en la lista.",
};
const enumerar = new Intl.ListFormat("es", { type: "conjunction" });

export const fueraDeLaLista = (campo: Campo) =>
  new EtiquetaNoAdmitida(
    `${NO_ESTA_EN_LA_LISTA[campo]} Elige entre ${enumerar.format(VALORES[campo])}.`,
  );

/** El campo con ese nombre. Si no existe, lanza `EtiquetaNoAdmitida` con ese mensaje. */
export function campoDe(nombre: string, siNoExiste: string): Campo {
  const campo = CAMPOS.find((c) => c === nombre);
  if (!campo) throw new EtiquetaNoAdmitida(siNoExiste);
  return campo;
}

/** Comprueba datos de fuera. Lanza `EtiquetaNoAdmitida` con el primer problema. */
export function leerCambios(datos: unknown): CambiosDeEtiquetas {
  if (typeof datos !== "object" || datos === null || Array.isArray(datos))
    throw new EtiquetaNoAdmitida("No entendimos las etiquetas. Inténtalo de nuevo.");
  for (const [nombre, valor] of Object.entries(datos)) {
    const campo = campoDe(
      nombre,
      "Solo se pueden corregir el tipo, el color, el estilo y las temporadas.",
    );
    if (!esAdmitido(campo, valor)) throw fueraDeLaLista(campo);
  }
  return datos;
}
