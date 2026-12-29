/** Si el dueño no pidió menos movimiento en su dispositivo. */
export const conMovimiento = () => !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Dónde estaba la foto que se tocó, para que el detalle crezca desde ahí. */
let origen: DOMRect | null = null;

export function recordarOrigen(foto: Element | null): void {
  origen = foto?.getBoundingClientRect() ?? null;
}

/** La foto del detalle crece desde la que se tocó. Si se entró por la dirección, aparece sin más. */
export function crecerDesdeElOrigen(foto: HTMLElement): void {
  const desde = origen;
  origen = null;
  if (!desde || !conMovimiento()) return;
  const hasta = foto.getBoundingClientRect();
  // La foto se ve entera dentro de su cuadro: lo que cuenta es su alto visible, en 3:4.
  const altoVisible = ({ width, height }: DOMRect) => Math.min(height, (width * 4) / 3);
  const x = desde.left + desde.width / 2 - (hasta.left + hasta.width / 2);
  const y = desde.top + desde.height / 2 - (hasta.top + hasta.height / 2);
  foto.animate(
    [{ transform: `translate(${x}px, ${y}px) scale(${altoVisible(desde) / altoVisible(hasta)})` }, { transform: "none" }],
    { duration: 380, easing: "cubic-bezier(0.2, 0.9, 0.3, 1)" },
  );
}
