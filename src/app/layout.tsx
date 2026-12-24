import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import "./estilos.css";

/** Va incluida en la app: los celulares no traen una letra de este estilo. */
const revista = localFont({
  src: "./fuentes/bodoni-moda.woff2",
  weight: "400 900",
  variable: "--letra-revista",
  adjustFontFallback: "Times New Roman",
});

export const metadata: Metadata = {
  title: "oufit",
  description: "Tu clóset, foto por foto.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#ffffff",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="es" className={revista.variable}>
      <body>{children}</body>
    </html>
  );
}
