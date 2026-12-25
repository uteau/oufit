import type { Locator, Page } from "@playwright/test";
import sharp from "sharp";
import { expect, opcion, test } from "./app";

const elegir = (page: Page, buffer: Buffer) =>
  page
    .getByLabel("Elegir de la galería")
    .setInputFiles({ name: "prenda.jpg", mimeType: "image/jpeg", buffer });

const foto = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#a33" } }).jpeg();

const SIN_CONEXION = /No pudimos conectar con oufit/;

test("del clóset vacío a una prenda lista, sin recargar, que sigue ahí al reiniciar", async ({
  page,
  app,
}) => {
  await page.goto(app.url);
  await expect(page.getByText("Tu clóset está vacío")).toBeVisible();
  await expect(page.getByText("superficie de un solo color, sin estampados")).toBeVisible();
  await expect(page.getByLabel("Tomar foto")).toHaveAttribute("capture", "environment");

  await elegir(page, await foto(1200, 1600).toBuffer());
  await expect(page.getByText("Procesando…")).toBeVisible();
  await expect(page.getByText("Procesando…")).toBeHidden();
  await expect(page.getByRole("img")).toHaveCount(1);

  await app.reiniciar();
  await page.reload();
  await expect(page.getByText("1 prenda")).toBeVisible();
});

for (const [nombre, ancho, alto] of [
  ["vertical", 1200, 1600],
  ["horizontal", 1600, 1200],
] as const) {
  test(`una foto ${nombre} se ve entera y llena su cuadro sin desbordar la pantalla`, async ({
    page,
    app,
  }) => {
    // Marcas en los cuatro bordes: si la cuadrícula recorta la foto, alguna desaparece.
    const marcada = await foto(ancho - 200, alto - 200)
      .extend({ top: 100, bottom: 100, left: 100, right: 100, background: "#00f" })
      .toBuffer();
    await page.goto(app.url);
    await elegir(page, marcada);
    await expect(page.getByText("1 prenda")).toBeVisible();
    await expect(page.getByText("Procesando…")).toBeHidden();
    const imagen = page.getByRole("img");
    await imagen.evaluate((img: HTMLImageElement) => img.decode());

    const { data, info } = await sharp(await imagen.screenshot())
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const esMarca = (x: number, y: number) => {
      const i = (y * info.width + x) * info.channels;
      return data[i]! < 80 && data[i + 1]! < 80 && data[i + 2]! > 180;
    };
    const mitadX = Math.floor(info.width / 2);
    const mitadY = Math.floor(info.height / 2);
    const altoVisible = (info.width * alto) / ancho;
    const arriba = Math.round((info.height - altoVisible) / 2) + 4;
    expect({
      izquierda: esMarca(4, mitadY),
      derecha: esMarca(info.width - 5, mitadY),
      arriba: esMarca(mitadX, arriba),
      abajo: esMarca(mitadX, info.height - 1 - arriba),
    }).toEqual({ izquierda: true, derecha: true, arriba: true, abajo: true });

    const cuadro = (await imagen.locator("..").boundingBox())!;
    expect(cuadro.height).toBeCloseTo((await imagen.boundingBox())!.height, 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });
}

test("una foto tomada con el celular en vertical se ve derecha", async ({ page, app }) => {
  await page.goto(app.url);
  await elegir(page, await foto(1600, 1200).withMetadata({ orientation: 6 }).toBuffer());
  const medidas = await page.getByRole("img").evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  });
  expect(medidas).toEqual([600, 800]);
});

test("un archivo rechazado explica por qué", async ({ page, app }) => {
  await page.goto(app.url);
  await elegir(page, Buffer.from("no soy una foto"));
  await expect(page.getByText("no es una foto que podamos usar")).toBeVisible();
  await elegir(page, Buffer.alloc(21 * 1024 * 1024));
  await expect(page.getByText("La foto pesa demasiado. El máximo es 20 MB.")).toBeVisible();
});

