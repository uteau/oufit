# 0002: Elegir las prendas por sus etiquetas

**Estado:** vigente
**Fecha:** 2026-12-25

## Contexto

Para recrear una inspo hay que encontrar las prendas más parecidas del clóset. La primera versión enviaba a Gemini la inspo y también fotos de las prendas para compararlas.

Se probaron tres formas de buscar con 3 inspos y 11 prendas. En las 6 piezas con varias candidatas y una respuesta clara, acertaron:

| Método | Aciertos |
|---|---|
| Etiquetas | 6 de 6 |
| FashionSigLIP, huellas visuales | 5 de 6 |
| FashionCLIP, huellas visuales | 2 de 6 |

La muestra es pequeña, y los aciertos los juzgó quien hizo la prueba.

## Decisión

Gemini solo describe la inspo: tipo, clase, color y estampado de cada pieza. La app busca en el clóset comparando esas etiquetas, con reglas propias. Si nada se parece lo suficiente, deja un hueco.

## Consecuencias

- Cada recreación gasta una sola petición, y las fotos de las prendas no se envían.
- La elección se puede explicar, probar y recalcular sin IA.
- El resultado depende de que las etiquetas estén completas y sean correctas.
- Cambiar las instrucciones o el esquema de Gemini obliga a volver a probar con inspos reales.

## Cuándo revisarla

Si el clóset crece y muchas prendas empatan en etiquetas, FashionSigLIP podría desempatar.
