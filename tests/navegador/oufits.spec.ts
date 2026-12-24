import type { Page } from "@playwright/test";
import sharp from "sharp";
import { expect, test } from "./app";

const foto = (background: string) =>
  sharp({ create: { width: 600, height: 800, channels: 3, background } }).jpeg().toBuffer();

const elegir = async (page: Page, buffer?: Buffer) =>
  page.getByLabel("Elegir de la galería").setInputFiles({
    name: "foto.jpg", mimeType: "image/jpeg", buffer: buffer ?? (await foto("#a33")),
  });

const irAOufits = (page: Page) => page.getByRole("link", { name: "Oufits" }).click();

test.describe("con key", () => {
  test.use({ etiquetador: "simulado", estilista: "simulado" });

  test("de una inspo a un oufit con su diferencia y su hueco, que no se pierde al recargar", async ({ page, app }) => {
    await page.goto(app.url);
    await elegir(page);
    await expect(page.getByRole("link", { name: /^Abrigo, subida el/ })).toBeVisible();

    await irAOufits(page);
    await expect(page.getByText(/se envían a Google.*sin caras/)).toBeVisible();
    await expect(page.getByLabel("Tomar foto")).toHaveAttribute("capture", "environment");
    await elegir(page, await foto("#33a"));

    await expect(page.getByText("Buscando en tu clóset…")).toBeVisible();
    await expect(page.getByAltText("La inspo")).toBeVisible();
    await page.reload();
    await expect(page.getByText("1 de 2 piezas, con tu ropa")).toBeVisible();
    const piezas = page.getByRole("article").getByRole("listitem");
    await expect(piezas).toHaveCount(2);
    await expect(piezas.nth(0)).toContainText("Chaqueta en vez de blazer");
    await expect(piezas.nth(0).getByRole("img", { name: "Chaqueta" })).toBeVisible();
    await expect(piezas.nth(1)).toContainText("Te falta un jockey negro");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    await page.goBack();
    await expect(page.getByText("1 prenda")).toBeVisible();
    await irAOufits(page);
    await expect(piezas).toHaveCount(2);
  });

  test("un archivo que no es una foto explica por qué, también al volver a la sección", async ({ page, app }) => {
    await page.goto(`${app.url}/?seccion=oufits`);
    await elegir(page, Buffer.from("no soy una foto"));
    await expect(page.getByText("no es una foto que podamos usar")).toBeVisible();
    await page.getByRole("link", { name: "Clóset" }).click();
    await expect(page.getByText("Tu clóset está vacío")).toBeVisible();
    await irAOufits(page);
    await expect(page.getByText("no es una foto que podamos usar")).toBeVisible();
    await elegir(page, Buffer.alloc(21 * 1024 * 1024));
    await expect(page.getByText("La foto pesa demasiado. El máximo es 20 MB.")).toBeVisible();
  });
});

test("sin key, la sección explica que la necesita y el clóset sigue igual", async ({ page, app }) => {
  await page.goto(app.url);
  await irAOufits(page);
  await expect(page.getByRole("heading", { name: "Falta una key de Gemini" })).toBeVisible();
  await expect(page.getByLabel("Elegir de la galería")).toHaveCount(0);
  await page.getByRole("link", { name: "Clóset" }).click();
  await elegir(page);
  await expect(page.getByText("1 prenda")).toBeVisible();
});