test("al abrir, distingue un error del servidor de una falta de conexión", async ({ page, app }) => {
  await page.route("**/api/prendas", (r) =>
    r.fulfill({ status: 500, json: { error: "Mensaje de la API." } }),
  );
  await page.goto(app.url);
  await expect(page.getByText("Mensaje de la API.")).toBeVisible();

  await page.unroute("**/api/prendas");
  await page.route("**/api/prendas", (r) => r.fulfill({ status: 500, body: "sin JSON" }));
  await page.reload();
  await expect(page.getByText("Algo falló en oufit.")).toBeVisible();
  await expect(page.getByText(SIN_CONEXION)).toBeHidden();

  await page.unroute("**/api/prendas");
  await page.route("**/api/prendas", (r) => r.abort());
  await page.reload();
  await expect(page.getByText(SIN_CONEXION)).toBeVisible();
});

test("si la app se apaga, subir una foto avisa de la falta de conexión", async ({ page, app }) => {
  await page.goto(app.url);
  await expect(page.getByText("Tu clóset está vacío")).toBeVisible();
  await app.apagar();
  await elegir(page, await foto(40, 30).toBuffer());
  await expect(page.getByText(SIN_CONEXION)).toBeVisible();
});

test("abrir una prenda, etiquetarla y borrarla", async ({ page, app }) => {
  await page.goto(app.url);
  await elegir(page, await foto(1200, 1600).toBuffer());
  await expect(page.getByText("Faltan etiquetas")).toBeVisible();

  await page.getByRole("link", { name: /^Prenda, subida el/ }).click();
  const detalle = page.getByRole("dialog");
  await expect(detalle.getByRole("img", { name: "Prenda" })).toBeVisible();
  const clases = detalle.getByRole("group", { name: "Clase" });
  await expect(clases.getByText("Elige primero el tipo.")).toBeVisible();
  await expect(clases.getByRole("radio")).toHaveCount(0);
  await opcion(detalle, "Tipo", "Vestido").check();
  await expect(clases.getByRole("radio")).toHaveCount(2);
  await opcion(detalle, "Clase", "Enterizo").check();
  // Con otro tipo se ofrecen otras clases, y la elegida se va.
  await opcion(detalle, "Tipo", "Abrigo").check();
  await expect(clases.getByRole("radio")).toHaveCount(5);
  await expect(clases.getByRole("radio", { checked: true })).toHaveCount(0);
  await opcion(detalle, "Clase", "Blazer").check();
  for (const etiqueta of ["Negro", "Liso", "Formal", "Otoño", "Invierno"])
    await detalle.getByLabel(etiqueta).check();
  await detalle.getByLabel("Otoño").uncheck();
  await detalle.getByLabel("Primavera").check();
  await expect(page.getByRole("dialog", { name: "Abrigo" })).toBeVisible();
  await page.goBack();

  await expect(detalle).toBeHidden();
  await expect(page.getByText("Faltan etiquetas")).toBeHidden();
  // En el orden del año, no en el que se tocaron, y sin esperar a recargar.
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Negro · primavera, invierno")).toBeVisible();
  await page.reload();
  await page.getByRole("link", { name: /^Abrigo, subida el/ }).click();
  await expect(opcion(detalle, "Tipo", "Abrigo")).toBeChecked();
  for (const etiqueta of ["Blazer", "Negro", "Liso", "Formal", "Primavera", "Invierno"])
    await expect(detalle.getByLabel(etiqueta)).toBeChecked();
  await expect(detalle.getByLabel("Otoño")).not.toBeChecked();

  await page.getByRole("button", { name: "Borrar" }).click();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await page.keyboard.press("Escape");
  await expect(detalle).toBeHidden();
  await expect(page.getByText("1 prenda")).toBeVisible();

  await page.getByRole("link", { name: /^Abrigo/ }).click();
  await page.getByRole("button", { name: "Borrar" }).click();
  await page.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(detalle).toBeHidden();
  await expect(page.getByText("Tu clóset está vacío")).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
});

