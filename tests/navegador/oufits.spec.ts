import type { Locator, Page } from "@playwright/test";
import sharp from "sharp";
import { expect, test } from "./app";

const foto = (background: string) =>
  sharp({ create: { width: 600, height: 800, channels: 3, background } }).jpeg().toBuffer();

const elegir = async (page: Page, buffer?: Buffer) =>
  page.getByLabel("Elegir de la galería").setInputFiles({
    name: "foto.jpg", mimeType: "image/jpeg", buffer: buffer ?? (await foto("#a33")),
  });

const irAOufits = (page: Page) => page.getByRole("link", { name: "Oufits" }).click();

async function recrear(page: Page) {
  await elegir(page, await foto("#33a"));
  await page.getByRole("button", { name: "Recrear" }).click();
  await expect(page.getByText("piezas, con tu ropa")).toBeVisible();
}

test.describe("con key", () => {
  test.use({ etiquetador: "simulado", estilista: "simulado" });

  test("de una inspo a un oufit con su diferencia y su hueco, que no se pierde al recargar", async ({ page, app }) => {
    await page.goto(app.url);
    await elegir(page);
    await expect(page.getByRole("link", { name: /^Abrigo, subida el/ })).toBeVisible();

    await irAOufits(page);
    await expect(page.getByLabel("Tomar foto")).toHaveAttribute("capture", "environment");
    await elegir(page, await foto("#33a"));
    await page.getByRole("button", { name: "Recrear" }).click();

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

  });

  test("solo con el teclado: recortar, recrear, cambiar una prenda y guardar", async ({ page, app }) => {
    await page.goto(app.url);
    for (const [i, color] of ["#a33", "#3a3"].entries()) {
      await elegir(page, await foto(color));
      await expect(page.getByRole("link", { name: /^Abrigo, subida el/ })).toHaveCount(i + 1);
    }

    const pulsar = async (elemento: Locator, tecla = "Enter") => {
      await expect(elemento).toBeVisible();
      for (let i = 0; i < 30; i++) {
        await page.keyboard.press("Tab");
        if (await elemento.evaluate((uno) => uno === document.activeElement)) return page.keyboard.press(tecla);
      }
      throw new Error("Con Tab no se llega");
    };
    await pulsar(page.getByRole("link", { name: "Oufits" }));
    const elegirArchivo = page.waitForEvent("filechooser");
    await expect(page.getByRole("heading", { name: "Recrea una inspo" })).toBeVisible();
    await pulsar(page.getByLabel("Elegir de la galería"));
    await (await elegirArchivo).setFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: await foto("#33a") });
    const borde = page.getByRole("slider", { name: "Borde izquierdo" });
    await pulsar(borde, "PageUp");
    await expect(borde).toHaveAttribute("aria-valuetext", "10 % desde la izquierda");
    await pulsar(page.getByRole("button", { name: "Recrear" }));

    // El botón para elegir la foto se apaga durante la subida: el foco no se queda en el aire.
    await expect(page.getByRole("heading", { name: "Tu inspo" })).toBeFocused();
    await pulsar(page.getByRole("button", { name: /^Chaqueta/ }));
    const otra = page.getByRole("dialog").getByRole("button").filter({ hasNotText: /Puesta ahora|Cancelar|Quitar/ });
    await pulsar(otra);
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("button", { name: /^Chaqueta/ })).toBeFocused();
    await pulsar(page.getByRole("button", { name: "Guardar" }));
    await expect(page.getByRole("heading", { name: "Tus oufits" })).toBeFocused();
    await pulsar(page.getByRole("link", { name: /^Oufit del/ }));
    await expect(page.getByRole("dialog", { name: /^Oufit del/ })).toContainText("1 de 2 piezas");
  });

  test("un oufit guardado se vuelve a ver al reiniciar la app, y se borra solo tras confirmarlo", async ({ page, app }) => {
    await page.goto(app.url);
    await elegir(page);
    await expect(page.getByRole("link", { name: /^Abrigo, subida el/ })).toBeVisible();
    await irAOufits(page);
    await expect(page.getByRole("heading", { name: "Recrea una inspo" })).toBeVisible();
    await recrear(page);
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByRole("heading", { name: "Tus oufits" })).toBeFocused();
    // Otra recreación, ya descartada, no toca el guardado.
    await recrear(page);
    await page.getByRole("button", { name: "Descartar" }).click();
    await page.getByRole("button", { name: "Sí, descartar" }).click();
    await expect(page.getByRole("heading", { name: "Tus oufits" })).toBeFocused();

    await app.reiniciar();
    await page.reload();
    await page.getByRole("link", { name: /^Oufit del/ }).click();
    const abierto = page.getByRole("dialog", { name: /^Oufit del/ });
    await expect(abierto.getByAltText("La inspo")).toBeVisible();
    await expect(abierto.getByRole("listitem").nth(0)).toContainText("Chaqueta en vez de blazer");
    await expect(abierto.getByRole("listitem").nth(1)).toContainText("Te falta un jockey negro");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    // Sin key también se ven: solo falta poder recrear otra.
    await page.route("**/api/oufits", async (ruta) => {
      const respuesta = await ruta.fetch();
      await ruta.fulfill({ response: respuesta, json: { ...(await respuesta.json()), sePuedeRecrear: false } });
    });
    await page.reload();
    await expect(abierto.getByAltText("La inspo")).toBeVisible();
    await abierto.getByRole("button", { name: "Volver a tus oufits" }).click();
    await expect(page.getByRole("heading", { name: "Falta una key de Gemini" })).toBeVisible();
    await page.getByRole("link", { name: /^Oufit del/ }).click();

    // "Atrás" lo cierra sin preguntar: ya está guardado.
    await page.goBack();
    await expect(abierto).toBeHidden();
    await page.getByRole("link", { name: /^Oufit del/ }).click();
    await abierto.getByRole("button", { name: "Borrar" }).click();
    await expect(abierto.getByText("¿Borrar este oufit y su inspo?")).toBeVisible();
    await abierto.getByRole("button", { name: "Cancelar" }).click();
    await abierto.getByRole("button", { name: "Borrar" }).click();
    await abierto.getByRole("button", { name: "Sí, borrar" }).click();
    await expect(abierto).toBeHidden();
    await expect(page.getByRole("link", { name: /^Oufit del/ })).toHaveCount(0);
    await page.unroute("**/api/oufits");
    await page.reload();
    await expect(page.getByRole("heading", { name: "Recrea una inspo" })).toBeVisible();
    await page.getByRole("link", { name: "Clóset" }).click();
    await expect(page.getByText("1 prenda")).toBeVisible();
  });

  test('salir de un oufit sin guardar, con "atrás" o con el enlace, pregunta antes de descartarlo', async ({ page, app }) => {
    await page.goto(`${app.url}/?color=negro`);
    await irAOufits(page);
    await recrear(page);
    const pregunta = page.getByRole("dialog", { name: "¿Descartar este oufit?" });
    const cancelar = pregunta.getByRole("button", { name: "Cancelar" });
    const oufit = page.getByRole("article", { name: "Tu oufit" });

    // Varias veces: cada "atrás" vuelve a dejar la sección en su sitio.
    for (let i = 0; i < 2; i++) {
      await page.goBack();
      await expect(cancelar).toBeFocused();
      await expect(page).toHaveURL(/color=negro&seccion=oufits/);
      await cancelar.click();
      await expect(pregunta).toBeHidden();
      await expect(oufit).toBeVisible();
    }
    // Sin responder, "atrás" tampoco lo pierde.
    await page.goBack();
    await expect(pregunta).toBeVisible();
    await page.goBack();
    await expect(pregunta).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(pregunta).toBeHidden();

    // Con el recorte de otra inspo encima, "atrás" cierra primero el recorte.
    const recorte = page.getByRole("dialog", { name: "Recorta tu inspo" });
    await elegir(page);
    await expect(recorte).toBeVisible();
    await page.goBack();
    await expect(recorte).toBeHidden();
    await expect(pregunta).toBeHidden();
    await expect(oufit).toBeVisible();
    await page.goBack();
    await cancelar.click();
    await expect(oufit).toBeVisible();

    await page.reload();
    await expect(oufit).toBeVisible();
    await page.getByRole("link", { name: "Clóset" }).click();
    await cancelar.click();
    await expect(oufit).toBeVisible();

    await page.goBack();
    await pregunta.getByRole("button", { name: "Sí, descartar" }).click();
    await expect(page.getByText("Tu clóset está vacío")).toBeVisible();
    await expect(page).toHaveURL(/\?color=negro$/);
    await irAOufits(page);
    await expect(page.getByRole("heading", { name: "Recrea una inspo" })).toBeVisible();
    // Sin nada que perder, salir no pregunta.
    await page.goBack();
    await expect(page.getByText("Tu clóset está vacío")).toBeVisible();
  });

  test("si otro dispositivo guardó o descartó el oufit, aquí se ve cómo quedó", async ({ page, app }) => {
    await page.goto(`${app.url}/?seccion=oufits`);
    const enOtro = async (metodo: string, ruta: string) => {
      const { sinGuardar } = await (await page.request.get(`${app.url}/api/oufits`)).json();
      await page.request.fetch(`${app.url}/api/oufits/${sinGuardar.id}${ruta}`, { method: metodo });
    };
    await recrear(page);
    await enOtro("DELETE", "");
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText("No encontramos ese oufit.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Recrea una inspo" })).toBeVisible();

    await recrear(page);
    await enOtro("PUT", "/guardado");
    await page.getByRole("button", { name: "Descartar" }).click();
    await page.getByRole("button", { name: "Sí, descartar" }).click();
    await expect(page.getByRole("link", { name: /^Oufit del/ })).toBeVisible();
  });

  test("si no se puede guardar ni descartar, el motivo se ve y el oufit sigue ahí", async ({ page, app }) => {
    await page.goto(`${app.url}/?seccion=oufits`);
    await recrear(page);
    await page.route("**/api/oufits/**", (ruta) =>
      ruta.request().method() === "GET" ? ruta.continue() : ruta.abort(),
    );
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText("No pudimos conectar con oufit")).toBeInViewport();
    await page.getByRole("button", { name: "Descartar" }).click();
    await page.getByRole("button", { name: "Sí, descartar" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("No pudimos conectar con oufit")).toBeInViewport();
    await expect(page.getByRole("article", { name: "Tu oufit" })).toBeVisible();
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
