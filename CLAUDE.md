## Antes de cambiar código

Lee `docs/agents/implementacion.md`: protege los datos reales del dueño y su app encendida.

## Revisar

- Punto de partida, si el dueño no da otro: la etiqueta de git `revisado`.
- Estándares: `CODING_STANDARDS.md`.
- Cuando los hallazgos estén corregidos y en un commit, mueve la etiqueta: `git tag -f revisado`.

## Agent skills

### Issue tracker

Specs y tickets viven como archivos markdown en `.scratch/<feature>/`, solo en esta computadora: git los ignora aquí y tienen su propio repositorio local. See `docs/agents/issue-tracker.md`.

### Triage labels

Se usan las cinco etiquetas predeterminadas, en la línea `Status:` de cada ticket. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: un `GLOSSARY.md` y `docs/adr/` en la raíz. See `docs/agents/domain.md`.