test("una prenda de la v1 conserva su pie y dice que faltan etiquetas hasta tener clase y estampado", async ({
  page,
  app,
}) => {
  await page.goto(app.url);
  await elegir(page, await foto(40, 30).toBuffer());
  const prenda = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: /subida el/ }) });
  await expect(prenda).toContainText("Faltan etiquetas");
  const { prendas } = await (await page.request.get(`${app.url}/api/prendas`)).json();
  const etiquetar = async (data: object) => {
    const ruta = `${app.url}/api/prendas/${prendas[0].id}/etiquetas`;
    expect((await page.request.patch(ruta, { data })).status()).toBe(200);
    await page.reload();
  };

  await etiquetar({ tipo: "abrigo", color: "negro", estilo: "formal", temporadas: ["otoño"] });
  await expect(prenda).toContainText("Negro · otoño");
  await expect(prenda).toContainText("Faltan etiquetas");

  await etiquetar({ clase: "blazer" });
  await expect(prenda).toContainText("Faltan etiquetas");

  await etiquetar({ estampado: "liso" });
  await expect(prenda).toContainText("Negro · otoño");
  await expect(prenda).not.toContainText("Faltan etiquetas");
});

test("si no se puede guardar una etiqueta, lo dice y muestra la que sigue guardada", async ({
  page,
  app,
}) => {
  const detalle = page.getByRole("dialog");
  await page.goto(app.url);
  await elegir(page, await foto(40, 30).toBuffer());
  await expect(page.getByText("Faltan etiquetas")).toBeVisible();
  // Al entrar por la dirección no hay clóset detrás en el historial.
  await page.goto(app.url + (await page.getByRole("link", { name: /subida el/ }).getAttribute("href")));
  await opcion(detalle, "Tipo", "Abrigo").check();
  await page.waitForLoadState("networkidle");

  await page.route("**/etiquetas", (r) => r.abort());
  await opcion(detalle, "Tipo", "Vestido").click();

  await expect(detalle.getByText(SIN_CONEXION)).toBeVisible();
  await expect(opcion(detalle, "Tipo", "Abrigo")).toBeChecked();
  await page.getByRole("button", { name: "Volver al clóset" }).click();
  await expect(detalle).toBeHidden();
  await expect(page.getByText("1 prenda")).toBeVisible();
});

test("si el tipo cambió en otro dispositivo, elegir una clase lo explica y ofrece las que sirven", async ({
  page,
  app,
}) => {
  const detalle = await abrirNueva(page, app.url, await foto(40, 30).toBuffer());
  await opcion(detalle, "Tipo", "Superior").check();
  await page.waitForLoadState("networkidle");
  const id = new URL(page.url()).searchParams.get("prenda");
  await page.request.patch(`${app.url}/api/prendas/${id}/etiquetas`, { data: { tipo: "abrigo" } });

  await opcion(detalle, "Clase", "Camisa").click();

  await expect(detalle.getByText("La clase camisa no es del tipo abrigo.")).toBeVisible();
  await expect(opcion(detalle, "Tipo", "Abrigo")).toBeChecked();
  await opcion(detalle, "Clase", "Blazer").check();
  await expect(detalle.getByRole("alert")).toBeEmpty();
  await expect(opcion(detalle, "Clase", "Blazer")).toBeChecked();
});

test("una prenda que ya se borró en otro dispositivo sale de la pantalla al borrarla", async ({
  page,
  app,
}) => {
  await page.goto(app.url);
  await elegir(page, await foto(40, 30).toBuffer());
  await expect(page.getByText("Faltan etiquetas")).toBeVisible();
  await page.getByRole("link", { name: /^Prenda/ }).click();
  const id = new URL(page.url()).searchParams.get("prenda");
  expect((await page.request.delete(`${app.url}/api/prendas/${id}`)).status()).toBe(204);

  await page.getByRole("button", { name: "Borrar" }).click();
  await page.getByRole("button", { name: "Sí, borrar" }).click();

  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText("Tu clóset está vacío")).toBeVisible();
});

