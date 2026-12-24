// También lo usa la interfaz: este módulo no debe depender de nada del servidor.

/** Las clases de cada tipo. Ninguna está en dos tipos: la clase basta para saber el tipo. */
export const CLASES = {
  superior: ["polera", "camisa", "blusa", "polo", "chaleco", "polerón", "top"],
  inferior: ["jean", "pantalón", "short", "falda", "calza"],
  vestido: ["vestido", "enterizo"],
  abrigo: ["chaqueta", "blazer", "abrigo", "impermeable", "cortavientos"],
  calzado: ["zapatillas", "zapatos", "botas", "sandalias", "tacos"],
  accesorio: ["bolso", "cinturón", "jockey", "sombrero", "bufanda", "gafas", "joyería"],
} as const;

/** Las etiquetas de una prenda y sus valores admitidos. */
export const VALORES = {
  tipo: ["superior", "inferior", "vestido", "abrigo", "calzado", "accesorio"],
  clase: Object.values(CLASES).flat(),
  color: [
    "negro", "blanco", "gris", "beige", "marrón", "rojo",
    "rosa", "naranja", "amarillo", "verde", "azul", "morado",
  ],
  estampado: ["liso", "rayas", "cuadros", "flores", "gráfico o logo", "otro"],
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

const tipoDeClase = (clase: ValorDe<"clase">) =>
  VALORES.tipo.find((tipo) => esDelTipo(clase, tipo))!;

/** Si la clase es de ese tipo. Sin tipo, ninguna lo es. */
export const esDelTipo = (clase: ValorDe<"clase">, tipo: ValorDe<"tipo"> | undefined) =>
  tipo !== undefined && (CLASES[tipo] as readonly string[]).includes(clase);

/** Si la prenda tiene una clase que no es de su tipo. */
export const sobraLaClase = ({ tipo, clase }: Etiquetas) =>
  clase !== null && !esDelTipo(clase.valor, tipo?.valor);

/**
 * Al fijar una clase, el dueño da por bueno su tipo: si siguiera siendo una sugerencia,
 * la IA podría cambiarlo y dejar la clase del dueño en un tipo ajeno.
 */
export const conSuTipo = (cambios: CambiosDeEtiquetas): CambiosDeEtiquetas =>
  cambios.clase ? { ...cambios, tipo: tipoDeClase(cambios.clase) } : cambios;

/** Una lista vacía deja el campo sin etiquetar. */
export const aEtiqueta = (valor: string | readonly string[], origen: Origen) =>
  Array.isArray(valor) && valor.length === 0 ? null : { valor, origen };

/** Cómo quedan las etiquetas cuando el dueño hace esos cambios. Las listas, en el orden de `VALORES`. */
export function conCambios(etiquetas: Etiquetas, cambios: CambiosDeEtiquetas): Etiquetas {
  const fijadas = Object.entries(conSuTipo(cambios)).map(([campo, valor]) => {
    const enOrden = Array.isArray(valor)
      ? VALORES[campo as Campo].filter((uno) => (valor as string[]).includes(uno))
      : valor;
    return [campo, aEtiqueta(enOrden, "dueno")];
  });
  const nuevas: Etiquetas = { ...etiquetas, ...Object.fromEntries(fijadas) };
  return sobraLaClase(nuevas) ? { ...nuevas, clase: null } : nuevas;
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
  clase: "Esa clase no está en la lista.",
  color: "Ese color no está en la lista.",
  estampado: "Ese estampado no está en la lista.",
  estilo: "Ese estilo no está en la lista.",
  temporadas: "Esa temporada no está en la lista.",
};
const enumerar = new Intl.ListFormat("es", { type: "conjunction" });

export const fueraDeLaLista = (campo: Campo) =>
  new EtiquetaNoAdmitida(
    `${NO_ESTA_EN_LA_LISTA[campo]} Elige entre ${enumerar.format(VALORES[campo])}.`,
  );

/** Lanza `EtiquetaNoAdmitida` si los cambios ponen una clase que no es del tipo de la prenda. */
export function comprobarClase({ tipo }: Etiquetas, cambios: CambiosDeEtiquetas): void {
  const { clase, tipo: vigente = tipo?.valor } = cambios;
  if (!clase || esDelTipo(clase, vigente)) return;
  throw new EtiquetaNoAdmitida(
    vigente
      ? `La clase ${clase} no es del tipo ${vigente}. Elige entre ${enumerar.format(CLASES[vigente])}.`
      : "Esta prenda aún no tiene tipo. Elige primero el tipo y después la clase.",
  );
}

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
      "Solo se pueden corregir el tipo, la clase, el color, el estampado, el estilo y las temporadas.",
    );
    if (!esAdmitido(campo, valor)) throw fueraDeLaLista(campo);
  }
  return datos;
}
