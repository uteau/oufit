# Plan de producción de oufit

| | |
|---|---|
| **Estado** | Aprobado. Implementación no iniciada |
| **Fecha** | 2026-12-29 |
| **Alcance** | Pasar de una app local para una persona a un servicio en la nube con registro abierto |
| **Vigencia de los precios** | Consultados el 2026-12-29. Deben verificarse antes de empezar |

## Resumen

- **Viabilidad:** el proyecto es viable si el recorte, las fotos y la base de datos salen del proceso web.
- **Arquitectura:** web y trabajadores en Cloud Run, datos y fotos en Supabase, y recorte con GPU por segundo en Modal.
- **Costo estimado:** 45 USD al mes con 100 usuarios activos y 113 USD con 1.000, con un margen de ±50 % hasta medir.
- **Plazo:** unas 5 semanas, incluida una beta cerrada de dos.
- **Riesgo principal:** los errores de concurrencia al pasar de un servidor a varios.

## 1. Contexto

oufit funciona para una sola persona, en su computadora. El objetivo es que cualquiera pueda registrarse. Se evaluó mantener el recorte local y **se descartó porque no escala**.

## 2. Evaluación del estado actual

Hoy todo vive en un único proceso, y por eso no se puede sumar un segundo servidor.

| Área | Estado | Motivo |
|---|---|---|
| Producto | Por validar | El uso real suma 11 prendas y un oufit guardado. La meta de la primera versión era 20 prendas |
| Interfaz y API | Aprovechable | La API no depende de Next.js. Las piezas de IA ya son intercambiables |
| Pruebas | Fortaleza | 263 de API y módulos, y 84 de navegador: protegen el cambio de base de datos |
| Datos y concurrencia | **Requiere rediseño** | SQLite, archivos en disco y colas en memoria |
| Recorte | **Requiere reemplazo** | 11 a 12 s y 7 GB de memoria por foto, de una en una |
| Cuentas, límites, legal, operación | Por construir | El alcance original era de uso personal |

### Por qué el recorte local no escala

| Escenario | Local, una foto a la vez | Nube, 10 GPU como máximo |
|---|---|---|
| Capacidad | unas 5 fotos por minuto | unas 300 por minuto* |
| Una persona sube 20 fotos | 4 min | menos de 1 min* |
| 50 personas nuevas suben 40 fotos cada una | **6 a 7 horas** | unos 7 min* |
| Sin nadie usándola | se paga el servidor completo | 0 USD |

\* Supone 2 s de GPU por foto. Se medirá en la fase 0.

Duplicar la capacidad local exige otros 7 GB de memoria por cada foto simultánea.

## 3. Metas que guían las decisiones

| Meta | Valor |
|---|---|
| Abrir el clóset | menos de 1,5 s (p95), con 4G |
| Foto de catálogo lista, con GPU activa | menos de 8 s (p95) |
| Foto de catálogo lista, con GPU en frío | menos de 25 s (p95) |
| Disponibilidad mensual | 99,5 % |
| Pérdida máxima de datos / tiempo para recuperar | 24 h / 4 h |

Son objetivos, no mediciones.

## 4. Arquitectura propuesta

![Diagrama de arquitectura: el celular usa la web y API en Cloud Run y sube las fotos directo a Supabase Storage. La web guarda datos en Postgres y encola trabajos en Cloud Tasks. Un trabajador recorta con GPU en Modal, consulta a Gemini y guarda los resultados](diagramas/arquitectura.svg)

1. El celular sube la foto directo al almacenamiento privado, con un permiso temporal.
2. La web registra el trabajo en Postgres, lo pone en la cola y responde sin esperar.
3. El trabajador recorta la foto en la GPU, pide las etiquetas a Gemini y guarda los resultados.

La web, los trabajadores y la GPU crecen por separado.

## 5. Decisiones y justificación

### D1. Recorte: el mismo modelo, en GPU por segundo, en Modal

| Opción | Costo | Respuesta | Decisión |
|---|---|---|---|
| **Modal, GPU L4** | 0,000206 USD/s, solo GPU. Apaga a los 60 s | Contenedor en cerca de 1 s, más la carga del modelo | **Elegida** |
| Replicate | unos 0,0017 USD por foto | 2 s activo, pero en frío puede tardar "varios minutos" | Respaldo |
| Cloud Run con GPU | cerca de 1 USD/h, con hasta 10 min encendida tras cada uso | Arranca en unos 5 s | Cara con poco tráfico |
| Bria, en fal | 0,018 USD por foto | Sin medir | Unas 10 veces más cara que Replicate |
| En el celular | 0 USD | Descarga de más de 100 MB; depende del teléfono | Reevaluar más adelante |