test("marcar una temporada conserva las que se guardaron desde otro dispositivo", async ({
  page,
  app,
}) => {
  await page.goto(app.url);
  await elegir(page, await foto(40, 30).toBuffer());
  await expect(page.getByText("Faltan etiquetas")).toBeVisible();
  await page.getByRole("link", { name: /^Prenda/ }).click();
  const id = new URL(page.url()).searchParams.get("prenda");
  await page.request.patch(`${app.url}/api/prendas/${id}/etiquetas`, {
    data: { temporadas: ["verano"] },
  });

  const detalle = page.getByRole("dialog");
  await detalle.getByLabel("Invierno").check();

  await expect(detalle.getByLabel("Verano")).toBeChecked();
  await expect(detalle.getByLabel("Invierno")).toBeChecked();
  const guardada = await (await page.request.get(`${app.url}/api/prendas/${id}`)).json();
  expect(guardada.etiquetas.temporadas.valor).toEqual(["verano", "invierno"]);
});

test("salir del detalle durante un borrado no cierra otra prenda ni oculta el fallo", async ({
  page,
  app,
}) => {
  await page.goto(app.url);
  const prendas = page.getByRole("link", { name: /subida el/ });
  for (const cuantas of [1, 2]) {
    await elegir(page, await foto(40, 30).toBuffer());
    await expect(prendas).toHaveCount(cuantas);
  }
  const detalle = page.getByRole("dialog");
  const borrarYSalir = async () => {
    await prendas.first().click();
    await page.getByRole("button", { name: "Borrar" }).click();
    await page.getByRole("button", { name: "Sí, borrar" }).click();
    await page.goBack();
    await expect(detalle).toBeHidden();
  };

  // El primer borrado no llega a la app; el segundo sí. Los dos responden tarde.
  let responder = Promise.withResolvers<void>();
  await page.route("**/api/prendas/*", async (ruta) => {
    if (ruta.request().method() !== "DELETE") return ruta.continue();
    await responder.promise;
    await ruta.abort();
  });
  await borrarYSalir();
  responder.resolve();
  await expect(page.getByText(/No pudimos borrar la prenda/)).toBeVisible();

  await page.unroute("**/api/prendas/*");
  responder = Promise.withResolvers<void>();
  await page.route("**/api/prendas/*", async (ruta) => {
    if (ruta.request().method() === "DELETE") await responder.promise;
    await ruta.continue();
  });
  await borrarYSalir();
  await prendas.last().click();
  await expect(detalle).toBeVisible();
  const abierta = page.url();
  responder.resolve();
  await expect(page.getByText("1 prenda", { exact: true })).toBeAttached();
  // Da tiempo a que un cierre equivocado llegue a verse.
  await page.waitForTimeout(300);
  await expect(detalle).toBeVisible();
  expect(page.url()).toBe(abierta);
});

/** Sube una prenda, espera a que esté lista y abre su detalle. */
async function abrirNueva(page: Page, url: string, buffer: Buffer) {
  await page.goto(url);
  await elegir(page, buffer);
  await expect(page.getByText("Faltan etiquetas")).toBeVisible();
  await page.getByRole("link", { name: /^Prenda/ }).click();
  return page.getByRole("dialog");
}

