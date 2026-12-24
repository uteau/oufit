import type { Page } from "@playwright/test";
import sharp from "sharp";
import { expect, test, type App } from "./app";

const foto = () =>
  sharp({ create: { width: 40, height: 30, channels: 3, background: "#a33" } }).jpeg().toBuffer();

async function agregar(page: Page, app: App, etiquetas: object): Promise<void> {
  const subida = await page.request.post(`${app.url}/api/prendas`, {
    multipart: { foto: { name: "prenda.jpg", mimeType: "image/jpeg", buffer: await foto() } },
  });
  const { id } = await subida.json();
  await page.request.patch(`${app.url}/api/prendas/${id}/etiquetas`, { data: etiquetas });
}

test("combinar filtros, abrir una prenda, volver y quitarlos uno a uno", async ({ page, app }) => {
  await agregar(page, app, { tipo: "abrigo", color: "negro", temporadas: ["invierno"] });
  await agregar(page, app, { tipo: "abrigo", color: "beige", temporadas: ["otoño", "invierno"] });
  await agregar(page, app, { tipo: "vestido", color: "negro" });
  await page.goto(app.url);
  const prendas = page.getByRole("main").getByRole("link");
  await expect(prendas).toHaveCount(3);

  await page.getByRole("button", { name: "Filtrar" }).click();
  const hoja = page.getByRole("dialog", { name: "Filtrar" });
  await hoja.getByLabel("Abrigo").click();
  await hoja.getByLabel("Negro").click();
  await expect(hoja.getByLabel("Negro")).toBeChecked();
  await hoja.getByRole("button", { name: "Ver 1 prenda" }).click();
  await expect(hoja).toBeHidden();
  await expect(prendas).toHaveCount(1);
  await expect(page.getByText("1 de 3 prendas")).toBeVisible();

  // El detalle, también en otra pestaña o al recargar, conserva los filtros.
  expect(await prendas.getAttribute("href")).toMatch(/tipo=abrigo&color=negro&prenda=/);
  await prendas.click();
  await expect(page.getByRole("dialog", { name: "Abrigo" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Volver al clóset" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(prendas).toHaveCount(1);

  await page.getByRole("button", { name: "Quitar el filtro Negro" }).click();
  await expect(prendas).toHaveCount(2);
  await page.getByRole("button", { name: "Quitar el filtro Abrigo" }).click();
  await expect(prendas).toHaveCount(3);
  expect(new URL(page.url()).search).toBe("");
});

test("si nada coincide, lo dice y ofrece quitar los filtros", async ({ page, app }) => {
  await agregar(page, app, { tipo: "abrigo", color: "negro" });
  await page.goto(`${app.url}/?tipo=calzado&color=negro`);

  await expect(page.getByText("Ninguna prenda coincide")).toBeVisible();
  await expect(page.getByText("Tu clóset está vacío")).toBeHidden();
  await page.getByRole("main").getByRole("button", { name: "Quitar los filtros" }).click();

  await expect(page.getByText("Ninguna prenda coincide")).toBeHidden();
  await expect(page.getByRole("link", { name: /^Abrigo/ })).toBeVisible();

  await page.goto(`${app.url}/?tipo=calzado&color=negro`);
  await page.getByRole("button", { name: "Quitar todos" }).click();
  await expect(page.getByRole("link", { name: /^Abrigo/ })).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
});

test("una prenda recién subida se ve aunque hubiera filtros activos", async ({ page, app }) => {
  await agregar(page, app, { tipo: "abrigo" });
  await page.goto(`${app.url}/?tipo=abrigo`);
  await expect(page.getByRole("button", { name: "Quitar el filtro Abrigo" })).toBeVisible();

  await page
    .getByLabel("Elegir de la galería")
    .setInputFiles({ name: "prenda.jpg", mimeType: "image/jpeg", buffer: await foto() });

  await expect(page.getByRole("link", { name: /^Prenda/ })).toBeVisible();
  await expect(page.getByText("2 prendas", { exact: true })).toBeVisible();
});

test('"atrás" con los filtros abiertos los cierra, conserva lo elegido y no sale de la app', async ({
  page,
  app,
}) => {
  await agregar(page, app, { tipo: "abrigo" });
  await agregar(page, app, { tipo: "vestido" });
  await page.goto(app.url);
  const hoja = page.getByRole("dialog", { name: "Filtrar" });
  const prendas = page.getByRole("main").getByRole("link");
  const filtrar = page.getByRole("button", { name: "Filtrar" });

  await filtrar.click();
  await hoja.getByLabel("Abrigo").click();
  await expect(hoja.getByRole("button", { name: "Ver 1 prenda" })).toBeVisible();
  await page.goBack();

  await expect(hoja).toBeHidden();
  await expect(prendas).toHaveCount(1);
  expect(new URL(page.url()).search).toBe("?tipo=abrigo");

  // Tampoco sale un doble toque al cerrar, ni la tecla Escape.
  await filtrar.click();
  await hoja.getByRole("button", { name: "Ver 1 prenda" }).dblclick({ noWaitAfter: true });
  await expect(hoja).toBeHidden();
  await filtrar.click();
  await expect(hoja).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(hoja).toBeHidden();
  await expect(filtrar).toBeFocused();
  expect(page.url()).toBe(`${app.url}/?tipo=abrigo`);

  // Al recargar con la hoja abierta, sigue abierta y se cierra igual.
  await filtrar.click();
  await expect(hoja).toBeVisible();
  await page.reload();
  await hoja.getByLabel("Vestido").click();
  await hoja.getByRole("button", { name: "Ver 2 prendas" }).click();
  await expect(hoja).toBeHidden();
  await expect(prendas).toHaveCount(2);
  expect(page.url()).toBe(`${app.url}/?tipo=vestido&tipo=abrigo`);
});

test("al quitar filtros con el teclado, el foco no se pierde", async ({ page, app }) => {
  await agregar(page, app, { tipo: "abrigo", color: "negro" });
  await page.goto(`${app.url}/?tipo=abrigo&color=negro`);
  const filtrar = page.getByRole("button", { name: "Filtrar" });

  for (const nombre of ["Quitar el filtro Negro", "Quitar el filtro Abrigo"]) {
    await page.getByRole("button", { name: nombre }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: nombre })).toBeHidden();
    await expect(filtrar).toBeFocused();
  }

  await page.goto(`${app.url}/?tipo=calzado`);
  await page.getByRole("button", { name: "Quitar los filtros" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main").getByRole("link")).toHaveCount(1);
  await expect(filtrar).toBeFocused();
});
