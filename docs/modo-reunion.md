# Modo reunión

`meeting_cris` es una copia independiente de la app de entrevistas, adaptada para
transcribir reuniones largas. En el perfil **Business Meeting** (`meeting`) la app:

- Transcribe con Gemini Live el audio del sistema (lo que suena en Teams) y, si el
  modo de audio es `both`, también el micrófono.
- **No responde**: el modelo solo escucha y la app ignora cualquier salida suya.
- Escribe en disco, mientras ocurre la reunión, una carpeta por sesión:

```
<carpeta de reuniones>\2026-12-03_0900\
├── transcript.md   segmentos con hora, solo crece
└── resumen.md      resumen estructurado, se reescribe cada ~1 min
```

## Configuración

| Qué               | Dónde                                                                                                           |
| ----------------- | --------------------------------------------------------------------------------------------------------------- |
| Claves de Gemini  | Campo _Gemini API Keys_ de la pantalla principal. Admite varias separadas por coma.                             |
| Perfil            | _Business Meeting_                                                                                              |
| Audio             | `both` para incluir tu micrófono                                                                                |
| Carpeta de salida | `meetingOutputDir` en `%APPDATA%\meeting-cris-config\config.json`. Vacía = `Documentos\meeting_cris\reuniones`. |

La configuración vive en `%APPDATA%\meeting-cris-config`, separada de la app de
entrevistas (`cheating-daddy-config`).

## Cómo se comporta

- **Segmentos**: los fragmentos de Gemini se agrupan y se cierran tras 2,5 s de
  silencio o al superar 1200 caracteres (`src/meeting/segmentBuffer.js`).
- **Resumen**: cada 8 segmentos, con un mínimo de 60 s entre generaciones, y uno
  final al cerrar la sesión (`src/context/sessionMemory.js`). Lo genera Groq si hay
  clave; si no, Gemini con la clave activa.
- **Cortes de conexión**: Gemini Live avisa con `goAway` antes de cerrar; la app
  abre una conexión nueva con reanudación de sesión antes de cerrar la vieja. Si
  la conexión cae, reconecta y deja una nota en `transcript.md` con la hora del
  corte.
- **Claves**: si una conexión se cierra por cuota o clave inválida, o falla un
  intento de reconexión, se pasa a la siguiente clave. Los intentos máximos son
  el doble del número de claves (mínimo 3).
- **Hablantes**: el SDK `@google/genai` 1.2.0 descarta los parámetros de
  diarización, así que en la práctica no hay etiquetas de hablante. El código las
  usa si Gemini las envía (`Hablante N`).

## Código

| Archivo                           | Responsabilidad                                                    |
| --------------------------------- | ------------------------------------------------------------------ |
| `src/meeting/segmentBuffer.js`    | Agrupa fragmentos en segmentos                                     |
| `src/meeting/transcriptWriter.js` | Escribe `transcript.md` y `resumen.md` (atómico)                   |
| `src/meeting/meetingSession.js`   | Orquesta búfer, escritor, Context Engine y resumen                 |
| `src/utils/gemini.js`             | Modo reunión, reanudación de sesión, `goAway` y rotación de claves |
| `src/storage.js`                  | Varias claves (`getApiKeys`, `rotateApiKey`) y `meetingOutputDir`  |

Tests: `npm test` (incluye `src/meeting/meeting.test.js`).
