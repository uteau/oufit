# 0003: La etiqueta del dueño siempre gana

**Estado:** vigente
**Fecha:** 2026-12-23

## Contexto

La IA sugiere etiquetas y se equivoca. Además, las sugerencias llegan después de la foto, cuando el dueño ya pudo corregirlas.

## Decisión

Cada etiqueta guarda su origen: `dueno` o `ia`. La IA nunca cambia una etiqueta del dueño ni vuelve a llenar un campo que vació a propósito. Sus respuestas se validan contra listas cerradas, y un valor desconocido se descarta.

## Consecuencias

- Volver a procesar una prenda o cambiar su foto no pierde correcciones.
- La app funciona completa sin IA, salvo recrear una inspo: las etiquetas se ponen a mano.
- Una clase debe pertenecer al tipo de la prenda. Si cambia el tipo y la clase ya no corresponde, se vacía, y la IA puede sugerir otra.
