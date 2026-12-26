import type { Page } from "@playwright/test";
import sharp from "sharp";
import type { OufitsJson } from "../../src/api/contrato";
import { expect, test, type App } from "./app";

test.use({ estilista: "simulado", hasTouch: true });

const ANCHO = 900;
const ALTO = 1200;

/** Una foto girada por el celular. Derecha: rojo y verde arriba, azul y amarillo abajo. */
async function fotoGirada(): Promise<Buffer> {
  const cuadro = (background: string) =>
    sharp({ create: { width: ANCHO / 2, height: ALTO / 2, channels: 3, background } }).png().toBuffer();
  const derecha = await sharp({ create: { width: ANCHO, height: ALTO, channels: 3, background: "#fff" } })
    .composite([
      { input: await cuadro("#f00"), left: 0, top: 0 },
      { input: await cuadro("#0f0"), left: ANCHO / 2, top: 0 },
      { input: await cuadro("#00f"), left: 0, top: ALTO / 2 },
      { input: await cuadro("#ff0"), left: ANCHO / 2, top: ALTO / 2 },
    ])
    .png()
    .toBuffer();
  return sharp(derecha)
    .rotate(270)
    .withExif({ IFD0: { Make: "CELULAR-DE-PRUEBA" }, IFD3: { GPSLatitudeRef: "S" } })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
}

const elegir = (page: Page, boton: string, buffer: Buffer) =>
  page.getByLabel(boton).setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer });

async function abrirRecorte(page: Page, app: App, foto?: Buffer) {
  await page.goto(`${app.url}/?seccion=oufits`);
  await elegir(page, "Elegir de la galería", foto ?? (await fotoGirada()));
  await expect(page.getByRole("slider", { name: "Borde izquierdo" })).toBeVisible();
}

const oufits = async (app: App) =>
  (await (await fetch(`${app.url}/api/oufits`)).json()) as OufitsJson;

/** Pulsa "Recrear" y devuelve la inspo guardada, tras comprobar que no se subió nada más. */
async function recrear(page: Page, app: App): Promise<Buffer> {
  const subida = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/api/oufits"));
  await page.getByRole("button", { name: "Recrear" }).click();
  const peso = Number((await (await subida).allHeaders())["content-length"]);
  await expect(page.getByAltText("La inspo")).toBeVisible();
  const { sinGuardar } = await oufits(app);
  const guardada = Buffer.from(await (await fetch(app.url + sinGuardar!.inspo)).arrayBuffer());
  // El resto de lo enviado son las cabeceras del formulario: no viaja ninguna otra foto.
  expect(peso).toBeGreaterThan(guardada.length);
  expect(peso - guardada.length).toBeLessThan(500);
  return guardada;
}

/** El color de un punto, en fracciones del ancho y del alto. */
async function colorEn(foto: Buffer, x: number, y: number): Promise<string> {
  const { data, info } = await sharp(foto).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * info.channels;
  return [...data.subarray(i, i + 3)].map((v) => (v > 128 ? "f" : "0")).join("");
}

const fotoEnPantalla = async (page: Page) => (await page.getByAltText("Tu foto").boundingBox())!;

test("recortar con el ratón: solo se sube y se guarda lo de dentro, derecho y sin datos del celular", async ({ page, app }) => {
  const original = await fotoGirada();
  expect(original.includes("CELULAR-DE-PRUEBA")).toBe(true);
  await abrirRecorte(page, app, original);

  // De la esquina de arriba a la izquierda al centro, con un margen que deja fuera las juntas.
  const { x, y, width, height } = await fotoEnPantalla(page);
  await page.mouse.move(x + 1, y + 1);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.55, y + height * 0.55, { steps: 5 });
  await page.mouse.up();

  const inspo = await recrear(page, app);
  const datos = await sharp(inspo).metadata();
  expect(datos.exif).toBeUndefined();
  expect(datos.orientation).toBeUndefined();
  expect(inspo.includes("CELULAR-DE-PRUEBA")).toBe(false);
  expect(datos.width).toBeGreaterThan(ANCHO * 0.43);
  expect(datos.width).toBeLessThan(ANCHO * 0.47);
  expect(datos.height).toBeGreaterThan(ALTO * 0.43);
  expect(datos.height).toBeLessThan(ALTO * 0.47);
  for (const [px, py] of [[0.02, 0.02], [0.98, 0.02], [0.02, 0.98], [0.98, 0.98]] as const)
    expect(await colorEn(inspo, px, py)).toBe("ff0");
});