- **Por qué:** conserva la calidad ya validada, escala sola y no cobra en reposo. El modelo tiene licencia MIT, lo que evita depender del proveedor.
- **Qué se acepta:** mantener un servicio pequeño en Python.
- **Impacto en el código:** bajo. La interfaz `Recortador` (`src/closet/fotografo-local.ts`) ya separa el recorte de la composición.

### D2. Postgres, login y fotos: Supabase Pro

- **Por qué Postgres:** varios servidores deben escribir a la vez. SQLite en un disco local no lo permite.
- **Por qué Supabase:** reúne base, login y fotos por 25 USD al mes, y soporta 100.000 usuarios activos. Neon con Cloudflare R2 ahorra en tráfico, pero suma proveedores y obliga a operar el login.
- **Qué se acepta:** sus respaldos **no incluyen las fotos**. Se copian aparte cada día.
- **Salida:** es Postgres estándar, así que se puede migrar.

### D3. Web y trabajadores: Cloud Run

- **Por qué:** usa el mismo contenedor para ambos, suma instancias según la demanda y admite `sharp` sin cambios.
- **Por qué no Vercel:** su límite normal es de 4,5 MB por petición y harían falta los trabajadores en otro lado.
- **Por qué no Kubernetes ni un servidor propio:** exigen operación continua que una sola persona no debería asumir.
- Una instancia web queda siempre encendida, por unos 13 USD al mes, para evitar arranques lentos.

### D4. Cola: Cloud Tasks, con el estado en Postgres

- **Por qué:** las colas actuales viven en memoria: se pierden al reiniciar y no se comparten. Cloud Tasks reintenta, y limita cuántos trabajos corren a la vez, lo que **también limita el gasto**. El primer millón de operaciones al mes es gratis.
- Cada trabajo se puede repetir sin duplicar resultados. Una revisión periódica recupera los que queden atascados.

### D5. Las fotos no pasan por la web

- El celular las reduce a 2400 px, les quita la ubicación y las sube directo con un permiso temporal.
- **Por qué:** hoy pesan 2,3 MB de media. Reducirlas acelera la subida con datos móviles y baja el almacenamiento.
- El servidor vuelve a validarlas: no confía en el celular.
- Las miniaturas se guardan una vez. Hoy se recalculan en cada petición sin caché.

### D6. Menos consultas mientras se procesa

Hoy cada pantalla pide **todo el clóset cada segundo**. Con 100 personas esperando, son 100 consultas completas por segundo. Se consultarán solo las prendas pendientes, cada 1, 2 y luego 4 s. Se descarta una conexión permanente: mantendría instancias encendidas y cuesta más.

### D7. Gemini de pago, con permiso y tope

- **Por qué:** el plan gratuito permite a Google usar las fotos, y sus condiciones exigen el de pago para usuarios de Europa y el Reino Unido.
- Prohíben apps que probablemente usen menores de 18: el registro será **solo para mayores de edad**.
- Si se agota el tope, las etiquetas se ponen a mano y lo demás sigue funcionando.

### D8. Entrar solo con Google al principio

Evita contraseñas, correos y recuperación de cuentas. Si en la beta alguien no puede entrar, se añade un enlace por correo.

### D9. Todo en Virginia (EE. UU.)

- **Por qué:** la app consulta varias veces la base por petición, así que deben estar juntas. Google no ofrece GPU L4 en Sudamérica, y Virginia deja abierta esa salida.
- **Qué se acepta:** más latencia desde Sudamérica. Se mide en la fase 0. La región de Supabase **no se puede cambiar después**; si no se cumple la meta, se evalúa São Paulo.

### D10. No mantener dos versiones

La versión local quedará en la etiqueta de git `local`, que se creará antes de la fase 1. La nube sigue en `main`, solo con Postgres. Sostener SQLite y Postgres a la vez duplicaría pruebas y errores.

### D11. Un solo repositorio, público

- **Por qué:** el mismo repositorio muestra el proyecto y publica la app. Dos copias se desactualizarían entre sí.
- La seguridad no depende de esconder el código. Las claves van en el gestor de secretos de la nube, y las fotos y los datos de usuarios nunca entran en git.
- Las pruebas de cambios propuestos por terceros corren sin acceso a claves ni a la publicación.
- **Qué se acepta:** cualquiera puede leer el código, también un competidor.

