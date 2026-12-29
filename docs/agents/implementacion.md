# Implementar en oufit

## Datos y app del dueño

- `datos/` tiene sus fotos y prendas reales, y su app suele estar encendida en el puerto 3000. Deja ambos como están: para probar, usa otro puerto y una carpeta temporal en `OUFIT_DATOS`.
- Todo cambio de esquema migra la base existente al abrir la app, sin perder nada, y lleva una prueba que parte del esquema anterior (hay ejemplos en `tests/conservar-prendas.test.ts`).
- `.env` tiene su key en `LLM_API_KEY`. Usa el nombre de la variable; su valor se queda en ese archivo.
- Enciende la app con `OUFIT_FOTOGRAFO=simulado`: el modelo real pide unos 7 GB de memoria.
- El trabajo se queda en esta computadora. Push y PR, solo si el dueño los pide.

## Pruebas

- Puntos de prueba ya acordados: la API HTTP (principal) y pocos recorridos de navegador. Ver "Testing Decisions" en la spec.
- La interfaz de una compilación de prueba va en `.next-pruebas` (`OUFIT_COMPILACION`), porque la app encendida usa `.next`.

## Tickets

- Lee los `## Comments` de los tickets anteriores: dejan notas para el tuyo. Deja las tuyas al cerrar.
- Si varios se implementan a la vez, cada uno va en su worktree, en `../oufit-worktrees/`, con la rama `<feature>-ticket-NN` a partir de la de integración, `<feature>`. `.scratch/` no aparece en los worktrees: lee y actualiza los tickets en la carpeta principal del proyecto.
- Identificadores, textos y commits en español.
