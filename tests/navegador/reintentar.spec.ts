import type { Page } from "@playwright/test";
import sharp from "sharp";
import { expect, test } from "./app";

// Falla la primera vez que lee la inspo y la primera que compara. Ve un blazer y un jockey negros.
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
  await page.getByRole("link", { name: "Oufits" }).click();
  await elegir(page, "#33a");
  await page.getByRole("button", { name: "Recrear" }).click();
  await expect(page.getByText("No pudimos leer tu inspo. Se alcanzó el límite")).toBeVisible();
}

const SIN_COMPARAR = "Elegidas sin comparar las fotos.";

test("reintentar tras cada fallo, sin volver a subir la inspo, y avisar antes de sustituir lo elegido a mano", async ({ page, app }) => {
  await recrearSinLeer(page, app.url);
  const oufit = page.getByRole("article");
  const reintentar = oufit.getByRole("button", { name: "Reintentar" });
  await expect(reintentar).toBeInViewport();
  await expect(page.getByRole("button", { name: "Guardar" })).toHaveCount(0);

  // Solo con el teclado: al desaparecer el botón, el foco pasa al título.
  await reintentar.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Buscando en tu clóset…")).toBeVisible();
  await expect(oufit.getByRole("heading")).toBeFocused();
  await expect(oufit.getByText(SIN_COMPARAR)).toBeVisible();
  await expect(oufit).toContainText("Gemini no está disponible");
  await expect(oufit.getByRole("listitem").first()).toContainText("Chaqueta en vez de blazer");
  await expect(reintentar).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await oufit.getByRole("button", { name: /^Chaqueta/ }).click();
  const hoja = page.getByRole("dialog");
  await hoja.getByRole("button", { name: /Impermeable/ }).click();
  await expect(hoja).toBeHidden();
  await reintentar.click();
  const pregunta = oufit.getByRole("group", { name: /Reintentar sustituye las prendas que cambiaste a mano/ });
  await expect(pregunta.getByRole("button", { name: "Cancelar" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(reintentar).toBeFocused();
  await expect(oufit).toContainText("Impermeable en vez de blazer");

  // También después de guardarlo.
  await page.getByRole("button", { name: "Guardar" }).click();
  await page.getByRole("link", { name: /^Oufit del/ }).click();
  const guardado = page.getByRole("dialog", { name: /^Oufit del/ });
  await guardado.getByRole("button", { name: "Reintentar" }).click();
  await guardado.getByRole("button", { name: "Sí, reintentar" }).click();
  await expect(guardado.getByText("Buscando en tu clóset…")).toBeVisible();
  await expect(guardado).toContainText("Chaqueta en vez de blazer");
  await expect(guardado.getByText(SIN_COMPARAR)).toHaveCount(0);
  await expect(guardado.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
});

test("si no se puede reintentar, lo dice; y si se cambió en otro dispositivo, pregunta antes", async ({ page, app }) => {
  await recrearSinLeer(page, app.url);
  const oufit = page.getByRole("article");
  const reintentar = oufit.getByRole("button", { name: "Reintentar" });
  await page.route("**/reintento*", (ruta) => ruta.abort());
  await reintentar.click();
  await expect(page.getByText("No pudimos conectar con oufit")).toBeInViewport();
  await page.unroute("**/reintento*");
  await reintentar.click();
  await expect(oufit.getByText(SIN_COMPARAR)).toBeVisible();

  const { sinGuardar: { id } } = await (await page.request.get(`${app.url}/api/oufits`)).json();
  await page.request.put(`${app.url}/api/oufits/${id}/piezas/0`, { data: { prenda: null } });
  await reintentar.click();
  await expect(page.getByText("Cambiaste prendas de este oufit a mano")).toBeInViewport();
  await expect(oufit).toContainText("Quitaste esta prenda");
  await reintentar.click();
  await oufit.getByRole("button", { name: "Sí, reintentar" }).click();
  await expect(oufit).toContainText("Chaqueta en vez de blazer");
  await expect(oufit.getByText(SIN_COMPARAR)).toHaveCount(0);
});

test("si el reintento falla con el oufit ya cerrado, se avisa en la lista y no al volver a abrirlo", async ({ page, app }) => {
  await recrearSinLeer(page, app.url);
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByText(SIN_COMPARAR)).toBeVisible();
  await page.getByRole("button", { name: "Guardar" }).click();
  const enlace = page.getByRole("link", { name: /^Oufit del/ });
  await enlace.click();
  const guardado = page.getByRole("dialog", { name: /^Oufit del/ });
  const pausa = Promise.withResolvers<void>();
  await page.route("**/reintento*", async (ruta) => {
    await pausa.promise;
    await ruta.abort();
  });
  await guardado.getByRole("button", { name: "Reintentar" }).click();
  await guardado.getByRole("button", { name: "Volver a tus oufits" }).click();
  await expect(guardado).toBeHidden();
  pausa.resolve();
  await expect(page.getByText("No pudimos reintentar el oufit. No pudimos conectar")).toBeInViewport();

  await enlace.click();
  await expect(guardado.getByRole("button", { name: "Reintentar" })).toBeVisible();
  await expect(page.getByText("No pudimos conectar")).toHaveCount(0);

  // Un aviso que ya se leyó tampoco espera a la próxima vez.
  await guardado.getByRole("button", { name: "Reintentar" }).click();
  await expect(guardado.getByText("No pudimos conectar")).toBeVisible();
  await guardado.getByRole("button", { name: "Volver a tus oufits" }).click();
  await enlace.click();
  await expect(guardado.getByRole("button", { name: "Reintentar" })).toBeVisible();
  await expect(page.getByText("No pudimos conectar")).toHaveCount(0);
});
