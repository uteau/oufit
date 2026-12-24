import sharp from "sharp";
import { expect, opcion, test } from "./app";

test.use({ etiquetador: "simulado" });

test("con el teclado también se da por buena una sugerencia de la IA", async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByLabel("Elegir de la galería").setInputFiles({
    name: "prenda.jpg",
    mimeType: "image/jpeg",
    buffer: await sharp({ create: { width: 40, height: 30, channels: 3, background: "#a33" } })
      .jpeg()
      .toBuffer(),
  });
  await page.getByRole("link", { name: /^Abrigo, subida el/ }).click();
  const detalle = page.getByRole("dialog");
  const id = new URL(page.url()).searchParams.get("prenda");

  for (const [grupo, opcion, tecla] of [
    ["Color principal", "Negro", "Space"],
    ["Estilo", "Formal", "Enter"],
  ] as const) {
    await detalle.getByLabel(opcion).press(tecla);
    await expect(detalle.getByRole("group", { name: grupo })).not.toHaveAccessibleName(
      /sugerencia de la IA/,
    );
  }

  await expect
    .poll(async () => (await (await page.request.get(`${app.url}/api/prendas/${id}`)).json()).etiquetas)
    .toMatchObject({
      tipo: { valor: "abrigo", origen: "ia" },
      color: { valor: "negro", origen: "dueno" },
      estilo: { valor: "formal", origen: "dueno" },
    });
});

test("el detalle distingue lo que sugirió la IA de lo que fijó el dueño", async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByLabel("Elegir de la galería").setInputFiles({
    name: "prenda.jpg",
    mimeType: "image/jpeg",
    buffer: await sharp({ create: { width: 300, height: 400, channels: 3, background: "#a33" } })
      .jpeg()
      .toBuffer(),
  });
  await page.getByRole("link", { name: /^Abrigo, subida el/ }).click();
  const detalle = page.getByRole("dialog");
  const grupo = (nombre: string) => detalle.getByRole("group", { name: nombre });
  for (const nombre of ["Tipo", "Clase", "Color principal", "Estampado", "Estilo", "Temporada"])
    await expect(grupo(nombre)).toHaveAccessibleName(/sugerencia de la IA/);
  await expect(detalle.getByLabel("Otoño")).toBeChecked();

  await opcion(detalle, "Tipo", "Vestido").check();
  await detalle.getByLabel("Otoño").uncheck();
  // Tocar la misma opción que propuso la IA la da por buena.
  await detalle.getByLabel("Negro").click();

  for (const nombre of ["Tipo", "Color principal", "Temporada"])
    await expect(grupo(nombre)).not.toHaveAccessibleName(/sugerencia de la IA/);
  await expect(grupo("Estilo")).toHaveAccessibleName(/sugerencia de la IA/);

  await detalle.getByText("¿No te convence la foto?").click();
  await detalle.getByRole("button", { name: "Volver a procesar" }).click();
  await expect(detalle.getByText("Preparando la foto de catálogo…")).toBeHidden();
  await page.reload();
  await expect(opcion(detalle, "Tipo", "Vestido")).toBeChecked();
  // La IA insiste en "chaqueta", que no es una clase de vestido.
  await expect(grupo("Clase").getByRole("radio", { checked: true })).toHaveCount(0);
  for (const etiqueta of ["Negro", "Formal", "Invierno"])
    await expect(detalle.getByLabel(etiqueta)).toBeChecked();
  await expect(detalle.getByLabel("Otoño")).not.toBeChecked();
});

test("al confirmar el tipo, no se ve una clase que se quitó desde otro dispositivo", async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByLabel("Elegir de la galería").setInputFiles({
    name: "prenda.jpg",
    mimeType: "image/jpeg",
    buffer: await sharp({ create: { width: 40, height: 30, channels: 3, background: "#a33" } })
      .jpeg()
      .toBuffer(),
  });
  await page.getByRole("link", { name: /^Abrigo, subida el/ }).click();
  const detalle = page.getByRole("dialog");
  await expect(opcion(detalle, "Clase", "Chaqueta")).toBeChecked();
  const id = new URL(page.url()).searchParams.get("prenda");
  await page.request.patch(`${app.url}/api/prendas/${id}/etiquetas`, { data: { tipo: "vestido" } });

  await opcion(detalle, "Tipo", "Abrigo").click();

  await expect(opcion(detalle, "Clase", "Chaqueta")).not.toBeChecked();
  await expect(opcion(detalle, "Tipo", "Abrigo")).toBeChecked();
});
