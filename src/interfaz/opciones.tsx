import { VALORES, type Campo, type ValorDe } from "@/closet/etiquetas";
import { conMayuscula, TITULOS } from "./textos";

const MUESTRAS: Record<ValorDe<"color">, string> = {
  negro: "#1b1b1b",
  blanco: "#ffffff",
  gris: "#8f8f8f",
  beige: "#dcc9a6",
  marrón: "#6f4426",
  rojo: "#c4261d",
  rosa: "#ee9fb7",
  naranja: "#ea7a1f",
  amarillo: "#f1cc35",
  verde: "#3b7d45",
  azul: "#2c56a3",
  morado: "#71418f",
};

interface PropsOpciones<C extends Campo> {
  campo: C;
  /** Si no se ofrecen todos los de la etiqueta. */
  valores?: readonly ValorDe<C>[];
  /** Qué decir si no hay ninguno que ofrecer. */
  siNoHay?: string;
  /** Si no basta con el nombre de la etiqueta. */
  titulo?: string;
  nota?: string;
  /** Si se pueden elegir varios a la vez. */
  varios?: boolean;
  /** Si los elegidos los propuso la IA y el dueño aún no los ha fijado. */
  sugeridos?: boolean;
  elegidos: readonly ValorDe<C>[];
  alElegir: (valor: ValorDe<C>) => void;
}

/** Los valores de una etiqueta, para elegir con un toque. */
export function Opciones<C extends Campo>({
  campo, valores = VALORES[campo], siNoHay, titulo = TITULOS[campo], nota, varios, sugeridos,
  elegidos, alElegir,
}: PropsOpciones<C>) {
  // Elegir la opción que propuso la IA no la cambia, pero el dueño la da por buena.
  function confirmar(valor: ValorDe<C>) {
    if (sugeridos && !varios && elegidos.includes(valor)) alElegir(valor);
  }
  return (
    <fieldset className="opciones" data-sugeridos={sugeridos}>
      <legend>
        {titulo}
        {nota && <span className="nota"> ({nota})</span>}
        {sugeridos && <span className="nota"> · sugerencia de la IA</span>}
      </legend>
      {valores.length === 0 && <p className="nota">{siNoHay}</p>}
      {valores.map((valor) => (
        <label key={valor} className="opcion">
          <input
            type={varios ? "checkbox" : "radio"}
            name={campo}
            checked={elegidos.includes(valor)}
            onChange={() => alElegir(valor)}
            onClick={() => confirmar(valor)}
            // Con el teclado, una opción ya marcada no lanza "click".
            onKeyDown={({ key }) => {
              if (key === " " || key === "Enter") confirmar(valor);
            }}
          />
          {campo === "color" && (
            <span
              className="muestra"
              style={{ background: MUESTRAS[valor as keyof typeof MUESTRAS] }}
            />
          )}
          {conMayuscula(valor)}
        </label>
      ))}
    </fieldset>
  );
}
