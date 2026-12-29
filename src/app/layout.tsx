import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import "./estilos.css";

/** Van incluidas en la app: los celulares no las traen. */
const titulos = localFont({
  src: "./fuentes/young-serif.woff2",
  weight: "400",
  variable: "--letra-titulos",
  adjustFontFallback: "Times New Roman",
});

const textos = localFont({
  src: "./fuentes/figtree.woff2",
  weight: "300 900",
  variable: "--letra-textos",
});

export const metadata: Metadata = {
  title: "oufit",
  description: "Tu clóset, foto por foto.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0f3b2e",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="es" className={`${titulos.variable} ${textos.variable}`}>
      <body>{children}</body>
    </html>
  );
}
