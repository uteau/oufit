# oufit

Tu clóset en fotos, y oufits armados con la ropa que ya tienes. Fotografías una prenda con el celular y oufit la recorta y la deja como foto de catálogo. Después le muestras un conjunto que te gusta, y te dice con qué prendas tuyas recrearlo y qué te falta.

| Clóset | Prenda | Oufit |
|---|---|---|
| ![Clóset en el celular: las prendas en un collage de distintos tamaños](docs/capturas/closet.jpg) | ![Detalle de un polerón azul, con la foto original y sus etiquetas](docs/capturas/prenda.jpg) | ![Oufit: la inspo junto a un polerón, un jean y unos zapatos del clóset, y un hueco que dice "Te falta un bolso azul"](docs/capturas/oufit.jpg) |

![Clóset en la computadora](docs/capturas/computadora.jpg)

**Estado:** funciona para una sola persona, en su computadora y su wifi. La versión en la nube está planificada, pero no implementada: ver [Camino a producción](#camino-a-producción).

## Cómo está hecho

Next.js, React y TypeScript, con SQLite, `sharp` y ONNX Runtime.

- **El recorte corre en la computadora.** [BiRefNet_lite](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX) se ejecuta en un hilo aparte para no congelar la app. Las fotos no salen de ella, salvo que actives la IA. → [birefnet.ts](src/closet/birefnet.ts)
- **La IA describe y el código elige.** Gemini dice qué lleva la inspo; las prendas se buscan por sus etiquetas, con reglas que se pueden probar. No hay que enviarle el clóset. → [parecido.ts](src/closet/parecido.ts)
- **Lo que elige la persona siempre gana.** Cada etiqueta recuerda si la puso ella o la IA, y la IA nunca cambia las suyas.
- **Las piezas externas se pueden cambiar.** El recorte, las etiquetas y la descripción de la inspo están detrás de interfaces. → [servidor.ts](src/servidor.ts)
- **Pruebas:** 263 de API y módulos, y 84 en un navegador. Se ejecutan en cada commit, sin llamar a servicios externos.

Las decisiones principales, con sus motivos y alternativas, están en [docs/adr/](docs/adr/). El vocabulario está en [GLOSSARY.md](GLOSSARY.md), y los criterios de revisión, en [CODING_STANDARDS.md](CODING_STANDARDS.md).

## Límites actuales

| Límite | Consecuencia |
|---|---|
| Sin cuentas ni contraseña | Solo para una red de confianza; no se debe exponer a internet |
| SQLite, fotos en disco y colas en memoria | Un solo servidor |
| Recorte en CPU, de una foto a la vez | De 11 a 12 s y unos 7 GB de memoria por foto |

Son adecuados para uso personal, pero no para un servicio con muchas personas.

## Camino a producción

El [plan de producción](docs/plan-de-produccion.md) compara alternativas y detalla costos, riesgos y fases. **Aún no está implementado.** Propone:

- Pasar el recorte a GPU que se paga por segundo y se apaga sin uso.
- Reemplazar SQLite por Postgres, y el disco por almacenamiento privado.
- Mover el trabajo pesado a una cola persistente, fuera del servidor web.
- Añadir cuentas, límites de uso y un tope de gasto antes de abrir el registro.

## Abrir la app

La app corre en tu computadora y se abre desde el celular en el mismo wifi.

Necesitas Node.js 24 o posterior.

```bash
npm install
npm run build
npm start
```

En la computadora, abre <http://localhost:3000>.

La primera prenda tarda más: oufit descarga el modelo que recorta la ropa (224 MB) y lo guarda en `datos/modelos/`. Después ya no necesita internet, salvo para lo que hace la IA, si la activas.

Las fotos se recortan en tu computadora, gratis y sin claves. Recortar una foto usa unos 7 GB de memoria durante unos segundos. En WSL2, comprueba que haya esa memoria disponible con `free -h`.

## Etiquetas sugeridas por la IA (opcional)

Gemini puede sugerir el tipo, la clase, el color, el estampado, el estilo y las temporadas de cada prenda. Sin activarlo, o si Gemini falla, las etiquetas se ponen a mano.

**Antes de activarlo, ten en cuenta:**

- **Tus fotos salen de tu computadora.** Cada vez que subes una prenda, la vuelves a procesar, cambias su foto o completas sus etiquetas, su foto de catálogo se envía a Google. Con el plan gratuito, Google puede usarla para mejorar sus productos y puede verla una persona ([condiciones](https://aistudio.google.com/docs/terms)). Evita fotos con caras, documentos u otros datos personales.
- **oufit no puede garantizar que sea gratis.** Solo admite modelos con plan gratuito, pero Google los cobra si el proyecto de tu key tiene facturación, y oufit no puede saberlo.

Para activarlo:

1. Crea una key en <https://aistudio.google.com/apikey>.
2. En <https://aistudio.google.com/projects>, busca el proyecto de esa key. La columna *Billing Tier* debe decir "Set up billing": significa que no tiene facturación. Si dice otra cosa, usa una key de otro proyecto.
3. Si aún no tienes `.env`, créalo con `cp .env.example .env`. Escribe la key en `LLM_API_KEY`, solo en ese archivo.
4. Reinicia la app.

La foto de catálogo aparece sin esperar a la IA; las sugerencias llegan después, solas. Mientras tanto, la prenda dice "Buscando sugerencias…" y ya la puedes etiquetar.

Las sugerencias aparecen con borde punteado en el detalle de la prenda. Al tocar una opción, la etiqueta pasa a ser tuya y la IA ya no la cambia. Las clases dependen del tipo: al cambiarlo, la clase que ya no corresponde se quita. Al elegir una clase, su tipo también pasa a ser tuyo. Si las sugerencias no llegan, la terminal donde corre la app dice por qué. Para desactivarlo, deja `LLM_API_KEY` vacía y reinicia.

Las prendas que ya tenías no se envían solas. Si a alguna le faltan etiquetas, el clóset muestra "Completar etiquetas": dice cuántas fotos enviará a Google y espera tu confirmación. Cada foto gasta una petición de tu cuota. Solo llena los campos vacíos, y no los que vaciaste tú. Si Gemini falla con alguna, puedes repetirlo. Si se alcanza el límite de uso, la key no sirve o Gemini pide saldo, oufit deja de enviar las que faltan.

"Volver a procesar" también pide sugerencias, pero rehace la foto de catálogo y sustituye las sugerencias anteriores; lo que elegiste tú se conserva.

## Recrear una inspo (necesita la key)

En la sección "Oufits", elige la foto de un conjunto que te guste. Ajusta el marco para dejar solo lo que te interesa, o usa la foto entera, y pulsa "Recrear". El recorte se hace en tu celular: lo que queda fuera no sale de él. oufit te responde con las prendas de tu clóset que más se parecen, en qué se diferencian y qué te falta.

**Cada vez que recreas una inspo, se envía a Google** recortada, reducida y sin los datos del celular, como el lugar donde se tomó. Si se ven caras dentro del marco, también se envían: mejor déjalas fuera. Las fotos de tus prendas no se envían: Gemini dice qué lleva la inspo, y oufit busca en tu clóset por sus etiquetas, en tu computadora.

Es una sola petición, con la misma key, el mismo modelo y las mismas condiciones que las sugerencias de etiquetas: con el plan gratuito, Google puede usar la inspo para mejorar sus productos y puede verla una persona. Si falta la key, o la key o el modelo no sirven, esta sección dice cuál es la causa y lo demás funciona igual.

Solo participan las prendas con foto de catálogo y tipo; el oufit dice cuántas quedaron fuera. Como se eligen por sus etiquetas, conviene que estén completas y correctas: a una prenda sin clase ni color no la propone, y sin la clase, un short puede ocupar el lugar de un pantalón del mismo color.

Una prenda con dibujo, como un gráfico o flores, solo se propone si la inspo lleva el mismo, o si Gemini no distinguió cuál lleva. Si no hay otra, queda un hueco, y puedes ponerla tú.

Si Gemini falla, oufit dice por qué y ofrece "Reintentar", que usa la inspo ya recortada y gasta otra petición. oufit nunca reintenta por su cuenta.

Toca una prenda o un hueco para elegir otra del mismo tipo, o para quitar la que hay. No gasta cuota: las diferencias se calculan en tu computadora. En un oufit guardado, el cambio queda al momento. Si borras una prenda de tu clóset, sus oufits se conservan con un hueco en su lugar; antes de borrarla, la app dice en cuántos está.

El oufit es temporal hasta que pulsas "Guardar": si no, se borra con su inspo al descartarlo, al recrear otra o al volver a abrir la app. Antes de descartarlo o de recrear otra, la app te pregunta; al recrear otra también puedes guardarlo ahí mismo. Los guardados quedan en la sección "Oufits", también sin key. Borrar uno borra su inspo y no toca tus prendas; si cambias la foto de una prenda, sus oufits muestran la nueva.

## Abrirla desde el celular

El celular y la computadora deben estar en el mismo wifi.

oufit no tiene contraseña: mientras esté encendida, cualquiera en tu wifi puede ver, subir, cambiar y borrar prendas, ver tus inspos, recrear otras y borrar tus oufits. Úsala solo en una red de confianza.

### Si usas Windows con WSL2: ajuste de red, una sola vez

Requiere Windows 11 22H2 o posterior.

1. En Windows, abre PowerShell **como administrador** y ejecuta `notepad "$env:USERPROFILE\.wslconfig"`. Si pregunta, acepta crear el archivo.
2. Añade estas líneas y guarda. Si ya existe la sección `[wsl2]`, agrega solo la segunda línea dentro de ella.

   ```ini
   [wsl2]
   networkingMode=mirrored
   ```

3. En la misma ventana de PowerShell, permite las conexiones al puerto 3000:

   ```powershell
   New-NetFirewallHyperVRule -Name "oufit" -DisplayName "oufit" -Direction Inbound -VMCreatorId '{40E0AC32-46A5-438A-A0B2-2B479E8F2E90}' -Protocol TCP -LocalPorts 3000
   ```

4. Guarda tu trabajo y reinicia WSL. Esto cierra todo lo que esté abierto en WSL:

   ```powershell
   wsl --shutdown
   ```

### Cada vez

1. En WSL, dentro de la carpeta del proyecto, ejecuta `npm start`.
2. En PowerShell, averigua la dirección de la computadora:

   ```powershell
   (Get-NetIPConfiguration | Where-Object IPv4DefaultGateway).IPv4Address.IPAddress
   ```

   Si aparecen varias, usa la del wifi. Suele empezar por `192.168.`.
3. En el celular, abre `http://DIRECCIÓN:3000`, por ejemplo `http://192.168.1.20:3000`.

### Si no abre en el celular

- Prueba primero `http://localhost:3000` en la computadora. Si ahí tampoco abre, la app no está encendida.
- Comprueba que el celular usa el wifi y no los datos móviles, y que no es una red de invitados: suelen aislar los dispositivos.
- Si el modo `mirrored` no funciona en tu equipo, quítalo de `.wslconfig`, ejecuta `wsl --shutdown`, vuelve a iniciar la app y usa esta alternativa en PowerShell como administrador:

  ```powershell
  $wsl = (wsl hostname -I).Trim().Split(" ")[0]
  netsh interface portproxy add v4tov4 listenport=3000 listenaddress=0.0.0.0 connectport=3000 connectaddress=$wsl
  New-NetFirewallRule -DisplayName "oufit" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow
  ```

  La dirección de WSL puede cambiar al reiniciarlo. Si pasa, repite las dos primeras líneas.

## Tus datos

La base de datos y las fotos se guardan en `datos/`, fuera del control de versiones. Para respaldarlas, cierra la app y copia esa carpeta. La subcarpeta `modelos/` no hace falta respaldarla: se descarga sola. Para usar otra ubicación, define la variable `OUFIT_DATOS`.

## Desarrollo

```bash
npm run dev        # con recarga automática, en http://localhost:3000
npm test           # pruebas por la API HTTP
npm run check      # linter, tipos, pruebas de la API y del navegador; también se ejecuta en cada commit

# Pruebas en un navegador con pantalla de celular; no tocan tus datos
npx playwright install chromium-headless-shell   # una vez, y al actualizar Playwright
npm run test:navegador
```
