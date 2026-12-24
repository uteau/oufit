import type { ChangeEvent } from "react";

interface PropsBotonDeFoto {
  texto: string;
  camara?: boolean;
  principal?: boolean;
  inactivo: boolean;
  alElegir: (foto: File) => void;
}

export function BotonDeFoto({ texto, camara, principal, inactivo, alElegir }: PropsBotonDeFoto) {
  function elegir(evento: ChangeEvent<HTMLInputElement>) {
    const foto = evento.target.files?.[0];
    // Vaciarlo permite volver a elegir la misma foto tras un error.
    evento.target.value = "";
    if (foto) alElegir(foto);
  }
  return (
    <label className={principal ? "boton principal" : "boton"}>
      {texto}
      {/* Nombrar los formatos hace que el iPhone convierta sus fotos HEIC a JPG al elegirlas. */}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture={camara ? "environment" : undefined}
        disabled={inactivo}
        onChange={elegir}
      />
    </label>
  );
}
