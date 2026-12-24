import type { Page } from "@playwright/test";
import sharp from "sharp";
import { expect, opcion, test, type App } from "./app";

const foto = () =>
  sharp({ create: { width: 40, height: 30, channels: 3, background: "#a33" } }).jpeg().toBuffer();

async function agregar(page: Page, app: App, etiquetas: object): Promise<void> {
  const subida = await page.request.post(`${app.url}/api/prendas`, {
    multipart: { foto: { name: "prenda.jpg", mimeType: "image/jpeg", buffer: await foto() } },
  });
  const { id } = await subida.json();
  await page.request.patch(`${app.url}/api/prendas/${id}/etiquetas`, { data: etiquetas });
}

/** Empieza una subida que no llega a la app hasta llamar a lo que devuelve. */
async function subirDespacio(page: Page) {
  const continuar = Promise.withResolvers<void>();
  await page.route("**/api/prendas", async (ruta) => {
    if (ruta.request().method() === "POST") await continuar.promise;
    await ruta.continue();
  });
  await page
    .getByLabel("Elegir de la galería")
    .setInputFiles({ name: "prenda.jpg", mimeType: "image/jpeg", buffer: await foto() });
  await expect(page.getByText("Subiendo tu foto…")).toBeAttached();
  return async () => {
    continuar.resolve();
    await expect(page.getByText("Subiendo tu foto…")).not.toBeAttached();
  };
}

