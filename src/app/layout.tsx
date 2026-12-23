import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./estilos.css";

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
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
