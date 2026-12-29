# 0005: Probar por la API HTTP

**Estado:** vigente
**Fecha:** 2026-12-23

## Contexto

Las pruebas atadas a funciones internas se rompen al reorganizar el código, aunque la app siga funcionando.

## Decisión

Las reglas se prueban sobre todo por la API HTTP, con una base de datos y una carpeta de fotos reales y temporales. El navegador se reserva para lo que la API no puede mostrar.

Solo se simulan las piezas costosas o externas: el recorte y la IA. La conexión con Gemini se prueba contra un servidor local.

## Consecuencias

- El interior puede cambiar sin reescribir las pruebas. Por eso protegen el futuro cambio de base de datos.
- Ninguna prueba automática sale a internet ni gasta cuota.
- La calidad real del recorte y de la IA se comprueba a mano, con fotos reales.