test("combinar filtros, abrir una prenda, volver y quitarlos uno a uno", async ({ page, app }) => {
  await agregar(page, app, { tipo: "abrigo", color: "negro", temporadas: ["invierno"] });
  await agregar(page, app, { tipo: "abrigo", color: "beige", temporadas: ["otoño", "invierno"] });
  await agregar(page, app, { tipo: "vestido", color: "negro" });
  await page.goto(app.url);
  const prendas = page.getByRole("main").getByRole("link", { name: /subida el/ });
  await expect(prendas).toHaveCount(3);

  await page.getByRole("button", { name: "Filtrar" }).click();
  const hoja = page.getByRole("dialog", { name: "Filtrar" });
  await opcion(hoja, "Tipo", "Abrigo").click();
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

test("las clases se ofrecen al elegir su tipo y se van con él", async ({ page, app }) => {
  await agregar(page, app, { tipo: "superior", clase: "camisa", estampado: "rayas" });
  await agregar(page, app, { tipo: "superior", clase: "polera", estampado: "otro" });
  await agregar(page, app, { tipo: "abrigo", clase: "abrigo" });
  await page.goto(app.url);
  const prendas = page.getByRole("main").getByRole("link", { name: /subida el/ });
  await page.getByRole("button", { name: "Filtrar" }).click();
  const hoja = page.getByRole("dialog", { name: "Filtrar" });
  const clases = hoja.getByRole("group", { name: "Clase" });
  await expect(opcion(hoja, "Tipo", "Superior")).toBeVisible();
  await expect(clases).toBeHidden();

  await opcion(hoja, "Tipo", "Superior").click();
  await expect(clases.getByRole("checkbox")).toHaveCount(7);
  await opcion(hoja, "Tipo", "Abrigo").click();
  await expect(clases.getByRole("checkbox")).toHaveCount(12);
  await opcion(hoja, "Clase", "Camisa").click();
  await opcion(hoja, "Clase", "Abrigo").click();
  await expect(hoja.getByRole("button", { name: "Ver 2 prendas" })).toBeVisible();
  // Quitar un tipo en la hoja quita solo sus clases.
  await opcion(hoja, "Tipo", "Abrigo").click();
  await expect(clases.getByRole("checkbox")).toHaveCount(7);
  await opcion(hoja, "Estampado", "Rayas").click();
  await hoja.getByRole("button", { name: "Ver 1 prenda" }).click();
  await expect(hoja).toBeHidden();
  await expect(prendas).toHaveCount(1);
  expect(new URL(page.url()).search).toBe("?tipo=superior&clase=camisa&estampado=rayas");

  // También al quitarlo desde el clóset.
  await page.getByRole("button", { name: "Quitar el filtro Superior" }).click();
  await expect(page.getByRole("button", { name: "Quitar el filtro Camisa" })).toBeHidden();
  expect(new URL(page.url()).search).toBe("?estampado=rayas");

  // Sin un título al lado, estos dos nombres no bastan.
  await page.goto(`${app.url}/?tipo=abrigo&clase=abrigo&estampado=otro`);
  for (const nombre of ["Abrigo", "Clase: abrigo", "Estampado: otro"])
    await expect(
      page.getByRole("button", { name: `Quitar el filtro ${nombre}`, exact: true }),
    ).toBeVisible();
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

test("una foto rechazada no quita los filtros", async ({ page, app }) => {
  await agregar(page, app, { tipo: "abrigo" });
  await page.goto(`${app.url}/?tipo=abrigo`);
  await page
    .getByLabel("Elegir de la galería")
    .setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no") });

  await expect(page.getByText("no es una foto que podamos usar")).toBeVisible();
  await expect(page.getByRole("button", { name: "Quitar el filtro Abrigo" })).toBeVisible();
  expect(new URL(page.url()).search).toBe("?tipo=abrigo");
});

test("si la subida termina con otra prenda abierta, la nueva se ve al volver", async ({
  page,
  app,
}) => {
  await agregar(page, app, { tipo: "abrigo" });
  await page.goto(`${app.url}/?tipo=abrigo`);
  const terminar = await subirDespacio(page);
  await page.getByRole("link", { name: /^Abrigo/ }).click();
  const detalle = page.getByRole("dialog", { name: "Abrigo" });
  await expect(detalle).toBeVisible();

  await terminar();
  await detalle.getByRole("button", { name: "Volver al clóset" }).click();

  await expect(detalle).toBeHidden();
  await expect(page.getByRole("link", { name: /^Prenda/ })).toBeVisible();
});

test("los filtros elegidos durante una subida se conservan al terminar", async ({ page, app }) => {
  await agregar(page, app, { tipo: "abrigo" });
  await page.goto(`${app.url}/?tipo=abrigo`);
  const terminar = await subirDespacio(page);
  await page.getByRole("button", { name: "Filtrar" }).click();
  const hoja = page.getByRole("dialog", { name: "Filtrar" });
  await opcion(hoja, "Tipo", "Vestido").click();

  await terminar();
  await hoja.getByRole("button", { name: "Ver 1 prenda" }).click();

  await expect(hoja).toBeHidden();
  await expect(page.getByText("1 de 2 prendas")).toBeVisible();
  await expect(page.getByRole("button", { name: "Quitar el filtro Vestido" })).toBeVisible();
});

test('"atrás" con los filtros abiertos los cierra, conserva lo elegido y no sale de la app', async ({
  page,
  app,
}) => {
  await agregar(page, app, { tipo: "abrigo" });
  await agregar(page, app, { tipo: "vestido" });
  await page.goto(app.url);
  const hoja = page.getByRole("dialog", { name: "Filtrar" });
  const prendas = page.getByRole("main").getByRole("link", { name: /subida el/ });
  const filtrar = page.getByRole("button", { name: "Filtrar" });

  await filtrar.click();
  await opcion(hoja, "Tipo", "Abrigo").click();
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
  await opcion(hoja, "Tipo", "Vestido").click();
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

  // En la hoja, "Quitar todos" se queda con el foco aunque ya no haya nada que quitar.
  await page.goto(`${app.url}/?tipo=abrigo&color=negro`);
  await filtrar.click();
  const quitarTodos = page.getByRole("dialog").getByRole("button", { name: "Quitar todos" });
  await quitarTodos.press("Enter");
  await expect(quitarTodos).toBeDisabled();
  await expect(quitarTodos).toBeFocused();

  await page.goto(`${app.url}/?tipo=calzado`);
  await page.getByRole("button", { name: "Quitar los filtros" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main").getByRole("link", { name: /subida el/ })).toHaveCount(1);
  await expect(filtrar).toBeFocused();
});