## 6. Costos mensuales estimados

Supuestos: 20 % de usuarios nuevos con 40 prendas, el resto agrega 5, y cada uno recrea 4 inspos. Son unas 12 fotos por usuario activo, en tandas de 4.

| Concepto (USD) | 100 activos | 1.000 activos | 10.000 activos |
|---|---|---|---|
| Recorte en Modal | 0, con el crédito de 30 | 37 | 260 |
| Gemini | 2 | 16 | 160 |
| Supabase | 25 | 30 | 116 |
| Cloud Run y cola | 15 | 25 | 100 |
| Dominio y copia de fotos | 3 | 5 | 15 |
| **Total** | **45** | **113** | **651** |
| **Por usuario activo** | 0,45 | 0,11 | 0,07 |

- Margen de error: ±50 % hasta medir. Los precios son oficiales, salvo dos puntos: el de Gemini y el crédito de Modal se leyeron en resúmenes, y el uso es un supuesto de este plan.
- La beta cuesta menos que su mayor riesgo, un abuso sin límites. Por eso los topes van **antes** de abrir.

**Control del gasto:** alertas a 50, 100 y 150 USD. A los 150, se cierra el registro hasta decidir cómo se financia.

## 7. Plan por fases

El calendario es de **unas 5 semanas**. El desarrollo, con asistencia de un agente de IA, se estima en 3 a 5 horas, con pruebas. El resto del plazo depende de crear cuentas, revisar y completar la beta.

Las tareas marcadas con **(R)** corresponden al responsable del proyecto. Cada fase termina en una condición de avance: si no se cumple, no se pasa a la siguiente.

### Fase 0. Comprobar lo incierto (semana 1)

1. **(R)** Llegar a 20 prendas y recrear 3 inspos desde el celular.
2. **(R)** Crear cuentas en Modal y Supabase.
3. Medir 20 fotos en Modal: calidad frente al recorte actual, tiempo activo, tiempo en frío y costo.
4. Medir la latencia desde un celular a Virginia y São Paulo.

**Condición de avance:** calidad igual o mejor, menos de 25 s en frío y menos de 0,02 USD por foto. Si falla, se prueba Replicate con una instancia reservada.

### Fase 1. Base escalable (semana 2)

1. Escribir la especificación y registrar en [docs/adr/](adr/) las decisiones de este plan que se confirmen.
2. Pasar a Postgres `closet.ts`, `oufits.ts`, `etiquetas-guardadas.ts` y `transaccion.ts`, con migraciones versionadas.
3. Pasar `fotos-guardadas.ts` a almacenamiento privado, con subida directa y miniaturas guardadas.
4. Mover las colas a Cloud Tasks y conectar el recorte en GPU.
5. Hacer que los oufits sin guardar venzan a las 24 h. Hoy se borran al abrir la app, y con varias instancias se perdería trabajo de otras personas.

**Riesgo principal del proyecto:** el código confía en que nada cambia entre dos pasos del mismo proceso (`borrando`, `reemplazando`). Con varios servidores deja de ser cierto. Se sustituye por cambios condicionados en Postgres, con pruebas de dos servidores a la vez.

**Condición de avance:** pasan las pruebas adaptadas con dos instancias simultáneas.

### Fase 2. Cuentas, límites y privacidad (semana 3)

1. Login, sesiones e invitaciones. Reemplaza `DUENO_UNICO` en `src/servidor.ts`.
2. Límites por persona: 150 prendas, 40 fotos y 10 recreaciones al día. Tope global diario para GPU y Gemini.
3. Protección contra peticiones de otros sitios, cabeceras de seguridad y máximo de píxeles por imagen.
4. Permiso para la IA, mayoría de edad, descarga de datos y borrado de cuenta.
5. Cambiar los textos que hablan de `.env`, "la computadora" y "el mismo wifi".
6. **(R)** Revisar la política y los términos con un abogado. Si el servicio opera desde Chile, la Ley 21.719 regiría desde el 15 de octubre de 2027, según 24horas. La fecha debe confirmarse en el Diario Oficial.

**Condición de avance:** ninguna ruta entrega datos ajenos, y superar un límite no genera gasto.

### Fase 3. Operación (semana 3)

