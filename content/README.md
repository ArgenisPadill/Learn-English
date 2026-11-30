# Contenido fijo curado — Learn English, Fase 1

JSON versionados en el repo, fuente curada que siembra Atlas (ADR §7).

- `lessons/` — 8 lecciones fijas (5 de A1 + 1 por nivel A2, B1, B2), formato ADR §9.1.
- `dictionary/` — 20 palabras, formato ADR §9.2.
- `placement.json` — prueba de nivel (20 preguntas) + exámenes de subida, formato ADR §9.3.

**Dueño del contenido:** Geek (líder del proyecto). **Revisión:** Argenis, antes de
sembrar (nada generado o curado se publica sin su revisión, RF-28).
**Siembra:** script de Base de datos (agente n.º 12), paso manual del runbook,
nunca auto-seed en arranque (ADR §7, C14). Total a sembrar: 29 documentos
(8 lecciones + 20 palabras + 1 prueba con sus 3 juegos de examen).

**Estado:** contenido completo y aprobado por Argenis (29 nov 2026, «Me late»),
convertido a JSON versionado y validado en seco (29 documentos: 8 lecciones +
20 palabras + 1 prueba con sus 3 juegos de examen, 0 errores). La siembra real
en Atlas está pendiente de que el Director conecte la cadena del baúl en tiempo
de ejecución. No sembrar contenido sin revisar.
