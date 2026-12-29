# 0004: Un solo proceso, con SQLite y fotos en disco

**Estado:** vigente. El [plan de producción](../plan-de-produccion.md) propone reemplazarla en la versión de nube.
**Fecha:** 2026-12-23

## Contexto

La primera versión es para una sola persona, en su computadora, y se abre desde el celular en el mismo wifi.

## Decisión

Next.js sirve la interfaz y la API. Los datos van en SQLite, las fotos en disco y los trabajos en colas dentro del mismo proceso. El módulo Clóset es la única vía de acceso a datos y fotos.

Aunque hay un único dueño, cada prenda y cada oufit guarda un identificador de dueño, y las consultas filtran por él.

## Consecuencias

- No hay servicios que instalar ni operar. Respaldar es copiar una carpeta.
- El estado pendiente se guarda en la base, y el trabajo se retoma al volver a abrir la app.
- No admite un segundo servidor: las colas y parte del control de concurrencia viven en memoria.
- No hay login, así que la app no se debe exponer a internet.
