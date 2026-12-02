# Context Engine y funciones de sesión

Este documento describe la capa de contexto que se añadió sobre el fork de
`cheating-daddy`. Un LLM que lea el proyecto debe empezar por aquí para saber
qué se ha agregado y dónde vive cada cosa.

Todo el código nuevo está en `src/context/`, con integración en
`src/utils/gemini.js`, `src/utils/localai.js`, `src/storage.js` y la interfaz en
`src/components/`.

## 1. Visión general

Se añadieron dos capacidades grandes:

1. **Context Engine**: memoria de sesión en vivo (eventos normalizados, ventana
   reciente, resumen periódico y un constructor de contexto que alimenta al LLM).
2. **Funciones de sesión**: Knowledge Packs (documentos que se inyectan al
   iniciar) y artefactos de cierre (notas, action items y borrador de correo).

Principios de diseño aplicados en todo el código nuevo:

- Sin base de datos, sin embeddings, sin RAG, sin servicios externos nuevos.
- Persistencia solo como JSON en el directorio de configuración de la app.
- Todo degrada sin romper la aplicación: si el contexto o los resúmenes fallan,
  la sesión sigue funcionando.
- Funciones puras y testeables en `src/context/`; la integración con Electron
  queda aislada en los `utils`.

## 2. Context Engine

### Módulos y responsabilidades

| Archivo | Responsabilidad |
| --- | --- |
| `src/context/event.js` | Crea eventos normalizados (`id`, `timestamp`, `type`, `source`, `content`, `metadata`). Define `EVENT_TYPES` y `EVENT_SOURCES`. |
| `src/context/eventStore.js` | Almacén en memoria con límites (`maxEvents`, `maxChars`) y descarte FIFO. Exporta un singleton `eventStore` y `createEventStore`. |
| `src/context/shortTermContext.js` | Ventana deslizante sobre el store, con límites de eventos y tokens. Responde "¿qué acaba de ocurrir?". |
| `src/context/sessionMemory.js` | Resumen estructurado de toda la sesión. Se actualiza cada N turnos con guardia de intervalo. Exporta `sessionMemory` y `createSessionMemory`. |
| `src/context/contextBuilder.js` | Combina memoria de sesión + contexto reciente + contexto actual en un bloque con presupuesto de tokens. |
| `src/context/index.js` | Punto de entrada; reexporta todo y expone `recordEvent` (nunca lanza). |

El resumidor (`runSummarizer`) se extrajo a `src/utils/llmText.js` para
reutilizarlo. Prioriza Groq y cae a Gemini; lanza si no hay proveedor.

### Flujo en vivo

```
audio/pantalla → transcripción → saveConversationTurn()
    → recordEvent(conversation_turn) al eventStore
    → sessionMemory.updateIfDue(turnos)

nueva pregunta → buildContextBlock() (memoria + reciente + actual)
    → system prompt del proveedor (Groq / llama) o inyección periódica en Gemini Live
```

Integración concreta:

- `src/utils/gemini.js`: `buildContextBlock()`, `injectShortTermContext()` (cada
  5 turnos en Gemini Live), y `getCurrentEventSource()`.
- `src/utils/localai.js`: inyecta el contexto en el system prompt de llama.cpp.

## 3. Knowledge Packs (documentos por sesión)

Permiten adjuntar documentos reales (currículum, oferta de trabajo, portafolio,
tarifas, casos de éxito, propuesta) que se envían al LLM al iniciar la sesión.

### Modelo de datos

Definido en `src/context/knowledgePacks.js`:

```js
{ id, name, type, content, enabled, priority }
```

`PACK_TYPES`: `resume`, `job_description`, `portfolio`, `pricing`,
`case_study`, `proposal`, `notes`, `custom`.

Funciones puras clave:

- `normalizePack` / `normalizePacks`: sanean entradas inválidas sin lanzar.
- `getEnabledPacks`: filtra deshabilitados/vacíos y ordena por prioridad.
- `composeKnowledgeContext({ freeText, packs, maxTokens })`: arma secciones,
  respeta un presupuesto (por defecto 4000 tokens, heurística 4 chars/token) y
  trunca lo que no quepa con un marcador. Si no hay packs, devuelve el texto
  libre tal cual (comportamiento previo).

### Persistencia

