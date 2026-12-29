# 0001: Recortar las fotos en la computadora

**Estado:** vigente. El [plan de producción](../plan-de-produccion.md) propone reemplazarla en la versión de nube.
**Fecha:** 2026-12-23

## Contexto

Cada prenda necesita una foto de catálogo uniforme y fiel a la real, sin costo por foto. Los modelos de Google que generan imágenes no tenían plan gratuito por API, y generar la imagen puede alterar la prenda.

## Decisión

Recortar con BiRefNet_lite (licencia MIT) en ONNX, dentro del servidor de Node y en un hilo aparte. Después se compone la foto con fondo, encuadre, luz y sombra uniformes. No se generan píxeles nuevos de la prenda.

## Consecuencias

- Es gratis, no necesita claves y las fotos no salen de la computadora para recortarse.
- Tarda de 11 a 12 s y usa unos 7 GB de memoria por foto. Por eso se procesan de una en una.
- No quita arrugas ni perchas. Un fondo estampado puede quedar pegado a la prenda.
- El hilo aparte es necesario: sin él, la app se congelaba unos 10 s por foto.

## Alternativas descartadas

- **Modelo fp16:** no mejoró el tiempo ni la memoria en CPU.
- **Segunda pasada con la foto acercada:** duplicó el tiempo y no corrigió el recorte que fallaba.