test("sin ajustar nada, se envía la foto entera", async ({ page, app }) => {
  await abrirRecorte(page, app);
  await expect(page.getByText(/se envía a Google.*caras fuera del recorte/)).toBeVisible();
  const inspo = await recrear(page, app);
  const { width, height, exif } = await sharp(inspo).metadata();
  expect([width, height, exif]).toEqual([ANCHO, ALTO, undefined]);
  expect(await colorEn(inspo, 0.02, 0.02)).toBe("f00");
  expect(await colorEn(inspo, 0.98, 0.02)).toBe("0f0");
  expect(await colorEn(inspo, 0.02, 0.98)).toBe("00f");
  expect(await colorEn(inspo, 0.98, 0.98)).toBe("ff0");
});

test("con el dedo se ajusta un borde y se mueve el marco", async ({ page, app }) => {
  await abrirRecorte(page, app);
  const { x, y, width, height } = await fotoEnPantalla(page);
  const celular = await page.context().newCDPSession(page);
  const arrastrar = async (desde: [number, number], hasta: [number, number]) => {
    const tocar = (type: "touchStart" | "touchMove" | "touchEnd", puntos: [number, number][]) =>
      celular.send("Input.dispatchTouchEvent", {
        type, touchPoints: puntos.map(([px, py]) => ({ x: x + width * px, y: y + height * py })),
      });
    await tocar("touchStart", [desde]);
    for (const paso of [0.25, 0.5, 0.75, 1])
      await tocar("touchMove", [[
        desde[0] + (hasta[0] - desde[0]) * paso, desde[1] + (hasta[1] - desde[1]) * paso,
      ]]);
    await tocar("touchEnd", []);
  };
  // Queda la mitad de arriba, sin la junta, y luego baja hasta el final de la foto.
  await arrastrar([0.5, 1], [0.5, 0.45]);
  await arrastrar([0.5, 0.2], [0.5, 0.95]);

  const inspo = await recrear(page, app);
  const { width: ancho, height: alto } = await sharp(inspo).metadata();
  expect(ancho).toBe(ANCHO);
  expect(alto).toBeGreaterThan(ALTO * 0.43);
  expect(alto).toBeLessThan(ALTO * 0.47);
  expect(await colorEn(inspo, 0.02, 0.02)).toBe("00f");
  expect(await colorEn(inspo, 0.98, 0.98)).toBe("ff0");
});

test("con el teclado cada borde sigue a las flechas, y el marco no baja de un mínimo útil", async ({ page, app }) => {
  await abrirRecorte(page, app);
  const borde = (name: string) => page.getByRole("slider", { name });
  await borde("Borde izquierdo").focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await expect(borde("Borde izquierdo")).toHaveAttribute("aria-valuetext", "3 % desde la izquierda");
  await borde("Borde de abajo").focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowDown");
  await expect(borde("Borde de abajo")).toHaveAttribute("aria-valuetext", "97 % desde arriba");

  // Hasta el tope: el borde derecho contra el izquierdo y el de arriba contra el de abajo.
  await borde("Borde derecho").focus();
  await page.keyboard.press("Home");
  await borde("Borde de arriba").focus();
  await page.keyboard.press("Home");
  const inspo = await recrear(page, app);
  const { width, height } = await sharp(inspo).metadata();
  // 256 píxeles: menos que eso no deja distinguir la ropa.
  expect(width).toBe(256);
  expect(height).toBe(256);
});

