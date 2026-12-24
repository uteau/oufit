import sharp from "sharp";
import { expect, test } from "./app";

test.use({ etiquetador: "simulado" });

test("el detalle distingue lo que sugirió la IA de lo que fijó el dueño", async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByLabel("Elegir de la galería").setInputFiles({
    name: "prenda.jpg",
    mimeType: "image/jpeg",
    buffer: await sharp({ create: { width: 300, height: 400, channels: 3, background: "#a33" } })
      .jpeg()
      .toBuffer(),
  });
  await page.getByRole("link", { name: /^Abrigo, subida el/ }).click();
  const detalle = page.getByRole("dialog");
  const grupo = (nombre: string) => detalle.getByRole("group", { name: nombre });
  for (const nombre of ["Tipo", "Color principal", "Estilo", "Temporada"])
    await expect(grupo(nombre)).toHaveAccessibleName(/sugerencia de la IA/);
  await expect(detalle.getByLabel("Otoño")).toBeChecked();

  await detalle.getByLabel("Vestido").check();
  await detalle.getByLabel("Otoño").uncheck();
  // Tocar la misma opción que propuso la IA la da por buena.
  await detalle.getByLabel("Negro").click();

  for (const nombre of ["Tipo", "Color principal", "Temporada"])
    await expect(grupo(nombre)).not.toHaveAccessibleName(/sugerencia de la IA/);
  await expect(grupo("Estilo")).toHaveAccessibleName(/sugerencia de la IA/);

  await detalle.getByText("¿No te convence la foto?").click();
  await detalle.getByRole("button", { name: "Volver a procesar" }).click();
  await expect(detalle.getByText("Preparando la foto de catálogo…")).toBeHidden();
  await page.reload();
  for (const etiqueta of ["Vestido", "Negro", "Formal", "Invierno"])
    await expect(detalle.getByLabel(etiqueta)).toBeChecked();
  await expect(detalle.getByLabel("Otoño")).not.toBeChecked();
});
