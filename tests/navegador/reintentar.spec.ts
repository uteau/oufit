import type { Page } from "@playwright/test";
import sharp from "sharp";
import { expect, irAOufits, test } from "./app";

// Falla la primera vez que lee la inspo. Después ve un blazer y un jockey negros.
test.use({ etiquetador: "simulado", estilista: "simulado-inestable" });

const elegir = async (page: Page, background: string) =>
  page.getByLabel("Elegir de la galería").setInputFiles({
    name: "foto.jpg",
    mimeType: "image/jpeg",
    buffer: await sharp({ create: { width: 600, height: 800, channels: 3, background } }).jpeg().toBuffer(),
  });

/** Un clóset con una chaqueta negra y un impermeable verde, y una inspo que no se pudo leer. */
async function recrearSinLeer(page: Page, url: string) {
  await page.goto(url);
  const prendas = page.getByRole("link", { name: /^Abrigo, subida el/ });
  for (const [i, color] of ["#a33", "#3a3"].entries()) {
    await elegir(page, color);
    await expect(prendas).toHaveCount(i + 1);
  }
  const { prendas: [verde] } = await (await page.request.get(`${url}/api/prendas`)).json();
  await page.request.patch(`${url}/api/prendas/${verde.id}/etiquetas`, {
    data: { clase: "impermeable", color: "verde" },
  });
  await irAOufits(page);
  await elegir(page, "#33a");
  await page.getByRole("button", { name: "Recrear" }).click();
  await expect(page.getByText("No pudimos leer tu inspo. Se alcanzó el límite")).toBeVisible();
}

test("reintentar no vuelve a subir la inspo, y el oufit sale con el teclado", async ({ page, app }) => {
  await recrearSinLeer(page, app.url);
  const oufit = page.getByRole("article");
  const reintentar = oufit.getByRole("button", { name: "Reintentar" });
  await expect(reintentar).toBeInViewport();
  await expect(page.getByRole("button", { name: "Guardar" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  // Al desaparecer el botón, el foco pasa al título.
  await reintentar.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Buscando en tu clóset…")).toBeVisible();
  await expect(oufit.getByRole("heading")).toBeFocused();
  await expect(oufit.getByRole("listitem").first()).toContainText("Chaqueta en vez de blazer");
  await expect(reintentar).toHaveCount(0);

  await page.getByRole("button", { name: "Guardar" }).click();
  await page.getByRole("link", { name: /^Oufit del/ }).click();
  const guardado = page.getByRole("dialog", { name: /^Oufit del/ });
  await expect(guardado).toContainText("Chaqueta en vez de blazer");
  await expect(guardado.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
});

test("si no se puede reintentar, lo dice y se puede volver a probar", async ({ page, app }) => {
  await recrearSinLeer(page, app.url);
  const oufit = page.getByRole("article");
  const reintentar = oufit.getByRole("button", { name: "Reintentar" });
  await page.route("**/reintento", (ruta) => ruta.abort());
  await reintentar.click();
  await expect(page.getByText("No pudimos conectar con oufit")).toBeInViewport();
  await page.unroute("**/reintento");
  await reintentar.click();
  await expect(oufit).toContainText("Chaqueta en vez de blazer");
  await expect(page.getByText("No pudimos conectar con oufit")).toHaveCount(0);
});
