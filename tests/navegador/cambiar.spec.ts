import type { Page } from "@playwright/test";
import sharp from "sharp";
import { expect, test } from "./app";

// La inspo simulada tiene un blazer y un jockey negros.
test.use({ etiquetador: "simulado", estilista: "simulado" });

const elegir = async (page: Page, background: string) =>
  page.getByLabel("Elegir de la galería").setInputFiles({
    name: "foto.jpg",
    mimeType: "image/jpeg",
    buffer: await sharp({ create: { width: 600, height: 800, channels: 3, background } }).jpeg().toBuffer(),
  });

/** Un clóset con una chaqueta y un impermeable, y un oufit que lleva la chaqueta. */
async function recrear(page: Page, url: string) {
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
  await expect(page.getByText("1 de 2 piezas, con tu ropa")).toBeVisible();
  return verde.id as string;
}

const guardar = async (page: Page) => {
  await page.getByRole("button", { name: "Guardar" }).click();
  await page.getByRole("link", { name: /^Oufit del/ }).click();
};

test("cambiar y quitar prendas de un oufit nuevo y de uno guardado, que queda como se dejó", async ({ page, app }) => {
  await recrear(page, app.url);
  const nuevo = page.getByRole("article", { name: "Tu oufit" });
  const hoja = page.getByRole("dialog", { name: /una prenda|la prenda/ });

  await nuevo.getByRole("button", { name: /^Chaqueta/ }).click();
  await expect(hoja.getByText("En la inspo: un blazer negro")).toBeVisible();
  await expect(hoja.getByRole("heading")).toHaveText(["Cambiar la prenda", "Las más parecidas", "Otras de tipo abrigo"]);
  await expect(hoja.getByRole("listitem")).toHaveText([/Chaqueta.*Puesta ahora/, /Impermeable/]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  // "Atrás" cierra solo la hoja, sin preguntar si se descarta el oufit.
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(nuevo).toContainText("Chaqueta en vez de blazer");

  await nuevo.getByRole("button", { name: /^Chaqueta/ }).click();
  await hoja.getByRole("button", { name: /Impermeable/ }).click();
  await expect(hoja).toBeHidden();
  await expect(nuevo).toContainText("Impermeable en vez de blazer, verde en vez de negro");

  // El accesorio no tiene con qué llenarse.
  await nuevo.getByRole("button", { name: /Te falta un jockey negro/ }).click();
  await expect(hoja.getByText("No tienes otra prenda de tipo accesorio para poner aquí.")).toBeVisible();
  await expect(hoja.getByRole("button", { name: "Quitar del oufit" })).toHaveCount(0);
  await hoja.getByRole("button", { name: "Cancelar" }).click();
  await expect(hoja).toBeHidden();

  await guardar(page);
  const guardado = page.getByRole("dialog", { name: /^Oufit del/ });
  await expect(guardado).toContainText("Impermeable en vez de blazer");
  await guardado.getByRole("button", { name: /Impermeable/ }).click();
  await hoja.getByRole("button", { name: "Quitar del oufit" }).click();
  await expect(hoja).toBeHidden();
  await expect(guardado).toContainText("0 de 2 piezas");
  await page.reload();
  await expect(guardado.getByRole("listitem").first()).toContainText("Quitaste esta prendaEn la inspo: un blazer negro");

  // La hoja sigue abierta al recargar, encima del oufit, y "atrás" vuelve a él.
  await guardado.getByRole("button", { name: /Quitaste esta prenda/ }).click();
  await expect(hoja.getByRole("listitem")).toHaveCount(2);
  await page.reload();
  await hoja.getByRole("button", { name: /Chaqueta/ }).click();
  await expect(hoja).toBeHidden();
  await expect(guardado).toContainText("1 de 2 piezas");
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Oufit del/ })).toContainText("1 de 2 piezas");
});

