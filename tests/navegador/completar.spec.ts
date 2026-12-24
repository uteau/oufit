import type { Page } from "@playwright/test";
import sharp from "sharp";
import { expect, opcion, test, type App } from "./app";

const POR_COMPLETAR = "**/api/etiquetas/por-completar";

/** Sube una prenda y le quita la clase desde la API, como si viniera de la v1. */
async function subirSinClase(page: Page, app: App, tipos = ["vestido", "abrigo"]) {
  const foto = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#a33" } })
    .jpeg()
    .toBuffer();
  const subida = await page.request.post(`${app.url}/api/prendas`, {
    multipart: { foto: { name: "prenda.jpg", mimeType: "image/jpeg", buffer: foto } },
  });
  const { id } = await subida.json();
  await expect
    .poll(async () => (await page.request.get(`${app.url}/api/prendas/${id}`)).json(), { timeout: 10_000 })
    .toMatchObject({ estado: "lista", etiquetando: false });
  // Cambiar el tipo quita la clase; volver al de antes no la devuelve.
  for (const tipo of tipos)
    await page.request.patch(`${app.url}/api/prendas/${id}/etiquetas`, { data: { tipo } });
}

test.describe("con la IA activa", () => {
  test.use({ etiquetador: "simulado-lento" });

  test("completar avisa de lo que envía, se puede cancelar y deja usar la prenda mientras tanto", async ({ page, app }) => {
    await subirSinClase(page, app);
    const pedidas: string[] = [];
    page.on("request", (p) => {
      if (p.method() === "POST" && p.url().includes("por-completar")) pedidas.push(p.url());
    });
    await page.goto(app.url);
    const completar = page.getByRole("button", { name: "Completar etiquetas" });
    const pregunta = page.getByRole("group", { name: /Google/ });

    await completar.click();
    await expect(pregunta).toHaveAccessibleName(/1 foto.*Google.*cuota/);
    await pregunta.getByRole("button", { name: "Cancelar" }).click();
    await expect(pregunta).toBeHidden();
    await expect(completar).toBeFocused();
    expect(pedidas).toEqual([]);

    await completar.click();
    await pregunta.getByRole("button", { name: "Enviar 1 foto" }).click();
    const prenda = page.getByRole("listitem").filter({ has: page.getByRole("link") });
    await expect(prenda).toContainText("Buscando sugerencias…");
    await expect(completar).toBeHidden();
    await prenda.getByRole("link").click();
    const detalle = page.getByRole("dialog");
    await detalle.getByLabel("Casual").check();

    await expect(opcion(detalle, "Clase", "Chaqueta")).toBeChecked({ timeout: 8000 });
    await expect(detalle.getByLabel("Casual")).toBeChecked();
    await detalle.getByRole("button", { name: "Volver al clóset" }).click();
    await expect(prenda).not.toContainText("Faltan etiquetas");
    await expect(completar).toBeHidden();
    expect(pedidas).toHaveLength(1);
  });

  test("si no se pudo pedir, lo dice y se puede repetir", async ({ page, app }) => {
    await subirSinClase(page, app);
    await page.goto(app.url);
    await page.route(POR_COMPLETAR, (ruta) =>
      ruta.request().method() === "POST" ? ruta.abort() : ruta.continue(),
    );
    const completar = page.getByRole("button", { name: "Completar etiquetas" });
    await completar.click();
    await page.getByRole("button", { name: "Enviar 1 foto" }).click();

    await expect(page.getByRole("alert").filter({ hasText: "No pudimos conectar" })).toBeVisible();
    await expect(completar).toBeVisible();
  });
});

test.describe("si la IA no da lo que falta", () => {
  test.use({ etiquetador: "simulado" });

  test("el botón vuelve para repetir", async ({ page, app }) => {
    // La IA simulada insiste en "chaqueta", que no es una clase de vestido.
    await subirSinClase(page, app, ["vestido"]);
    await page.goto(app.url);
    const completar = page.getByRole("button", { name: "Completar etiquetas" });
    await completar.click();
    await page.getByRole("button", { name: "Enviar 1 foto" }).click();
    await expect(page.getByText("Pedimos las etiquetas de 1 prenda.")).toBeVisible();
    await expect(completar).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "Faltan etiquetas" })).toBeVisible();
  });
});

test.describe("con el celular acostado", () => {
  test.use({ etiquetador: "simulado", viewport: { width: 844, height: 390 } });

  test("la barra de abajo no tapa el botón que recibe el foco", async ({ page, app }) => {
    await subirSinClase(page, app);
    await page.goto(app.url);
    await page.getByRole("button", { name: "Completar etiquetas" }).press("Enter");
    const cancelar = page.getByRole("button", { name: "Cancelar" });
    await expect(cancelar).toBeFocused();
    const barra = (await page.getByRole("contentinfo").boundingBox())!;
    const { y, height } = (await cancelar.boundingBox())!;
    expect(y + height).toBeLessThanOrEqual(barra.y);
  });
});

test("sin IA no se ofrece completar etiquetas", async ({ page, app }) => {
  await subirSinClase(page, app);
  const consulta = page.waitForResponse(POR_COMPLETAR);
  await page.goto(app.url);
  await (await consulta).finished();
  await expect(page.getByRole("listitem").filter({ hasText: "Faltan etiquetas" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Completar etiquetas" })).toBeHidden();
});