1. **(R)** Dominio, Google Cloud con facturación y repositorio público en GitHub.
2. Entornos separados de prueba y producción, con publicación automática tras pasar las pruebas y vuelta atrás en un paso.
3. Registros sin fotos ni datos personales, alertas de errores, espera en cola y gasto.
4. Copia diaria de las fotos y **ensayo de restauración completa**.

**Condición de avance:** se restauró todo en menos de 4 h, y 50 usuarios simulados cumplen las metas.

### Fase 4. Beta y apertura (semanas 4 y 5)

1. **(R)** Invitar a 10 a 20 personas durante dos semanas.
2. Comparar costo y tiempos reales con este plan, y ajustar los límites.
3. Abrir el registro por tramos: 100, 500 y luego 1.000 cuentas.

**Condición de avance:** sin pérdida ni mezcla de datos, metas cumplidas y al menos la mitad de los invitados vuelve en la segunda semana. **Si no vuelven, no se abre:** el problema sería el producto, no la infraestructura.

## 8. Riesgos

| Riesgo | Prob. | Impacto | Respuesta |
|---|---|---|---|
| Errores al pasar a varios servidores | Alta | Alto | Pruebas de concurrencia y beta cerrada |
| Abuso que dispara el gasto | Media | Alto | Límites por persona, tope global y registro por tramos |
| Exponer fotos ajenas | Baja | Muy alto | Fotos privadas, permisos temporales y pruebas por ruta |
| Falla de Modal o Gemini | Media | Medio | La foto espera en cola. Replicate de respaldo; etiquetas a mano |
| Poco uso real | Media | Alto | Validar en la fase 0 y decidir en la beta |

## 9. Cuándo cambiar la arquitectura

| Señal | Cambio |
|---|---|
| Modal supera 250 USD al mes | Comparar con Replicate y con GPU reservada |
| El tráfico de fotos supera 100 USD al mes | Mover las fotos a Cloudflare R2, que no cobra por descarga |
| La base pasa del 60 % de uso sostenido | Subir de tamaño antes de añadir réplicas |

No se construye nada de esto antes de ver la señal.

## 10. Protección de los datos existentes

- La versión local y sus datos no se modifican. Las pruebas usan otra carpeta, otro puerto y fotos de ejemplo.
- La prueba de calidad de la fase 0 enviaría 20 fotos a Modal. Solo se usarán fotos personales con autorización expresa.
- Publicar código o crear recursos de pago requiere la aprobación del responsable.

## 11. Verificación

- `npm run check` pasa en cada ticket, con Postgres real en un contenedor.
- **Aislamiento:** con dos cuentas, cada ruta da 401 sin sesión y 404 con datos ajenos.
- **Concurrencia:** dos servidores borran, reemplazan y procesan la misma prenda sin dejar restos.
- **Fallos:** se corta el trabajador a mitad de una foto, y la prenda termina bien y sin cobro repetido de Gemini cuando ya hay respuesta guardada.
- **Carga:** 50 usuarios suben 10 fotos cada uno, midiendo tiempos y costo.
- **Recorrido real:** registro, subida, recreación y borrado de cuenta desde un celular con datos móviles.

`npm run check` pasó completo el 2026-12-29, antes de empezar la implementación.

## 12. Fuentes

- Recorte: [Modal, precios](https://modal.com/pricing) y [arranque](https://modal.com/docs/guide/cold-start) · [Replicate, BiRefNet](https://replicate.com/men1scus/birefnet) y [arranque](https://replicate.com/docs/reference/how-does-replicate-work) · [fal](https://fal.ai/pricing) · [licencia de BiRefNet](https://github.com/ZhengPeng7/BiRefNet)
- Nube: [Cloud Run](https://cloud.google.com/run/pricing) y [GPU](https://docs.cloud.google.com/run/docs/configuring/services/gpu) · [Cloud Tasks](https://cloud.google.com/tasks/pricing) · [Vercel](https://vercel.com/docs/functions/limitations)
- Datos: [Supabase](https://supabase.com/pricing) y [respaldos](https://supabase.com/docs/guides/platform/backups) · [Neon](https://neon.com/pricing) · [Cloudflare R2](https://developers.cloudflare.com/r2/pricing/)
- Condiciones: [Gemini, precios](https://aistudio.google.com/docs/pricing) y [términos](https://aistudio.google.com/docs/terms) · [24horas, Ley 21.719](https://www.24horas.cl/tendencias/tecnologia-y-ciencias/corriges-tu-rut-pero-sigue-apareciendo-el-antiguo-la-prueba-empresas-ley-datos)