test("comparar el antes y el después, y cambiar la foto sin perder las etiquetas", async ({
  page,
  app,
}) => {
  const detalle = await abrirNueva(page, app.url, await foto(1200, 1600).toBuffer());
  await opcion(detalle, "Tipo", "Abrigo").check();

  await detalle.getByRole("button", { name: "Comparar con la foto original" }).click();
  const original = detalle.getByRole("img", { name: "Antes: tu foto" });
  const catalogo = detalle.getByRole("img", { name: "Después: foto de catálogo" });
  for (const imagen of [original, catalogo]) await expect(imagen).toBeInViewport({ ratio: 1 });
  await expect(detalle.getByText("Antes", { exact: true })).toBeVisible();
  await expect(detalle.getByText("Después", { exact: true })).toBeVisible();

  await detalle.getByText("¿No te convence la foto?").click();
  await detalle
    .getByLabel("Elegir otra foto")
    .setInputFiles({ name: "otra.jpg", mimeType: "image/jpeg", buffer: await foto(800, 600).toBuffer() });

  const ancho = (imagen: typeof original) =>
    imagen.evaluate((img: HTMLImageElement) => img.naturalWidth);
  await expect.poll(() => ancho(original)).toBe(800);
  await expect.poll(() => ancho(catalogo)).toBe(800);
  await expect(opcion(detalle, "Tipo", "Abrigo")).toBeChecked();
  await detalle.getByRole("button", { name: "Ver en grande" }).click();
  await expect(detalle.getByRole("img", { name: "Abrigo" })).toBeVisible();
});

test("mientras se vuelve a procesar, lo dice y no deja lanzarlo otra vez", async ({ page, app }) => {
  const detalle = await abrirNueva(page, app.url, await foto(40, 30).toBuffer());
  const responder = Promise.withResolvers<void>();
  let pedidos = 0;
  await page.route("**/procesamiento", async (ruta) => {
    pedidos++;
    await responder.promise;
    await ruta.continue();
  });
  await detalle.getByText("¿No te convence la foto?").click();
  const reprocesar = detalle.getByRole("button", { name: "Volver a procesar" });

  await reprocesar.press("Enter");

  await expect(detalle.getByText("Preparando la foto de catálogo…")).toBeVisible();
  await expect(reprocesar).toBeDisabled();
  await expect(reprocesar).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(detalle.getByLabel("Elegir otra foto")).toBeDisabled();
  responder.resolve();
  await expect(detalle.getByText("Preparando la foto de catálogo…")).toBeHidden();
  await expect(reprocesar).toBeEnabled();
  await expect(reprocesar).toBeFocused();
  expect(pedidos).toBe(1);
});

test("si no se puede cambiar la foto, dice por qué y la prenda sigue igual", async ({
  page,
  app,
}) => {
  const detalle = await abrirNueva(page, app.url, await foto(40, 30).toBuffer());
  await detalle.getByText("¿No te convence la foto?").click();
  const otra = detalle.getByLabel("Elegir otra foto");

  await otra.setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no") });
  await expect(detalle.getByText("no es una foto que podamos usar")).toBeVisible();
  await otra.setInputFiles({
    name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(21 * 1024 * 1024),
  });
  await expect(detalle.getByText("La foto pesa demasiado. El máximo es 20 MB.")).toBeVisible();
  await expect(otra).toBeEnabled();

  // Si el dueño ya volvió al clóset, el aviso sale ahí.
  const responder = Promise.withResolvers<void>();
  await page.route("**/fotos/original", async (ruta) => {
    await responder.promise;
    await ruta.abort();
  });
  await otra.setInputFiles({
    name: "a.jpg", mimeType: "image/jpeg", buffer: await foto(40, 30).toBuffer(),
  });
  await expect(detalle.getByText("Subiendo tu foto…")).toBeVisible();
  await page.goBack();
  await expect(detalle).toBeHidden();
  responder.resolve();
  await expect(page.getByText(/No pudimos cambiar la foto/)).toBeVisible();
});