test("cancelar, volver atrás o elegir otra foto no envía nada", async ({ page, app }) => {
  let subidas = 0;
  page.on("request", (r) => {
    if (r.method() === "POST") subidas++;
  });
  const titulo = page.getByRole("heading", { name: "Recorta tu inspo" });
  await abrirRecorte(page, app);
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(titulo).toBeHidden();

  await elegir(page, "Elegir de la galería", await fotoGirada());
  await expect(titulo).toBeVisible();
  await page.goBack();
  await expect(titulo).toBeHidden();
  await expect(page.getByRole("heading", { name: "Recrea una inspo" })).toBeVisible();

  // Al recargar se pierde la foto: se vuelve a la sección, sin un recorte vacío.
  await elegir(page, "Elegir de la galería", await fotoGirada());
  await expect(titulo).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Recrea una inspo" })).toBeVisible();
  await expect(page).toHaveURL(/seccion=oufits$/);

  // Otra foto empieza con el marco entero, aunque se hubiera ajustado el anterior.
  await elegir(page, "Elegir de la galería", await fotoGirada());
  await page.getByRole("slider", { name: "Borde izquierdo" }).focus();
  await page.keyboard.press("PageUp");
  const otra = await sharp({ create: { width: 500, height: 700, channels: 3, background: "#0ff" } })
    .png().toBuffer();
  await elegir(page, "Elegir otra foto", otra);
  await expect(page.getByRole("slider", { name: "Borde izquierdo" })).toHaveValue("0");
  await page.waitForTimeout(300);
  expect(subidas).toBe(0);
  expect((await oufits(app)).sinGuardar).toBeNull();

  const inspo = await recrear(page, app);
  const { width, height } = await sharp(inspo).metadata();
  expect([width, height]).toEqual([500, 700]);
  expect(subidas).toBe(1);
});

test("cancelar mientras se prepara el recorte tampoco envía nada", async ({ page, app }) => {
  // Una foto enorme en un celular lento.
  await page.addInitScript(() => {
    const pedir = window.fetch;
    window.fetch = async (que, opciones) => {
      if (typeof que === "string" && que.startsWith("data:")) await new Promise((r) => setTimeout(r, 500));
      return pedir(que, opciones);
    };
  });
  let subidas = 0;
  page.on("request", (r) => {
    if (r.method() === "POST") subidas++;
  });
  await abrirRecorte(page, app);
  await page.getByRole("button", { name: "Recrear" }).click();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByRole("heading", { name: "Recorta tu inspo" })).toBeHidden();
  await page.waitForTimeout(1000);
  expect(subidas).toBe(0);
});

test("volver atrás mientras se prepara el recorte y elegir otra foto no envía la primera", async ({ page, app }) => {
  // El primer recorte termina cuando el segundo ya está abierto.
  await page.addInitScript(() => {
    const pedir = window.fetch;
    window.fetch = async (que, opciones) => {
      if (typeof que === "string" && que.startsWith("data:")) {
        document.documentElement.dataset.preparando = "";
        await new Promise((listo) => window.addEventListener("seguir-recortando", listo, { once: true }));
      }
      return pedir(que, opciones);
    };
  });
  let subidas = 0;
  page.on("request", (r) => {
    if (r.method() === "POST") subidas++;
  });
  const titulo = page.getByRole("heading", { name: "Recorta tu inspo" });
  await abrirRecorte(page, app);
  await page.getByRole("button", { name: "Recrear" }).click();
  await expect(page.locator("html[data-preparando]")).toBeAttached();
  await page.goBack();
  await expect(titulo).toBeHidden();
  await elegir(page, "Elegir de la galería", await fotoGirada());
  await expect(page.getByRole("slider", { name: "Borde izquierdo" })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("seguir-recortando")));
  await page.waitForTimeout(500);
  expect(subidas).toBe(0);
  await expect(titulo).toBeVisible();
  await expect(page.getByRole("button", { name: "Recrear" })).toBeEnabled();
});
