import type { Locator, Page } from "@playwright/test";
import sharp from "sharp";
import { expect, irAOufits, test } from "./app";

const foto = (background: string) =>
  sharp({ create: { width: 600, height: 800, channels: 3, background } }).jpeg().toBuffer();

const elegir = async (page: Page, buffer?: Buffer) =>
  page.getByLabel("Elegir de la galería").setInputFiles({
    name: "foto.jpg", mimeType: "image/jpeg", buffer: buffer ?? (await foto("#a33")),
  });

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
      await ruta.fulfill({ response: respuesta, json: { ...(await respuesta.json()), impedimento: { titulo: "Falta una key de Gemini", texto: "" } } });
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

  const recorte = (page: Page) => page.getByRole("dialog", { name: "Recorta tu inspo" });
  const descarte = (page: Page) => page.getByRole("dialog", { name: "¿Descartar este oufit?" });
  const sinGuardar = async (page: Page, url: string) =>
    (await (await page.request.get(`${url}/api/oufits`)).json()).sinGuardar?.id as string | undefined;

  /** Como lo haría otro dispositivo, que sí sabe qué oufit sustituye. */
  async function recrearEnOtro(page: Page, url: string) {
    const respuesta = await page.request.post(
      `${url}/api/oufits?descartar=${await sinGuardar(page, url)}`,
      { multipart: { foto: { name: "inspo.jpg", mimeType: "image/jpeg", buffer: await foto("#3aa") } } },
    );
    expect(respuesta.status()).toBe(201);
  }

  test("recrear otra inspo pregunta antes de borrar el oufit sin guardar, y cancelar conserva también el recorte", async ({ page, app }) => {
    await page.goto(`${app.url}/?seccion=oufits`);
    await recrear(page);
    const primero = await sinGuardar(page, app.url);
    let subidas = 0;
    page.on("request", (r) => {
      if (r.method() === "POST") subidas++;
    });
    const boton = recorte(page).getByRole("button", { name: "Recrear" });
    const borde = page.getByRole("slider", { name: "Borde izquierdo" });
    await elegir(page);
    await borde.focus();
    await page.keyboard.press("PageUp");
    await boton.click();
    await expect(descarte(page).getByRole("button", { name: "Cancelar" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(descarte(page)).toBeHidden();
    await expect(boton).toBeFocused();
    await expect(borde).toHaveAttribute("aria-valuetext", "10 % desde la izquierda");

    // "Atrás" cierra el recorte, y con él la pregunta: el siguiente empieza sin ella.
    await boton.click();
    await expect(descarte(page)).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("article", { name: "Tu oufit" })).toBeVisible();
    await elegir(page);
    await expect(boton).toBeEnabled();
    await expect(descarte(page)).toBeHidden();
    expect(subidas).toBe(0);
    expect(await sinGuardar(page, app.url)).toBe(primero);

    await boton.click();
    await descarte(page).getByRole("button", { name: "Sí, descartar" }).click();
    await expect(page.getByRole("heading", { name: "Tu inspo" })).toBeFocused();
    const segundo = await sinGuardar(page, app.url);
    expect(segundo).not.toBe(primero);
    // También mientras se recrea.
    await elegir(page);
    await boton.click();
    await descarte(page).getByRole("button", { name: "Sí, descartar" }).click();
    await expect(recorte(page)).toBeHidden();
    await expect(page.getByText("piezas, con tu ropa")).toBeVisible();
    expect(await sinGuardar(page, app.url)).not.toBe(segundo);
    expect(subidas).toBe(2);
  });

  test("al recrear otra inspo, se puede guardar el oufit anterior sin perder el recorte", async ({ page, app }) => {
    await page.goto(`${app.url}/?seccion=oufits`);
    await recrear(page);
    const primero = await sinGuardar(page, app.url);
    const guardados = async () =>
      (await (await page.request.get(`${app.url}/api/oufits`)).json()).guardados.map(({ id }: { id: string }) => id);
    const boton = recorte(page).getByRole("button", { name: "Recrear" });
    const guardar = descarte(page).getByRole("button", { name: "Guardar y recrear" });
    await elegir(page);
    await boton.click();
    await expect(descarte(page).getByRole("button", { name: "Cancelar" })).toBeFocused();
    await expect(guardar).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    // Si no se puede guardar, no se pierde nada: ni el oufit ni el recorte.
    await page.route("**/guardado", (ruta) => ruta.abort());
    await guardar.click();
    await expect(descarte(page)).toBeHidden();
    await expect(recorte(page).getByText("No pudimos conectar con oufit")).toBeInViewport();
    expect(await sinGuardar(page, app.url)).toBe(primero);
    await page.unroute("**/guardado");

    // Si se cierra la pregunta mientras se guarda, la inspo no se envía.
    const pausa = Promise.withResolvers<void>();
    await page.route("**/guardado", async (ruta) => {
      await pausa.promise;
      await ruta.continue();
    });
    let subidas = 0;
    page.on("request", (r) => {
      if (r.method() === "POST") subidas++;
    });
    await boton.click();
    await guardar.click();
    await page.keyboard.press("Escape");
    await expect(descarte(page)).toBeHidden();
    const respuesta = page.waitForResponse("**/guardado");
    pausa.resolve();
    await respuesta;
    await page.waitForTimeout(300);
    expect(subidas).toBe(0);
    await expect(boton).toBeVisible();
    expect(await guardados()).toEqual([primero]);

    // Ya no hay nada que perder: se recrea sin preguntar. Y con la siguiente, guardar y seguir.
    await boton.click();
    await expect(page.getByRole("heading", { name: "Tu inspo" })).toBeFocused();
    await expect(page.getByText("piezas, con tu ropa")).toBeVisible();
    const segundo = await sinGuardar(page, app.url);
    await elegir(page);
    await boton.click();
    await guardar.click();
    await expect(recorte(page)).toBeHidden();
    await expect(page.getByRole("heading", { name: "Tu inspo" })).toBeFocused();
    expect(await guardados()).toEqual([segundo, primero]);
    expect([undefined, primero, segundo]).not.toContain(await sinGuardar(page, app.url));
  });

  test("volver atrás mientras se guarda el oufit anterior no envía la inspo", async ({ page, app }) => {
    await page.goto(`${app.url}/?seccion=oufits`);
    await recrear(page);
    const pausa = Promise.withResolvers<void>();
    await page.route("**/guardado", async (ruta) => {
      await pausa.promise;
      await ruta.continue();
    });
    let subidas = 0;
    page.on("request", (r) => {
      if (r.method() === "POST") subidas++;
    });
    await elegir(page);
    await recorte(page).getByRole("button", { name: "Recrear" }).click();
    await descarte(page).getByRole("button", { name: "Guardar y recrear" }).click();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const respuesta = page.waitForResponse("**/guardado");
    pausa.resolve();
    await respuesta;
    await page.waitForTimeout(300);
    expect(subidas).toBe(0);
    expect(await sinGuardar(page, app.url)).toBeUndefined();
  });

  test("al salir de la sección, o si el oufit no está listo, la pregunta no ofrece guardar", async ({ page, app }) => {
    await page.goto(`${app.url}/?seccion=oufits`);
    await recrear(page);
    const guardar = descarte(page).getByRole("button", { name: "Guardar y recrear" });
    await page.getByRole("button", { name: "Descartar" }).click();
    await expect(descarte(page)).toBeVisible();
    await expect(guardar).toHaveCount(0);
    await descarte(page).getByRole("button", { name: "Cancelar" }).click();

    await page.route("**/api/oufits", async (ruta) => {
      const respuesta = await ruta.fetch();
      const json = await respuesta.json();
      json.sinGuardar = { ...json.sinGuardar, estado: "error", error: "Falló.", piezas: [] };
      await ruta.fulfill({ response: respuesta, json });
    });
    await page.reload();
    await expect(page.getByText("Falló.")).toBeVisible();
    await elegir(page);
    await recorte(page).getByRole("button", { name: "Recrear" }).click();
    await expect(descarte(page)).toBeVisible();
    await expect(guardar).toHaveCount(0);
  });

  test("si el oufit sin guardar es de otro dispositivo, también pregunta antes, por el que haya en ese momento", async ({ page, app }) => {
    await page.goto(`${app.url}/?seccion=oufits`);
    await expect(page.getByRole("heading", { name: "Recrea una inspo" })).toBeVisible();
    await recrearEnOtro(page, app.url);
    const boton = recorte(page).getByRole("button", { name: "Recrear" });
    await elegir(page);
    await boton.click();
    await expect(descarte(page)).toBeVisible();
    await descarte(page).getByRole("button", { name: "Cancelar" }).click();
    await expect(boton).toBeFocused();

    // Mientras decide, el otro dispositivo recrea una más: aceptar perder una no vale para esa.
    await boton.click();
    await expect(descarte(page)).toBeVisible();
    await recrearEnOtro(page, app.url);
    const nuevo = await sinGuardar(page, app.url);
    await descarte(page).getByRole("button", { name: "Sí, descartar" }).click();
    await expect(descarte(page).getByRole("button", { name: "Cancelar" })).toBeFocused();
    expect(await sinGuardar(page, app.url)).toBe(nuevo);
    await descarte(page).getByRole("button", { name: "Sí, descartar" }).click();
    await expect(recorte(page)).toBeHidden();
    await expect(page.getByText("piezas, con tu ropa")).toBeVisible();
    expect(await sinGuardar(page, app.url)).not.toBe(nuevo);
  });

  test("si falla la subida, el recorte sigue ahí para repetirla", async ({ page, app }) => {
    await page.goto(`${app.url}/?seccion=oufits`);
    await page.route("**/api/oufits", (ruta) =>
      ruta.request().method() === "POST" ? ruta.abort() : ruta.continue(),
    );
    await elegir(page);
    const boton = recorte(page).getByRole("button", { name: "Recrear" });
    await boton.click();
    await expect(recorte(page).getByText("No pudimos conectar con oufit")).toBeInViewport();
    await expect(boton).toBeFocused();
    await page.unroute("**/api/oufits");
    await boton.click();
    await expect(page.getByRole("heading", { name: "Tu inspo" })).toBeFocused();
    await expect(page.getByText("No pudimos conectar con oufit")).toHaveCount(0);
  });

  test("cerrar la pregunta mientras se descarta no cierra lo que se abra después", async ({ page, app }) => {
    await page.goto(app.url);
    await irAOufits(page);
    await recrear(page);
    const pausa = Promise.withResolvers<void>();
    await page.route("**/api/oufits/*", async (ruta) => {
      await pausa.promise;
      await ruta.continue();
    });
    await page.goBack();
    await descarte(page).getByRole("button", { name: "Sí, descartar" }).click();
    await page.keyboard.press("Escape");
    await expect(descarte(page)).toBeHidden();
    await elegir(page);
    await expect(recorte(page)).toBeVisible();
    const respuesta = page.waitForResponse((r) => r.request().method() === "DELETE");
    pausa.resolve();
    await respuesta;
    await page.waitForTimeout(300);
    await expect(recorte(page)).toBeVisible();
    await recorte(page).getByRole("button", { name: "Recrear" }).click();
    await expect(page.getByText("piezas, con tu ropa")).toBeVisible();
  });

  test("si no se puede guardar porque cambió en otro dispositivo, lo dice y muestra cómo está ahora", async ({ page, app }) => {
    await page.goto(app.url);
    await elegir(page);
    await expect(page.getByRole("link", { name: /^Abrigo, subida el/ })).toBeVisible();
    await irAOufits(page);
    await expect(page.getByRole("heading", { name: "Recrea una inspo" })).toBeVisible();
    await recrear(page);
    const id = await sinGuardar(page, app.url);
    await page.request.put(`${app.url}/api/oufits/${id}/piezas/0`, { data: { prenda: null } });
    await page.route("**/guardado", (ruta) =>
      ruta.fulfill({ status: 409, json: { error: "Este oufit aún no está listo para guardarlo." } }),
    );
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText("aún no está listo")).toBeInViewport();
    await expect(page.getByRole("article")).toContainText("Quitaste esta prenda");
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
    // Mientras se cierra el recorte, el aviso está también en él: el primero es el de la sección.
    await expect(page.getByText("no es una foto que podamos usar").first()).toBeVisible();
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