test("con el teclado se cambia y se quita una prenda sin perder el foco", async ({ page, app }) => {
  await recrear(page, app.url);
  const pieza = page.getByRole("article").getByRole("button").first();
  await pieza.focus();
  await page.keyboard.press("Enter");
  const hoja = page.getByRole("dialog");
  await expect(hoja.getByRole("heading", { name: "Cambiar la prenda" })).toBeFocused();
  await expect(hoja.getByRole("listitem")).toHaveCount(2);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(hoja.getByRole("button", { name: /Impermeable/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(hoja).toBeHidden();
  await expect(pieza).toBeFocused();
  await expect(pieza).toContainText("Impermeable en vez de blazer");

  await page.keyboard.press("Enter");
  await expect(hoja.getByRole("listitem")).toHaveCount(2);
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
  await expect(hoja.getByRole("button", { name: "Quitar del oufit" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(hoja).toBeHidden();
  await expect(pieza).toBeFocused();
  await expect(pieza).toContainText("Quitaste esta prenda");
  await page.keyboard.press("Enter");
  await expect(hoja.getByRole("heading", { name: "Elegir una prenda" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(hoja).toBeHidden();
  await expect(pieza).toBeFocused();
});

test("si el cambio falla o el clóset cambió en otro dispositivo, lo dice y se puede elegir otra", async ({ page, app }) => {
  const impermeable = await recrear(page, app.url);
  const pieza = page.getByRole("article").getByRole("button").first();
  const hoja = page.getByRole("dialog");
  await pieza.click();
  const deImpermeable = hoja.getByRole("button", { name: /Impermeable/ });
  await expect(deImpermeable).toBeVisible();

  await page.route("**/piezas/0", (ruta) => ruta.abort());
  await deImpermeable.click();
  await expect(hoja.getByText("No pudimos conectar con oufit")).toBeInViewport();
  await page.unroute("**/piezas/0");

  await page.request.delete(`${app.url}/api/prendas/${impermeable}`);
  await deImpermeable.click();
  await expect(hoja.getByText("Esa prenda no está en tu clóset. Elige otra.")).toBeInViewport();
  await expect(deImpermeable).toHaveCount(0);
  await hoja.getByRole("button", { name: "Quitar del oufit" }).click();
  await expect(pieza).toContainText("Quitaste esta prenda");

  // El oufit desaparece con la hoja abierta: se explica y no queda nada encima.
  await pieza.click();
  await expect(hoja.getByRole("listitem")).toHaveCount(1);
  const { sinGuardar } = await (await page.request.get(`${app.url}/api/oufits`)).json();
  await page.request.delete(`${app.url}/api/oufits/${sinGuardar.id}`);
  await hoja.getByRole("button", { name: /Chaqueta/ }).click();
  await expect(page.getByText("No encontramos ese oufit.")).toBeVisible();
  await expect(hoja).toHaveCount(0);
  await expect(page).not.toHaveURL(/pieza=/);
});

test("antes de borrar una prenda se dice en cuántos oufits guardados está, y después queda un hueco", async ({ page, app }) => {
  await recrear(page, app.url);
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("heading", { name: "Tus oufits" })).toBeVisible();
  await page.getByRole("link", { name: "Clóset" }).click();
  const prendas = page.getByRole("link", { name: /^Abrigo, subida el/ });
  const detalle = page.getByRole("dialog");
  const borrar = detalle.getByRole("button", { name: "Borrar" });

  await prendas.first().click();
  await borrar.click();
  await expect(detalle.getByText("¿Borrar esta prenda y todas sus fotos? No se puede deshacer.")).toBeVisible();
  await page.goBack();

  // La lista del clóset es de antes de guardar el oufit: la pregunta usa el número de ahora.
  await prendas.last().click();
  await page.route("**/api/prendas/*", (ruta) => ruta.abort());
  await borrar.click();
  await expect(detalle.getByText("No pudimos conectar con oufit")).toBeVisible();
  await expect(borrar).toBeFocused();
  await page.unroute("**/api/prendas/*");
  await borrar.click();
  await expect(detalle.getByText("Está en 1 oufit guardado, que quedará con un hueco.")).toBeVisible();
  await expect(detalle.getByRole("button", { name: "Cancelar" })).toBeFocused();
  await detalle.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(detalle).toBeHidden();

  await page.getByRole("link", { name: "Oufits" }).click();
  await page.getByRole("link", { name: /^Oufit del/ }).click();
  await detalle.getByRole("button", { name: /Borraste esta prenda/ }).click();
  const hoja = page.getByRole("dialog", { name: "Elegir una prenda" });
  await hoja.getByRole("button", { name: /Impermeable/ }).click();
  await expect(hoja).toBeHidden();
  await expect(detalle).toContainText("Impermeable en vez de blazer");
});

test("un oufit guardado que se borró en otro dispositivo se cierra, sin dejar pasos de más hacia atrás", async ({ page, app }) => {
  await recrear(page, app.url);
  await guardar(page);
  const guardado = page.getByRole("dialog", { name: /^Oufit del/ });
  await guardado.getByRole("button", { name: /^Chaqueta/ }).click();
  const hoja = page.getByRole("dialog", { name: "Cambiar la prenda" });
  await expect(hoja.getByRole("listitem")).toHaveCount(2);
  const { guardados: [{ id }] } = await (await page.request.get(`${app.url}/api/oufits`)).json();
  await page.request.delete(`${app.url}/api/oufits/${id}`);
  await hoja.getByRole("button", { name: /Impermeable/ }).click();

  await expect(page.getByText("No encontramos ese oufit.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\?seccion=oufits$/);
  await page.goBack();
  await expect(page.getByText("2 prendas")).toBeVisible();

  // También si se entra con su dirección.
  await page.goto(`${app.url}/?seccion=oufits&oufit=${id}`);
  await expect(page).toHaveURL(/\?seccion=oufits$/);
});
