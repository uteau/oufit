import type { Page } from "@playwright/test";
import sharp from "sharp";
import { expect, opcion, test, type App } from "./app";

const fotoRoja = () =>
  sharp({ create: { width: 40, height: 30, channels: 3, background: "#a33" } }).jpeg().toBuffer();

/** Sube una prenda y le quita la clase desde la API, como si viniera de la v1. */
async function subirSinClase(page: Page, app: App, tipos = ["vestido", "abrigo"]) {
  const subida = await page.request.post(`${app.url}/api/prendas`, {
    multipart: { foto: { name: "prenda.jpg", mimeType: "image/jpeg", buffer: await fotoRoja() } },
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
    await page.route("**/api/etiquetas/por-completar", (ruta) => ruta.abort());
    const completar = page.getByRole("button", { name: "Completar etiquetas" });
    await completar.click();
    await page.getByRole("button", { name: "Enviar 1 foto" }).click();

    await expect(page.getByRole("alert").filter({ hasText: "No pudimos conectar" })).toBeVisible();
    await expect(completar).toBeVisible();
  });
});

test.describe("si la IA no da lo que falta", () => {
  test.use({ etiquetador: "simulado" });

  test("el botón queda al día con cada cambio, sin recargar", async ({ page, app }) => {
    await subirSinClase(page, app, []);
    await page.goto(app.url);
    const completar = page.getByRole("button", { name: "Completar etiquetas" });
    const prendas = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: /subida el/ }) });
    const detalle = page.getByRole("dialog");
    const volver = detalle.getByRole("button", { name: "Volver al clóset" });
    await expect(prendas).toHaveCount(1);
    await expect(completar).toBeHidden();

    // Vaciar las temporadas es decisión del dueño: no queda nada pendiente.
    await prendas.getByRole("link").click();
    const guardada = page.waitForResponse(
      async (r) => r.url().endsWith("/etiquetas") && (await r.json()).etiquetas.temporadas === null,
    );
    await detalle.getByLabel("Otoño").uncheck();
    await detalle.getByLabel("Invierno").uncheck();
    await guardada;
    await volver.click();
    await expect(completar).toBeHidden();

    // Cambiar el tipo quita la clase, que la IA sí puede volver a sugerir.
    await prendas.getByRole("link").click();
    await opcion(detalle, "Tipo", "Vestido").check();
    await volver.click();
    await expect(completar).toBeVisible();
    await prendas.getByRole("link").click();
    await opcion(detalle, "Clase", "Enterizo").check();
    await volver.click();
    await expect(completar).toBeHidden();

    // Otra, que al volver a procesarse se queda sin clase: "chaqueta" no es de vestido.
    await page.getByLabel("Elegir de la galería").setInputFiles({
      name: "otra.jpg", mimeType: "image/jpeg", buffer: await fotoRoja(),
    });
    await expect(prendas).toHaveCount(2);
    const nueva = prendas.first();
    await expect(nueva.getByRole("link", { name: /^Abrigo, subida el/ })).toBeVisible();
    await expect(completar).toBeHidden();
    await nueva.getByRole("link").click();
    await opcion(detalle, "Tipo", "Vestido").check();
    await detalle.getByText("¿No te convence la foto?").click();
    await detalle.getByRole("button", { name: "Volver a procesar" }).click();
    await volver.click();
    await expect(nueva).toContainText("Faltan etiquetas");
    await expect(completar).toBeVisible();

    await nueva.getByRole("link").click();
    await detalle.getByRole("button", { name: "Borrar" }).click();
    await detalle.getByRole("button", { name: "Sí, borrar" }).click();
    await expect(prendas).toHaveCount(1);
    await expect(completar).toBeHidden();
  });

  test("al tocar el botón, el número es el del servidor en ese momento", async ({ page, app }) => {
    await subirSinClase(page, app);
    await page.goto(app.url);
    const completar = page.getByRole("button", { name: "Completar etiquetas" });
    await expect(completar).toBeVisible();
    // Llega otra desde otro dispositivo.
    await subirSinClase(page, app);

    await completar.click();
    await expect(page.getByRole("button", { name: "Enviar 2 fotos" })).toBeVisible();
  });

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
  const consulta = page.waitForResponse("**/api/prendas");
  await page.goto(app.url);
  await (await consulta).finished();
  await expect(page.getByRole("listitem").filter({ hasText: "Faltan etiquetas" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Completar etiquetas" })).toBeHidden();
});