`src/storage.js` guarda los packs en `knowledge-packs.json` dentro del
directorio de configuración (`getConfigDir()`), con `getKnowledgePacks()` y
`setKnowledgePacks()`.

### Composición al iniciar sesión

`composeSessionContext(customPrompt)` en `src/utils/gemini.js` lee los packs,
compone el bloque y devuelve `{ effectivePrompt, usedPacks }`. Se usa tanto en
`initializeGeminiSession` como en `initializeLocalSession`. Los nombres de los
packs usados se guardan en la sesión (`knowledgePackNames`) y en el evento
`session_started`.

### Interfaz

- `src/components/views/KnowledgeView.js`: vista nueva (`<knowledge-view>`),
  registrada en `src/components/index.js` y en la navegación de
  `src/components/app/CheatingDaddyApp.js` como `knowledge`.
- IPC: `storage:get-knowledge-packs` y `storage:set-knowledge-packs`
  (handlers en `src/index.js`, envoltorio en `src/utils/renderer.js`).

## 4. Artefactos de cierre de sesión

Al cerrar una sesión se generan, en segundo plano:

- `notes`: resumen estructurado de la reunión.
- `actionItems`: lista de próximos pasos.
- `openQuestions`: preguntas abiertas.
- `followUpEmail`: `{ subject, body }` listo para enviar.

### Generación

`src/context/sessionArtifacts.js` contiene:

- `buildArtifactsPrompt`: arma el prompt (resumen + transcripción recortada).
- `parseArtifacts`: parsea el JSON del modelo; si falla, conserva el texto como
  notas y marca `parseFailed`.
- `generateSessionArtifacts({ summary, conversationHistory, summarize })`: el
  summarizer se inyecta para poder testear.

### Flujo de cierre (no bloqueante)

En el handler `close-session` de `src/utils/gemini.js`:

1. `triggerSessionArtifacts()` toma un snapshot de la conversación y del
   resumen, marca la sesión como `artifactsStatus: 'generating'` y avisa al
   renderer.
2. `generateSessionArtifactsInBackground()` corre en paralelo y nunca lanza:
   guarda `artifactsStatus: 'ready'` + `artifacts`, o `'failed'`.
3. El cierre devuelve el control de inmediato.

### Persistencia

`saveSession` en `src/storage.js` ahora persiste `knowledgePackNames`,
`artifactsStatus` y `artifacts`, preservando el merge con datos existentes.
`getAllSessions` incluye `artifactsStatus`.

### Interfaz y eventos

- `src/components/views/HistoryView.js`: pestaña **Notes** que muestra los
  artefactos, con botones de copiar. Escucha el evento de ventana
  `session-artifacts-ready` para refrescar y saltar a la pestaña.
- `src/utils/renderer.js` reenvía los eventos del proceso principal al DOM:
  `session-artifacts-generating`, `session-artifacts-ready` y
  `session-artifacts-failed`.

## 5. Proveedores y degradación

- Resúmenes y artefactos usan Groq si hay clave, con caída a Gemini.
- Sin proveedor, la generación falla de forma controlada (`artifactsStatus:
  'failed'`) y la aplicación continúa.
- La composición de Knowledge Packs y el Context Engine capturan excepciones y
  siguen con el contexto disponible.

## 6. Tests y verificación

- Tests: `src/context/context.test.js`, `src/context/knowledgePacks.test.js` y
  `src/context/sessionArtifacts.test.js`, con `node:test`.
- Ejecutar: `npm test` (script: `node --test "src/context/**/*.test.js"`).
- Comprobación de sintaxis: `node --check <archivo>`.
- Resolución de módulos: `node -e "require('./src/context')"`.

## 7. Límites conocidos

- Si la app se cierra antes de terminar la generación en segundo plano, los
  artefactos de esa última sesión se pierden (la conversación no: se guarda por
  turno).
- Los Knowledge Packs se guardan en texto plano en el directorio de
  configuración, igual que el `customPrompt` previo.
- El recorte por tokens de los packs puede omitir documentos de baja prioridad.

## 8. Trabajo relacionado pendiente

Ver la sección "Strategy and Future Work" de `AGENTS.md` (transcripción local,
doble captura de audio, diarización de hablantes, VAD, etc.). El Context Engine
es la base sobre la que se integrarían esas piezas.