test("reprocesar una prenda borrada en otro dispositivo lo dice y la quita de la pantalla", async ({
  page,
  app,
}) => {
  const detalle = await abrirNueva(page, app.url, await foto(40, 30).toBuffer());
  const id = new URL(page.url()).searchParams.get("prenda");
  await page.request.delete(`${app.url}/api/prendas/${id}`);

  await detalle.getByText("¿No te convence la foto?").click();
  await detalle.getByRole("button", { name: "Volver a procesar" }).click();

  await expect(detalle).toBeHidden();
  await expect(page.getByText("No encontramos esa prenda.")).toBeVisible();
  await expect(page.getByText("Tu clóset está vacío")).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
});

test("corregir una prenda borrada en otro dispositivo lo dice y la quita de la pantalla", async ({
  page,
  app,
}) => {
  const detalle = await abrirNueva(page, app.url, await foto(40, 30).toBuffer());
  const id = new URL(page.url()).searchParams.get("prenda");
  await page.request.delete(`${app.url}/api/prendas/${id}`);

  await opcion(detalle, "Tipo", "Vestido").click();

  await expect(detalle).toBeHidden();
  await expect(page.getByText("No encontramos esa prenda.")).toBeVisible();
  await expect(page.getByText("Tu clóset está vacío")).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
});

/** Con otra prenda procesándose, el clóset se vuelve a consultar solo. Devuelve la prenda abierta. */
async function consultarCadaSegundo(page: Page, url: string) {
  const id = new URL(page.url()).searchParams.get("prenda");
  await page.request.post(`${url}/api/prendas`, {
    multipart: {
      foto: { name: "otra.jpg", mimeType: "image/jpeg", buffer: await foto(40, 30).toBuffer() },
    },
  });
  await page.route("**/api/prendas", async (ruta) => {
    const respuesta = await ruta.fetch();
    const { prendas } = await respuesta.json();
    const procesando = (p: { id: string }) => (p.id === id ? p : { ...p, estado: "procesando" });
    await ruta.fulfill({ response: respuesta, json: { prendas: prendas.map(procesando) } });
  });
  await page.reload();
  return id;
}

test("si la prenda abierta se borra en otro dispositivo, se cierra sin dejar pasos de más hacia atrás", async ({
  page,
  app,
}) => {
  const detalle = await abrirNueva(page, app.url, await foto(40, 30).toBuffer());
  const id = await consultarCadaSegundo(page, app.url);
  await expect(detalle).toBeVisible();

  await page.request.delete(`${app.url}/api/prendas/${id}`);

  await expect(detalle).toBeHidden();
  await expect(page).toHaveURL(`${app.url}/`);
  await expect(page.getByText("No encontramos esa prenda.")).not.toBeAttached();

  // Una consulta a medias al apagar la app haría fallar la prueba.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  // También si se entra con su dirección.
  await page.goto(`${app.url}/?prenda=${id}`);
  await expect(page).toHaveURL(`${app.url}/`);
});

