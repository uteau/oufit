# Estándares de código

Para quien revisa. Solo lo que exige criterio: el linter, los tipos y las pruebas cubren el resto.

## El estado pudo cambiar mientras se esperaba

El dueño usa varios dispositivos y toca la pantalla durante las peticiones.

- **Todo cambio de prendas u oufits pasa por `useConfirmado`**, con `cambiar` o `borrar`: descarta las respuestas viejas y pone la pantalla al día si la API lo rechaza.
- **Tras un `await`, vuelve a comprobar antes de actuar.** Un resultado que navega, cierra o avisa confirma primero que la prenda sigue abierta (`estaAbierta`).
- **Para modificar una lista guardada, parte de la que tiene el servidor.** La que está en pantalla puede ser vieja (`corregir` en `use-closet.ts`).
- **Borrar algo que ya no existe es un éxito.** El dueño quería que no estuviera, y no está.
