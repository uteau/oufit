import type { NextConfig } from "next";

const config: NextConfig = {
  // Las pruebas de navegador compilan aparte para no pisar la app que esté encendida.
  distDir: process.env.OUFIT_COMPILACION || ".next",
};

export default config;