test("si la prenda desaparece mientras se sube su foto nueva, dice que no se guardó", async ({
  page,
  app,
}) => {
  const detalle = await abrirNueva(page, app.url, await foto(40, 30).toBuffer());
  const id = await consultarCadaSegundo(page, app.url);
  const responder = Promise.withResolvers<void>();
  await page.route("**/fotos/original", async (ruta) => {
    await responder.promise;
    await ruta.continue();
  });
  await detalle.getByText("¿No te convence la foto?").click();
  await detalle.getByLabel("Elegir otra foto").setInputFiles({
    name: "otra.jpg", mimeType: "image/jpeg", buffer: await foto(40, 30).toBuffer(),
  });
  await expect(detalle.getByText("Subiendo tu foto…")).toBeVisible();

  await page.request.delete(`${app.url}/api/prendas/${id}`);
  await expect(detalle).toBeHidden();
  responder.resolve();

  await expect(page.getByText("No encontramos esa prenda.")).toBeVisible();
  // Una consulta a medias al apagar la app haría fallar la prueba.
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("si la API rechaza un cambio se vuelve a consultar, sin conexión no, y borrar lo que ya no está no avisa", async ({
  page,
  app,
}) => {
  const detalle = await abrirNueva(page, app.url, await foto(40, 30).toBuffer());
  const alerta = detalle.getByRole("alert");
  await page.waitForLoadState("networkidle");
  let consultas = 0;
  page.on("request", (peticion) => {
    if (peticion.method() === "GET" && peticion.url() === `${app.url}/api/prendas`) consultas++;
  });

  await page.route("**/etiquetas", (r) => r.abort());
  await opcion(detalle, "Tipo", "Vestido").click();
  await expect(alerta).toHaveText(SIN_CONEXION);
  expect(consultas).toBe(0);

  await page.route("**/etiquetas", (r) => r.fulfill({ status: 500, json: { error: "Algo falló." } }));
  await opcion(detalle, "Tipo", "Vestido").click();
  await expect(alerta).toHaveText("Algo falló.");
  expect(consultas).toBe(1);

  const id = new URL(page.url()).searchParams.get("prenda");
  await page.request.delete(`${app.url}/api/prendas/${id}`);
  await detalle.getByRole("button", { name: "Borrar" }).click();
  await detalle.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(page.getByText("Tu clóset está vacío")).toBeVisible();
  await expect(detalle).toBeHidden();
  await expect(page.getByText("No encontramos esa prenda.")).not.toBeAttached();
});

for (const [cuando, borradoResponde] of [
  ["después de borrar la prenda", "antes"],
  ["mientras se borra la prenda", "después"],
] as const) {
  test(`si la foto nueva llega ${cuando}, no hay ningún aviso`, async ({ page, app }) => {
    const detalle = await abrirNueva(page, app.url, await foto(40, 30).toBuffer());
    const borrada = Promise.withResolvers<void>();
    const responderBorrado = Promise.withResolvers<void>();
    await page.route("**/fotos/original", async (ruta) => {
      await borrada.promise;
      await ruta.continue();
    });
    await page.route("**/api/prendas/*", async (ruta) => {
      if (ruta.request().method() !== "DELETE") return ruta.continue();
      const respuesta = await ruta.fetch();
      if (borradoResponde === "después") {
        borrada.resolve();
        await responderBorrado.promise;
      }
      await ruta.fulfill({ response: respuesta });
    });
    const cambio = page.waitForResponse("**/fotos/original");

    await detalle.getByText("¿No te convence la foto?").click();
    await detalle.getByLabel("Elegir otra foto").setInputFiles({
      name: "otra.jpg", mimeType: "image/jpeg", buffer: await foto(40, 30).toBuffer(),
    });
    await expect(detalle.getByText("Subiendo tu foto…")).toBeVisible();
    await detalle.getByRole("button", { name: "Borrar" }).click();
    await detalle.getByRole("button", { name: "Sí, borrar" }).click();
    if (borradoResponde === "antes") {
      await expect(page.getByText("Tu clóset está vacío")).toBeVisible();
      borrada.resolve();
    }

    expect((await cambio).status()).toBe(404);
    // Da tiempo a que un aviso equivocado llegue a verse.
    await page.waitForTimeout(300);
    await expect(page.getByText("No encontramos esa prenda.")).not.toBeAttached();
    responderBorrado.resolve();
    await expect(page.getByText("Tu clóset está vacío")).toBeVisible();
    await expect(detalle).toBeHidden();
    await expect(page.getByText("No encontramos esa prenda.")).not.toBeAttached();
  });
}

test("si otro dispositivo se adelantó al volver a procesar, el toque siempre tiene respuesta", async ({
  page,
  app,
}) => {
  const detalle = await abrirNueva(page, app.url, await foto(40, 30).toBuffer());
  const { prendas } = await (await page.request.get(`${app.url}/api/prendas`)).json();
  const OCUPADA = "Esta prenda ya se está procesando. Espera a que termine.";
  await page.route("**/procesamiento", (r) => r.fulfill({ status: 409, json: { error: OCUPADA } }));
  await detalle.getByText("¿No te convence la foto?").click();
  const reprocesar = detalle.getByRole("button", { name: "Volver a procesar" });
  const alerta = detalle.getByRole("alert");

  // El otro está cambiando la foto: la prenda todavía figura como lista.
  await reprocesar.click();
  await expect(alerta).toHaveText(OCUPADA);

  await page.route("**/api/prendas", (r) => r.abort());
  const consulta = page.waitForEvent("requestfailed");
  await reprocesar.click();
  await consulta;
  await expect(alerta).toHaveText(OCUPADA);

  // Si ya se ve procesándose, no hace falta un aviso.
  await page.route("**/api/prendas", (r) =>
    r.fulfill({ json: { prendas: [{ ...prendas[0], estado: "procesando" }] } }),
  );
  await reprocesar.click();
  await expect(detalle.getByText("Preparando la foto de catálogo…")).toBeVisible();
  await expect(alerta).toBeEmpty();
});

test("una etiqueta corregida mientras se sube otra foto no vuelve a la anterior", async ({
  page,
  app,
}) => {
  const detalle = await abrirNueva(page, app.url, await foto(40, 30).toBuffer());
  await opcion(detalle, "Tipo", "Vestido").check();
  await page.waitForLoadState("networkidle");
  const { prendas } = await (await page.request.get(`${app.url}/api/prendas`)).json();
  const responder = Promise.withResolvers<void>();
  await page.route("**/fotos/original", async (ruta) => {
    await responder.promise;
    await ruta.fulfill({ status: 202, json: { ...prendas[0], estado: "procesando" } });
  });
  // Sin consultas, lo que se ve es lo que dejó la respuesta.
  await page.route("**/api/prendas", (r) => r.abort());

  await detalle.getByText("¿No te convence la foto?").click();
  await detalle.getByLabel("Elegir otra foto").setInputFiles({
    name: "otra.jpg", mimeType: "image/jpeg", buffer: await foto(40, 30).toBuffer(),
  });
  const guardada = page.waitForResponse("**/etiquetas");
  await opcion(detalle, "Tipo", "Abrigo").check();
  await guardada;
  responder.resolve();

  await expect(detalle.getByText("Preparando la foto de catálogo…")).toBeVisible();
  await expect(opcion(detalle, "Tipo", "Abrigo")).toBeChecked();
});

test("la cuadrícula usa fotos ligeras y el detalle, la completa", async ({ page, app }) => {
  const ancho = (imagen: Locator) =>
    imagen.evaluate(async (img: HTMLImageElement) => (await img.decode(), img.naturalWidth));
  const detalle = await abrirNueva(page, app.url, await foto(1200, 1600).toBuffer());

  expect(await ancho(detalle.getByRole("img", { name: "Prenda" }))).toBe(1200);
  await page.goBack();
  await expect(detalle).toBeHidden();
  expect(await ancho(page.getByRole("img"))).toBe(600);
});

test("el detalle se maneja con el teclado sin perder el foco, y un doble toque no sale de la app", async ({
  page,
  app,
}) => {
  const detalle = await abrirNueva(page, app.url, await foto(40, 30).toBuffer());
  const boton = (name: string) => detalle.getByRole("button", { name });

  await boton("Comparar con la foto original").press("Enter");
  await expect(boton("Ver en grande")).toBeFocused();
  await boton("Ver en grande").press("Enter");
  await expect(boton("Comparar con la foto original")).toBeFocused();
  await boton("Borrar").press("Enter");
  await expect(boton("Cancelar")).toBeFocused();
  await boton("Cancelar").press("Enter");
  await expect(boton("Borrar")).toBeFocused();

  await boton("Volver al clóset").dblclick({ noWaitAfter: true });
  await expect(detalle).toBeHidden();
  await page.waitForTimeout(300);
  expect(page.url()).toBe(`${app.url}/`);
  await expect(page.getByRole("link", { name: /^Prenda/ })).toBeFocused();
});
