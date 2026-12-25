import sharp from "sharp";
import { expect, opcion, test } from "./app";

test.use({ etiquetador: "simulado-lento" });

test.beforeEach(async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByLabel("Elegir de la galería").setInputFiles({
    name: "prenda.jpg",
    mimeType: "image/jpeg",
    buffer: await sharp({ create: { width: 40, height: 30, channels: 3, background: "#a33" } })
      .jpeg()
      .toBuffer(),
  });
});

test("la prenda se ve lista mientras llegan las sugerencias, que aparecen sin recargar", async ({ page }) => {
  const prenda = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: /subida el/ }) });
  await expect(prenda).toHaveAttribute("data-estado", "lista");
  await expect(prenda).toContainText("Buscando sugerencias…");
  await expect(prenda).not.toContainText("Faltan etiquetas");

  await prenda.getByRole("link", { name: /subida el/ }).click();
  const detalle = page.getByRole("dialog");
  await expect(detalle.getByText("Buscando sugerencias…")).toBeVisible();
  await expect(detalle.getByRole("button", { name: /^Antes/ })).toBeVisible();

  await expect(opcion(detalle, "Tipo", "Abrigo")).toBeChecked();
  await expect(detalle.getByText("Buscando sugerencias…")).toBeHidden();
});

test("guardar una etiqueta con la red lenta no esconde las sugerencias que llegan entretanto", async ({ page }) => {
  const soltar = Promise.withResolvers<void>();
  await page.route("**/etiquetas", async (ruta) => {
    // El servidor la atiende enseguida, pero su respuesta llega al final.
    const respuesta = await ruta.fetch();
    await soltar.promise;
    await ruta.fulfill({ response: respuesta });
  });
  await page.getByRole("link", { name: /^Prenda, subida el/ }).click();
  const detalle = page.getByRole("dialog");
  await opcion(detalle, "Tipo", "Vestido").check();
  await expect(detalle.getByLabel("Negro")).toBeChecked();
  await expect(detalle.getByText("Buscando sugerencias…")).toBeHidden();

  // Sin otra consulta que lo arregle: la respuesta vieja no debe estropear nada.
  await page.route("**/api/prendas", (r) => r.abort());
  const llego = page.waitForResponse("**/etiquetas");
  soltar.resolve();
  await (await llego).finished();
  // Da tiempo a que la pantalla use la respuesta.
  await page.waitForTimeout(300);

  await expect(opcion(detalle, "Tipo", "Vestido")).toBeChecked();
  await expect(detalle.getByLabel("Negro")).toBeChecked();
  // Aquella respuesta decía que no se podía completar: la IA aún no terminaba.
  await detalle.getByRole("button", { name: "Volver al clóset" }).click();
  await expect(page.getByRole("button", { name: "Completar etiquetas" })).toBeVisible();
});
