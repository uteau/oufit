import type { Page } from "@playwright/test";
import sharp from "sharp";
import { expect, opcion, test } from "./app";

const TIPOS = ["superior", "inferior", "abrigo"];

/** Doce prendas, cuatro de cada tipo. */
async function llenar(page: Page, url: string) {
  const buffer = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#a33" } }).jpeg().toBuffer();
  for (let i = 0; i < 12; i++) {
    const subida = await page.request.post(`${url}/api/prendas`, {
      multipart: { foto: { name: "prenda.jpg", mimeType: "image/jpeg", buffer } },
    });
    const { id } = await subida.json();
    await page.request.patch(`${url}/api/prendas/${id}/etiquetas`, { data: { tipo: TIPOS[i % 3] } });
  }
}

const enlaces = (page: Page) => page.getByRole("main").getByRole("link", { name: /subida el/ });
const orden = (page: Page) =>
  enlaces(page).evaluateAll((todos) =>
    todos.map((uno) => new URL((uno as HTMLAnchorElement).href).searchParams.get("prenda")),
  );

/** Dónde quedan las fotos, sin contar el viaje. */
const cuadros = (page: Page) =>
  page.getByRole("main").getByRole("listitem").filter({ has: page.getByRole("link") }).evaluateAll((todos) =>
    todos.map((uno) => {
      const { offsetLeft: x, offsetTop: y, offsetWidth: ancho, offsetHeight: alto } = uno as HTMLElement;
      return { x, y, ancho, alto };
    }),
  );

for (const [pantalla, viewport] of [
  ["celular", { width: 390, height: 844 }],
  ["celular angosto", { width: 320, height: 640 }],
  ["computadora", { width: 1440, height: 900 }],
] as const)
  test.describe(`en ${pantalla}`, () => {
    test.use({ viewport });

    test("las prendas tienen distintos tamaños, no se enciman ni dejan huecos, y caben a lo ancho", async ({ page, app }) => {
      await llenar(page, app.url);
      await page.goto(app.url);
      await expect(enlaces(page)).toHaveCount(12);

      const todos = await cuadros(page);
      expect(new Set(todos.map(({ ancho }) => ancho)).size).toBeGreaterThanOrEqual(3);
      for (const [i, uno] of todos.entries())
        for (const otro of todos.slice(i + 1)) {
          const separados =
            uno.x + uno.ancho <= otro.x + 1 || otro.x + otro.ancho <= uno.x + 1 ||
            uno.y + uno.alto <= otro.y + 1 || otro.y + otro.alto <= uno.y + 1;
          expect(separados).toBe(true);
        }
      const ancho = Math.max(...todos.map((uno) => uno.x + uno.ancho));
      const alto = Math.max(...todos.map((uno) => uno.y + uno.alto));
      const lleno = todos.reduce((suma, uno) => suma + uno.ancho * uno.alto, 0);
      expect(lleno / (ancho * alto)).toBeGreaterThan(0.97);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
    });
  });

test("revolver cambia el orden y se conserva al recargar, y una prenda nueva va primero", async ({ page, app }) => {
  await llenar(page, app.url);
  await page.goto(app.url);
  await expect(enlaces(page)).toHaveCount(12);
  const alAbrir = await orden(page);

  await page.getByRole("button", { name: "Revolver" }).click();
  await expect.poll(() => orden(page)).not.toEqual(alAbrir);
  const revuelto = await orden(page);
  expect(new Set(revuelto)).toEqual(new Set(alAbrir));
  await page.reload();
  await expect(enlaces(page)).toHaveCount(12);
  expect(await orden(page)).toEqual(revuelto);

  await page.getByLabel("Elegir de la galería").setInputFiles({
    name: "nueva.jpg",
    mimeType: "image/jpeg",
    buffer: await sharp({ create: { width: 30, height: 40, channels: 3, background: "#3a3" } }).jpeg().toBuffer(),
  });
  await expect(enlaces(page)).toHaveCount(13);
  expect((await orden(page)).slice(1)).toEqual(revuelto);
});

test("si se cambia el filtro a mitad del viaje, las prendas siguen desde donde se veían", async ({ page, app }) => {
  // Cada viaje se detiene en un instante elegido, para comparar cómo se ve antes y después.
  await page.addInitScript(() => {
    const animar = Reflect.get(Element.prototype, "animate") as Element["animate"];
    Element.prototype.animate = function (...datos) {
      const viaje = animar.apply(this, datos);
      viaje.pause();
      viaje.currentTime = Number(document.documentElement.dataset.instante ?? 0);
      return viaje;
    };
  });
  await llenar(page, app.url);
  await page.goto(`${app.url}/?tipo=abrigo`);
  await expect(enlaces(page)).toHaveCount(4);

  const vistas = () =>
    page.locator(".collage .prenda").evaluateAll((todos) => {
      const collage = todos[0]!.closest(".collage")!.getBoundingClientRect();
      return todos.map((uno) => {
        const { left, top, width, height } = uno.getBoundingClientRect();
        return {
          prenda: new URL(uno.querySelector("a")!.href).searchParams.get("prenda"),
          medidas: [left - collage.left, top - collage.top, width, height, Number(getComputedStyle(uno).opacity) * 100],
        };
      });
    });

  await page.evaluate(() => { document.documentElement.dataset.instante = "40"; });
  await page.getByRole("button", { name: "Quitar el filtro Abrigo" }).click();
  await expect(enlaces(page)).toHaveCount(12);
  const antes = await vistas();
  // Las ocho que acaban de llegar aún se están aclarando.
  expect(antes.filter(({ medidas }) => medidas[4]! < 100)).toHaveLength(8);

  await page.evaluate(() => { document.documentElement.dataset.instante = "0"; });
  await page.getByRole("button", { name: "Filtrar" }).click();
  await opcion(page.getByRole("dialog", { name: "Filtrar" }), "Tipo", "Superior").click();
  await expect(page.locator(".collage .prenda")).toHaveCount(4);
  for (const { prenda, medidas } of await vistas()) {
    const previas = antes.find((vista) => vista.prenda === prenda)!.medidas;
    for (const [i, medida] of medidas.entries()) expect(Math.abs(medida - previas[i]!)).toBeLessThan(1.5);
  }
});

test("al filtrar, las que quedan se reordenan y crecen, y al quitar el filtro todo vuelve a su sitio", async ({ page, app }) => {
  await llenar(page, app.url);
  await page.goto(app.url);
  await expect(enlaces(page)).toHaveCount(12);
  const alAbrir = await orden(page);
  const promedio = async () => {
    const todos = await cuadros(page);
    return todos.reduce((suma, { ancho }) => suma + ancho, 0) / todos.length;
  };
  const antes = await promedio();
  await page.evaluate(() => window.scrollTo(0, 500));

  await page.getByRole("button", { name: "Filtrar" }).click();
  const hoja = page.getByRole("dialog", { name: "Filtrar" });
  await opcion(hoja, "Tipo", "Abrigo").click();
  await expect(enlaces(page)).toHaveCount(4);
  expect(await promedio()).toBeGreaterThan(antes);
  // La hoja deja ver cómo se mueve la ropa.
  await expect(page.getByRole("main").getByRole("img", { includeHidden: true }).first()).toBeInViewport();
  await hoja.getByRole("button", { name: "Ver 4 prendas" }).click();
  await expect(hoja).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

  await page.getByRole("button", { name: "Quitar el filtro Abrigo" }).click();
  await expect(enlaces(page)).toHaveCount(12);
  expect(await orden(page)).toEqual(alAbrir);
});
